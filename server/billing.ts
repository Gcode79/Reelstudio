import { randomUUID } from "node:crypto";
import Stripe from "stripe";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { CREDIT_PACKS, FREE_TRIAL, GEMINI_MAX_ATTEMPTS_PER_SEGMENT, MAX_VIDEO_SECONDS, PLANS, VISUAL_STYLES, maximumRenderReservation, estimateGeminiProviderCostUsd, maxAffordableRenderDurationSeconds } from "@shared/billing";
import { billingAccounts, billingPayments, creditTransactions, creditWallets, processedStripeEvents, subscriptionCheckouts, subscriptions } from "../drizzle/schema";
import { getDb } from "./db";
import { protectedProcedure, router } from "./_core/trpc";
import { TRPCError } from "@trpc/server";

function getStripe() {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Stripe checkout is not configured for this environment." });
  return new Stripe(key);
}

function isDuplicateKey(error: unknown) {
  return typeof error === "object" && error !== null &&
    (("code" in error && (error as { code?: string }).code === "ER_DUP_ENTRY") ||
      ("errno" in error && (error as { errno?: number }).errno === 1062));
}

async function creditUser(tx: any, userId: number, amount: number, kind: "trial_grant" | "subscription_grant" | "credit_pack", sourceKey: string, description: string) {
  try {
    await tx.insert(creditTransactions).values({ userId, amount, kind, sourceKey, description });
  } catch (error) {
    if (isDuplicateKey(error)) return false;
    throw error;
  }
  const isTrialCredit = kind === "trial_grant";
  await tx.insert(creditWallets).values({
    userId,
    balance: amount,
    paidBalance: isTrialCredit ? 0 : amount,
    trialBalance: isTrialCredit ? amount : 0,
  }).onDuplicateKeyUpdate({
    set: {
      balance: sql`${creditWallets.balance} + ${amount}`,
      ...(isTrialCredit
        ? { trialBalance: sql`${creditWallets.trialBalance} + ${amount}` }
        : { paidBalance: sql`${creditWallets.paidBalance} + ${amount}` }),
    },
  });
  return true;
}

export async function ensureTrial(userId: number) {
  const db = await getDb();
  if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The billing database is unavailable." });
  const found = await db.select().from(billingAccounts).where(eq(billingAccounts.userId, userId)).limit(1);
  if (found[0]?.trialCreditsGrantedAt) return found[0];

  const now = new Date();
  const trialEndsAt = new Date(now.getTime() + FREE_TRIAL.days * 24 * 60 * 60 * 1000);
  await db.transaction(async tx => {
    await tx.insert(billingAccounts).values({
      userId,
      plan: "free",
      subscriptionStatus: "free",
      trialStartedAt: now,
      trialEndsAt,
    }).onDuplicateKeyUpdate({ set: { userId } });
    const accountRows = await tx.select().from(billingAccounts).where(eq(billingAccounts.userId, userId)).limit(1);
    const account = accountRows[0];
    if (!account?.trialCreditsGrantedAt) {
      await creditUser(tx, userId, FREE_TRIAL.credits, "trial_grant", `trial:${userId}`, "7-day free trial credits");
      await tx.update(billingAccounts).set({
        trialStartedAt: account?.trialStartedAt ?? now,
        trialEndsAt: account?.trialEndsAt ?? trialEndsAt,
        trialCreditsGrantedAt: now,
      }).where(eq(billingAccounts.userId, userId));
    }
  });
  const rows = await db.select().from(billingAccounts).where(eq(billingAccounts.userId, userId)).limit(1);
  return rows[0];
}

export async function getGenerationAccess(userId: number) {
  const account = await ensureTrial(userId);
  const db = await getDb();
  if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The billing database is unavailable." });
  const wallets = await db.select().from(creditWallets).where(eq(creditWallets.userId, userId)).limit(1);
  const isPaid = account?.subscriptionStatus === "active";
  const trialActive = Boolean(account?.trialEndsAt && account.trialEndsAt.getTime() > Date.now());
  const paidBalance = wallets[0]?.paidBalance ?? 0;
  const usableTrialBalance = trialActive ? wallets[0]?.trialBalance ?? 0 : 0;
  const activePlan = isPaid && account?.plan !== "free" ? PLANS[account.plan as keyof typeof PLANS] : undefined;
  const maxClipAttempts = isPaid || paidBalance > 0 ? GEMINI_MAX_ATTEMPTS_PER_SEGMENT : 1;
  const allowedStyles = VISUAL_STYLES.slice(0, isPaid ? VISUAL_STYLES.length : FREE_TRIAL.styleCount).map(style => style.id);
  return {
    isPaid,
    trialActive,
    hasPaidCredits: paidBalance > 0,
    credits: usableTrialBalance + paidBalance,
    maxDurationSeconds: activePlan?.maxDurationSeconds ?? FREE_TRIAL.maxDurationSeconds,
    maxClipAttempts,
    allowedStyles,
  };
}

function validOrigin(origin: string, requestOrigin?: string) {
  let parsed: URL;
  try { parsed = new URL(origin); } catch { throw new TRPCError({ code: "BAD_REQUEST", message: "A valid browser-visible return origin is required." }); }
  if ((parsed.protocol !== "https:" && parsed.protocol !== "http:") || parsed.origin !== origin || parsed.username || parsed.password) {
    throw new TRPCError({ code: "BAD_REQUEST", message: "The return origin must be a bare HTTP(S) application origin." });
  }
  if (!requestOrigin) throw new TRPCError({ code: "FORBIDDEN", message: "The browser request origin is required." });
  let request: URL;
  try { request = new URL(requestOrigin); } catch { throw new TRPCError({ code: "FORBIDDEN", message: "The request origin could not be verified." }); }
  if (request.origin !== parsed.origin) throw new TRPCError({ code: "FORBIDDEN", message: "The return origin must match the current application origin." });
  return parsed.origin;
}

type CheckoutInput = {
  userId: number;
  email?: string | null;
  name?: string | null;
  origin: string;
};

const unfinishedPayment = inArray(billingPayments.status, ["pending", "processing"]);
const closedSubscriptionStates = new Set(["canceled", "incomplete_expired"]);

async function subscriptionCheckoutClosed(stripe: Stripe, session: Stripe.Checkout.Session) {
  if (session.status === "expired") return true;
  if (session.status !== "complete" || !session.subscription) return false;
  const subscription = typeof session.subscription === "string"
    ? await stripe.subscriptions.retrieve(session.subscription)
    : session.subscription;
  return closedSubscriptionStates.has(subscription.status);
}

async function createSubscriptionCheckout(db: NonNullable<Awaited<ReturnType<typeof getDb>>>, stripe: Stripe, input: CheckoutInput, plan: typeof PLANS[keyof typeof PLANS]) {
  let replacedAttemptId: string | undefined;
  for (let tries = 0; tries < 3; tries++) {
    const checkout = await db.transaction(async tx => {
      const [account] = await tx.select().from(billingAccounts)
        .where(eq(billingAccounts.userId, input.userId)).for("update").limit(1);
      if (!account) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Billing account is unavailable." });
      if (["active", "trialing"].includes(account.subscriptionStatus) ||
          (account.stripeSubscriptionId && !closedSubscriptionStates.has(account.subscriptionStatus))) {
        throw new TRPCError({ code: "CONFLICT", message: "Manage your existing subscription from Billing." });
      }

      const [previous] = await tx.select().from(subscriptionCheckouts)
        .where(eq(subscriptionCheckouts.userId, input.userId)).limit(1);
      if (previous && previous.attemptId !== replacedAttemptId) return { attempt: previous };

      if (!previous) {
        // Before this guard existed, Checkout was tracked only in billingPayments.
        const [legacy] = await tx.select({ id: billingPayments.id, sessionId: billingPayments.checkoutSessionId })
          .from(billingPayments).where(and(
            eq(billingPayments.userId, input.userId),
            unfinishedPayment,
            inArray(billingPayments.productName, Object.values(PLANS).map(item => item.name)),
          )).orderBy(desc(billingPayments.createdAt)).limit(1);
        if (legacy) return { legacy };
      }

      const metadata = {
        user_id: String(input.userId),
        productType: "subscription",
        productKey: plan.key,
        planCredits: String(plan.credits),
        ...(input.email ? { customer_email: input.email } : {}),
        ...(input.name ? { customer_name: input.name } : {}),
      };
      const payload: Stripe.Checkout.SessionCreateParams = {
        expires_at: Math.floor(Date.now() / 1000) + 60 * 60,
        mode: "subscription",
        line_items: [{
          price_data: {
            currency: plan.currency,
            unit_amount: plan.priceCents,
            recurring: { interval: "month" },
            product_data: { name: `Reelcraft ${plan.name}`, description: `${plan.credits} generation credits each month` },
          },
          quantity: 1,
        }],
        allow_promotion_codes: true,
        customer: account.stripeCustomerId ?? undefined,
        customer_email: account.stripeCustomerId ? undefined : input.email || undefined,
        client_reference_id: String(input.userId),
        metadata,
        subscription_data: {
          // Bind Stripe's no-charge period to the account's original trial end; retries never restart the trial clock.
          ...(account.trialEndsAt && account.trialEndsAt.getTime() - Date.now() >= 48 * 60 * 60 * 1000
            ? { trial_end: Math.floor(account.trialEndsAt.getTime() / 1000) }
            : {}),
          metadata,
        },
        success_url: `${input.origin}/?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
        cancel_url: `${input.origin}/?checkout=cancel`,
      };
      const attempt = {
        userId: input.userId, attemptId: randomUUID(), plan: plan.key, origin: input.origin,
        payload, sessionId: null, createdAt: new Date(),
      };
      if (previous) {
        await tx.update(subscriptionCheckouts).set(attempt).where(eq(subscriptionCheckouts.userId, input.userId));
      } else {
        await tx.insert(subscriptionCheckouts).values(attempt);
      }
      return { attempt };
    });

    if (checkout.legacy) {
      const session = await stripe.checkout.sessions.retrieve(checkout.legacy.sessionId);
      if (!await subscriptionCheckoutClosed(stripe, session)) {
        throw new TRPCError({ code: "CONFLICT", message: "An earlier subscription checkout is still open or awaiting confirmation. Check Billing before starting another." });
      }
      await db.update(billingPayments).set({ status: "canceled" })
        .where(and(eq(billingPayments.id, checkout.legacy.id), unfinishedPayment));
      continue;
    }

    const attempt = checkout.attempt;
    let session: Stripe.Checkout.Session;
    try {
      if (attempt.sessionId) {
        session = await stripe.checkout.sessions.retrieve(attempt.sessionId);
      } else {
        // Stripe can retire idempotency keys after 24 hours. Keep unresolved
        // attempts beyond that window locked until their outcome is reconciled.
        if (Date.now() - attempt.createdAt.getTime() >= 23 * 60 * 60 * 1000) {
          throw new TRPCError({ code: "CONFLICT", message: "An earlier checkout requires reconciliation. Contact support before starting another." });
        }
        const created = await stripe.checkout.sessions.create(attempt.payload, { idempotencyKey: attempt.attemptId });
        await db.update(subscriptionCheckouts).set({ sessionId: created.id }).where(and(
          eq(subscriptionCheckouts.userId, input.userId), eq(subscriptionCheckouts.attemptId, attempt.attemptId),
        ));
        // Stripe can replay the original response even after the session closes.
        session = await stripe.checkout.sessions.retrieve(created.id);
      }
    } catch (error) {
      if (error instanceof Stripe.errors.StripeInvalidRequestError && error.param === "expires_at" &&
          !attempt.sessionId && (attempt.payload.expires_at ?? Infinity) * 1000 <= Date.now()) {
        replacedAttemptId = attempt.attemptId;
        continue;
      }
      if (error instanceof Stripe.errors.StripeError && error.code === "idempotency_key_in_use") {
        throw new TRPCError({ code: "CONFLICT", message: "Subscription checkout is already starting. Try again shortly." });
      }
      throw error;
    }

    if (await subscriptionCheckoutClosed(stripe, session)) {
      replacedAttemptId = attempt.attemptId;
      continue;
    }
    if (session.status !== "open" || !session.url || attempt.plan !== plan.key || attempt.origin !== input.origin) {
      throw new TRPCError({ code: "CONFLICT", message: "An earlier subscription checkout is still open or awaiting confirmation. Check Billing before starting another." });
    }
    await db.insert(billingPayments).values({
      userId: input.userId,
      checkoutSessionId: session.id,
      stripeCustomerId: typeof session.customer === "string" ? session.customer : null,
      paymentIntentId: typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id ?? null,
      productKey: attempt.plan,
      productName: plan.name,
      amountTotal: plan.priceCents,
      currency: plan.currency,
      status: "pending",
    }).onDuplicateKeyUpdate({ set: { checkoutSessionId: session.id } });
    return session.url;
  }
  throw new TRPCError({ code: "CONFLICT", message: "Checkout history is still being reconciled. Try again shortly." });
}

async function createCheckoutSession(input: {
  userId: number;
  email?: string | null;
  name?: string | null;
  origin: string;
  productType: "subscription" | "credit_pack";
  productKey: keyof typeof PLANS | keyof typeof CREDIT_PACKS;
}) {
  const db = await getDb();
  if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The billing database is unavailable." });
  const stripe = getStripe();
  const account = await ensureTrial(input.userId);

  if (input.productType === "subscription") {
    return createSubscriptionCheckout(db, stripe, input, PLANS[input.productKey as keyof typeof PLANS]);
  }

  const pack = CREDIT_PACKS[input.productKey as keyof typeof CREDIT_PACKS];
  const metadata = {
    user_id: String(input.userId),
    productType: "credit_pack",
    productKey: pack.key,
    creditGrant: String(pack.credits),
    ...(input.email ? { customer_email: input.email } : {}),
    ...(input.name ? { customer_name: input.name } : {}),
  };
  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    line_items: [{
      price_data: {
        currency: pack.currency,
        unit_amount: pack.priceCents,
        product_data: { name: `Reelcraft ${pack.name}`, description: `${pack.credits} generation credits` },
      },
      quantity: 1,
    }],
    allow_promotion_codes: true,
    customer: account?.stripeCustomerId ?? undefined,
    customer_email: account?.stripeCustomerId ? undefined : input.email || undefined,
    client_reference_id: String(input.userId),
    metadata,
    success_url: `${input.origin}/?checkout=success&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${input.origin}/?checkout=cancel`,
  });
  if (!session.url) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "Stripe did not return a Checkout URL." });
  await db.insert(billingPayments).values({
    userId: input.userId,
    checkoutSessionId: session.id,
    stripeCustomerId: typeof session.customer === "string" ? session.customer : null,
    paymentIntentId: typeof session.payment_intent === "string" ? session.payment_intent : session.payment_intent?.id ?? null,
    productKey: pack.key,
    productName: pack.name,
    amountTotal: pack.priceCents,
    currency: pack.currency,
    status: "pending",
  }).onDuplicateKeyUpdate({ set: { checkoutSessionId: session.id } });
  return session.url;
}

export const billingRouter = router({
  summary: protectedProcedure.query(async ({ ctx }) => {
    const account = await ensureTrial(ctx.user.id);
    const db = await getDb();
    if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The billing database is unavailable." });
    const walletRows = await db.select().from(creditWallets).where(eq(creditWallets.userId, ctx.user.id)).limit(1);
    const trialActive = Boolean(account?.trialEndsAt && account.trialEndsAt.getTime() > Date.now());
    const isPaid = account?.subscriptionStatus === "active";
    const usableCredits = (trialActive ? walletRows[0]?.trialBalance ?? 0 : 0) + (walletRows[0]?.paidBalance ?? 0);
    const activePlan = isPaid && account?.plan !== "free" ? PLANS[account.plan as keyof typeof PLANS] : undefined;
    const maxDurationSeconds = activePlan?.maxDurationSeconds ?? FREE_TRIAL.maxDurationSeconds;
    const maxClipAttempts = isPaid || (walletRows[0]?.paidBalance ?? 0) > 0 ? GEMINI_MAX_ATTEMPTS_PER_SEGMENT : 1;
    const maxRenderableDurationSeconds = maxAffordableRenderDurationSeconds(usableCredits, maxDurationSeconds, maxClipAttempts);
    const currentSubscription = await db.select().from(subscriptions)
      .where(and(eq(subscriptions.userId, ctx.user.id), eq(subscriptions.status, "active")))
      .orderBy(desc(subscriptions.updatedAt)).limit(1);
    return {
      plan: isPaid ? account?.plan ?? "free" : "free",
      subscriptionStatus: account?.subscriptionStatus ?? "free",
      isPaid,
      trialActive,
      trialEndsAt: account?.trialEndsAt?.toISOString() ?? null,
      credits: usableCredits,
      trialCredits: trialActive && !isPaid ? Math.min(FREE_TRIAL.credits, walletRows[0]?.trialBalance ?? 0) : 0,
      styleLimit: isPaid ? VISUAL_STYLES.length : FREE_TRIAL.styleCount,
      maxDurationSeconds,
      maxRenderableDurationSeconds,
      maxClipAttempts,
      subscription: currentSubscription[0] ? {
        plan: currentSubscription[0].plan,
        status: currentSubscription[0].status,
        currentPeriodEnd: currentSubscription[0].currentPeriodEnd?.toISOString() ?? null,
        cancelAtPeriodEnd: Boolean(currentSubscription[0].cancelAtPeriodEnd),
      } : null,
    };
  }),
  checkLimits: protectedProcedure.input(z.object({
    durationSeconds: z.number().int().min(1).max(MAX_VIDEO_SECONDS),
    styleIds: z.array(z.string()).min(1).max(24),
  })).mutation(async ({ ctx, input }) => {
    const account = await ensureTrial(ctx.user.id);
    const db = await getDb();
    if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The billing database is unavailable." });
    const isPaid = account?.subscriptionStatus === "active";
    const trialActive = Boolean(account?.trialEndsAt && account.trialEndsAt.getTime() > Date.now());
    const walletRows = await db.select().from(creditWallets).where(eq(creditWallets.userId, ctx.user.id)).limit(1);
    const paidBalance = walletRows[0]?.paidBalance ?? 0;
    const credits = (trialActive ? walletRows[0]?.trialBalance ?? 0 : 0) + paidBalance;
    const activePlan = isPaid && account?.plan !== "free" ? PLANS[account.plan as keyof typeof PLANS] : undefined;
    const maxDurationSeconds = activePlan?.maxDurationSeconds ?? FREE_TRIAL.maxDurationSeconds;
    const maxClipAttempts = isPaid || paidBalance > 0 ? GEMINI_MAX_ATTEMPTS_PER_SEGMENT : 1;
    const allowedStyles = VISUAL_STYLES.slice(0, isPaid ? VISUAL_STYLES.length : FREE_TRIAL.styleCount).map(style => style.id);
    const unavailableStyles = input.styleIds.filter(style => !allowedStyles.includes(style as typeof allowedStyles[number]));
    const creditCost = maximumRenderReservation(input.durationSeconds, maxClipAttempts);
    const reasons: string[] = [];
    if (!isPaid && !trialActive && paidBalance === 0) reasons.push("Your 7-day free trial has ended. Choose a plan or add paid credits to keep creating.");
    if (input.durationSeconds > maxDurationSeconds) reasons.push(`Your current access is limited to ${maxDurationSeconds}-second videos.`);
    if (unavailableStyles.length) reasons.push("One or more selected visual styles require a paid plan.");
    if (credits < creditCost) reasons.push(`This render needs up to ${creditCost} credits; your current balance is ${credits}.`);
    return { allowed: reasons.length === 0, reasons, creditCost, credits, maxDurationSeconds, allowedStyles,
      maxClipAttempts,
      estimatedProviderCostUsd: estimateGeminiProviderCostUsd(input.durationSeconds, true, true, maxClipAttempts) };
  }),
  createCheckout: protectedProcedure.input(z.object({
    productType: z.enum(["subscription", "credit_pack"]),
    productKey: z.string().min(1).max(64),
    origin: z.string().url().max(512),
  })).mutation(async ({ ctx, input }) => {
    const origin = validOrigin(input.origin, ctx.req.get("origin"));
    if (input.productType === "subscription" && !Object.hasOwn(PLANS, input.productKey)) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Unknown subscription plan." });
    }
    if (input.productType === "credit_pack" && !Object.hasOwn(CREDIT_PACKS, input.productKey)) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "Unknown credit pack." });
    }
    const url = await createCheckoutSession({
      userId: ctx.user.id,
      email: ctx.user.email,
      name: ctx.user.name,
      origin,
      productType: input.productType,
      productKey: input.productKey as keyof typeof PLANS | keyof typeof CREDIT_PACKS,
    });
    return { url };
  }),
  createPortal: protectedProcedure.input(z.object({ origin: z.string().url() })).mutation(async ({ ctx, input }) => {
    const origin = validOrigin(input.origin, ctx.req.get("origin"));
    const account = await ensureTrial(ctx.user.id);
    if (!account?.stripeCustomerId) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "No Stripe billing profile is linked to this account yet." });
    const session = await getStripe().billingPortal.sessions.create({ customer: account.stripeCustomerId, return_url: `${origin}/` });
    return { url: session.url };
  }),
  history: protectedProcedure.query(async ({ ctx }) => {
    await ensureTrial(ctx.user.id);
    const db = await getDb();
    if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The billing database is unavailable." });
    await reconcileExpiredPendingSessions(ctx.user.id);
    return db.select({
      id: billingPayments.id,
      productName: billingPayments.productName,
      amountTotal: billingPayments.amountTotal,
      currency: billingPayments.currency,
      status: billingPayments.status,
      createdAt: billingPayments.createdAt,
    }).from(billingPayments).where(eq(billingPayments.userId, ctx.user.id))
      .orderBy(desc(billingPayments.createdAt)).limit(50);
  }),
});

function epochDate(seconds: number | null | undefined) {
  return seconds ? new Date(seconds * 1000) : null;
}

function metadataUserId(metadata: Stripe.Metadata | null | undefined, clientReferenceId?: string | null) {
  const raw = metadata?.user_id ?? metadata?.userId ?? clientReferenceId;
  const userId = raw ? Number(raw) : NaN;
  return Number.isSafeInteger(userId) && userId > 0 ? userId : null;
}

function itemPeriodStart(subscription: Stripe.Subscription) {
  return subscription.items.data[0]?.current_period_start ?? subscription.created;
}

function itemPeriodEnd(subscription: Stripe.Subscription) {
  return subscription.items.data[0]?.current_period_end ?? null;
}

async function saveSubscription(tx: any, subscription: Stripe.Subscription, userId: number, planKey: keyof typeof PLANS, customerId: string | null) {
  const periodStart = epochDate(itemPeriodStart(subscription));
  const periodEnd = epochDate(itemPeriodEnd(subscription));
  await tx.insert(subscriptions).values({
    userId,
    stripeSubscriptionId: subscription.id,
    stripeCustomerId: customerId,
    plan: planKey,
    status: subscription.status,
    currentPeriodStart: periodStart,
    currentPeriodEnd: periodEnd,
    cancelAtPeriodEnd: subscription.cancel_at_period_end ? 1 : 0,
  }).onDuplicateKeyUpdate({
    set: {
      userId,
      stripeCustomerId: customerId,
      plan: planKey,
      status: subscription.status,
      currentPeriodStart: periodStart,
      currentPeriodEnd: periodEnd,
      cancelAtPeriodEnd: subscription.cancel_at_period_end ? 1 : 0,
    },
  });
}

async function grantPlanCredits(tx: any, userId: number, planKey: keyof typeof PLANS, subscription: Stripe.Subscription, description: string) {
  const plan = PLANS[planKey];
  const sourceKey = `subscription:${subscription.id}:period:${itemPeriodStart(subscription)}`;
  await creditUser(tx, userId, plan.credits, "subscription_grant", sourceKey, description);
}

function productNameFor(productType: string | undefined, productKey: string | undefined) {
  if (productType === "subscription" && productKey && Object.hasOwn(PLANS, productKey)) return PLANS[productKey as keyof typeof PLANS].name;
  if (productType === "credit_pack" && productKey && Object.hasOwn(CREDIT_PACKS, productKey)) return CREDIT_PACKS[productKey as keyof typeof CREDIT_PACKS].name;
  return "Reelcraft purchase";
}

async function reconcileExpiredPendingSessions(userId: number) {
  if (!process.env.STRIPE_SECRET_KEY) return;
  const db = await getDb();
  if (!db) return;
  const rows = await db.select({ id: billingPayments.id, checkoutSessionId: billingPayments.checkoutSessionId, status: billingPayments.status, createdAt: billingPayments.createdAt })
    .from(billingPayments).where(eq(billingPayments.userId, userId)).orderBy(desc(billingPayments.createdAt)).limit(50);
  const expirationCutoff = Date.now() - 25 * 60 * 60 * 1000;
  let checked = 0;
  for (const row of rows) {
    if ((row.status !== "pending" && row.status !== "processing") || !row.checkoutSessionId.startsWith("cs_") || row.createdAt.getTime() > expirationCutoff) continue;
    if (checked >= 5) break;
    checked += 1;
    try {
      const session = await getStripe().checkout.sessions.retrieve(row.checkoutSessionId);
      if (session.status === "expired" && session.payment_status !== "paid") {
        await db.update(billingPayments).set({ status: "canceled", updatedAt: new Date() })
          .where(and(eq(billingPayments.id, row.id), eq(billingPayments.userId, userId)));
      }
    } catch (error) {
      console.warn("[Stripe] Could not reconcile an expired Checkout session:", error instanceof Error ? error.message : "request failed");
    }
  }
}

export async function handleStripeEvent(event: Stripe.Event, stripe = getStripe()) {
  const db = await getDb();
  if (!db) throw new Error("Billing database is unavailable");
  const previouslyProcessed = await db.select({ id: processedStripeEvents.id }).from(processedStripeEvents)
    .where(eq(processedStripeEvents.eventId, event.id)).limit(1);
  if (previouslyProcessed[0]) return;

  const checkoutSession = event.type === "checkout.session.completed" ? event.data.object as Stripe.Checkout.Session : null;
  const paymentIntentEvent = event.type === "payment_intent.succeeded" || event.type === "payment_intent.payment_failed"
    ? event.data.object as Stripe.PaymentIntent
    : null;
  const subscriptionEvent = event.type === "customer.subscription.created" || event.type === "customer.subscription.updated" || event.type === "customer.subscription.deleted";
  let subscription: Stripe.Subscription | null = subscriptionEvent ? event.data.object as Stripe.Subscription : null;
  if (checkoutSession && typeof checkoutSession.subscription === "string") {
    subscription = await stripe.subscriptions.retrieve(checkoutSession.subscription);
  } else if (checkoutSession?.subscription && typeof checkoutSession.subscription !== "string") {
    subscription = checkoutSession.subscription;
  }

  let renewalInvoice: Stripe.Invoice | null = null;
  if (subscriptionEvent && subscription?.status === "active") {
    const latestInvoiceId = typeof subscription.latest_invoice === "string" ? subscription.latest_invoice : subscription.latest_invoice?.id;
    if (latestInvoiceId) {
      renewalInvoice = await stripe.invoices.retrieve(latestInvoiceId);
      const existingPeriods = await db.select({ currentPeriodStart: subscriptions.currentPeriodStart }).from(subscriptions)
        .where(eq(subscriptions.stripeSubscriptionId, subscription.id)).limit(1);
      const periodStart = epochDate(itemPeriodStart(subscription));
      const isNewPeriod = !existingPeriods[0]?.currentPeriodStart || Boolean(periodStart && periodStart.getTime() > existingPeriods[0].currentPeriodStart.getTime());
      if (isNewPeriod && (renewalInvoice.status === "draft" || renewalInvoice.status === "open")) {
        // No processed-event row is committed; Stripe's retry will see the paid invoice and grant once.
        throw new Error("The new subscription-period invoice has not settled yet; allow Stripe to retry this event.");
      }
    }
  }

  try {
    await db.transaction(async tx => {
      await tx.insert(processedStripeEvents).values({ eventId: event.id, eventType: event.type });

      if (paymentIntentEvent) {
        const purchases = await tx.select().from(billingPayments)
          .where(eq(billingPayments.paymentIntentId, paymentIntentEvent.id)).limit(1);
        const purchase = purchases[0];
        if (!purchase) return;
        if (event.type === "payment_intent.payment_failed") {
          if (purchase.status !== "paid") {
            await tx.update(billingPayments).set({ status: "failed", updatedAt: new Date() })
              .where(eq(billingPayments.id, purchase.id));
          }
          return;
        }
        if (Object.hasOwn(CREDIT_PACKS, purchase.productKey)) {
          const pack = CREDIT_PACKS[purchase.productKey as keyof typeof CREDIT_PACKS];
          await creditUser(tx, purchase.userId, pack.credits, "credit_pack", `checkout:${purchase.checkoutSessionId}`, `${pack.name} purchase`);
        }
        await tx.update(billingPayments).set({
          status: "paid",
          amountTotal: paymentIntentEvent.amount_received || paymentIntentEvent.amount,
          updatedAt: new Date(),
        }).where(eq(billingPayments.id, purchase.id));
        if (paymentIntentEvent.customer) {
          const customerId = typeof paymentIntentEvent.customer === "string" ? paymentIntentEvent.customer : paymentIntentEvent.customer.id;
          await tx.update(billingAccounts).set({ stripeCustomerId: customerId }).where(eq(billingAccounts.userId, purchase.userId));
        }
        return;
      }

      if (checkoutSession) {
        const userId = metadataUserId(checkoutSession.metadata, checkoutSession.client_reference_id);
        if (!userId) return;
        const referenceUserId = metadataUserId(null, checkoutSession.client_reference_id);
        if (referenceUserId && referenceUserId !== userId) throw new Error("Checkout user metadata does not match its client reference.");
        const metadata = checkoutSession.metadata;
        const productType = metadata?.productType;
        const productKey = metadata?.productKey;
        const productName = productNameFor(productType, productKey);
        const customerId = typeof checkoutSession.customer === "string" ? checkoutSession.customer : checkoutSession.customer?.id ?? null;
        const paymentIntentId = typeof checkoutSession.payment_intent === "string" ? checkoutSession.payment_intent : checkoutSession.payment_intent?.id ?? null;
        const invoiceId = typeof checkoutSession.invoice === "string" ? checkoutSession.invoice : checkoutSession.invoice?.id ?? null;
        const subscriptionId = typeof checkoutSession.subscription === "string" ? checkoutSession.subscription : checkoutSession.subscription?.id ?? null;
        const linkedOrders = await tx.select({ userId: billingPayments.userId }).from(billingPayments)
          .where(eq(billingPayments.checkoutSessionId, checkoutSession.id)).limit(1);
        if (linkedOrders[0] && linkedOrders[0].userId !== userId) throw new Error("Checkout session is linked to a different application user.");
        const linkedAccounts = await tx.select({ stripeCustomerId: billingAccounts.stripeCustomerId }).from(billingAccounts)
          .where(eq(billingAccounts.userId, userId)).limit(1);
        if (!linkedAccounts[0]) throw new Error("Checkout references an unknown application user.");
        if (customerId && linkedAccounts[0].stripeCustomerId && customerId !== linkedAccounts[0].stripeCustomerId) {
          throw new Error("Checkout session customer does not match the user's linked Stripe customer.");
        }
        const paid = checkoutSession.payment_status === "paid";
        const paymentStatus = paid ? "paid" : checkoutSession.payment_status === "no_payment_required" ? "processing" : "pending";

        await tx.insert(billingPayments).values({
          userId,
          checkoutSessionId: checkoutSession.id,
          stripeCustomerId: customerId,
          paymentIntentId,
          invoiceId,
          stripeSubscriptionId: subscriptionId,
          productKey: productKey ?? "unknown",
          productName,
          amountTotal: checkoutSession.amount_total ?? 0,
          currency: checkoutSession.currency ?? "usd",
          status: paymentStatus,
        }).onDuplicateKeyUpdate({ set: {
          stripeCustomerId: customerId,
          paymentIntentId,
          invoiceId,
          stripeSubscriptionId: subscriptionId,
          productKey: productKey ?? "unknown",
          productName,
          amountTotal: checkoutSession.amount_total ?? 0,
          currency: checkoutSession.currency ?? "usd",
          status: paymentStatus,
          updatedAt: new Date(),
        } });

        if (productType === "credit_pack" && productKey && Object.hasOwn(CREDIT_PACKS, productKey) && paid) {
          const pack = CREDIT_PACKS[productKey as keyof typeof CREDIT_PACKS];
          await creditUser(tx, userId, pack.credits, "credit_pack", `checkout:${checkoutSession.id}`, `${pack.name} purchase`);
          await tx.update(billingAccounts).set({ stripeCustomerId: customerId }).where(eq(billingAccounts.userId, userId));
        }

        if (productType === "subscription" && productKey && Object.hasOwn(PLANS, productKey) && subscription) {
          const planKey = productKey as keyof typeof PLANS;
          await saveSubscription(tx, subscription, userId, planKey, customerId);
          await tx.update(billingAccounts).set({
            plan: paid ? planKey : "free",
            stripeCustomerId: customerId,
            stripeSubscriptionId: subscription.id,
            subscriptionStatus: paid ? subscription.status : subscription.status === "trialing" ? "trialing" : "incomplete",
            ...(subscription.status === "trialing" && subscription.trial_end ? { trialEndsAt: epochDate(subscription.trial_end) } : {}),
          }).where(eq(billingAccounts.userId, userId));
          if (paid) {
            await grantPlanCredits(tx, userId, planKey, subscription, `${PLANS[planKey].name} monthly credits`);
            await tx.update(billingAccounts).set({ plan: planKey, subscriptionStatus: "active" }).where(eq(billingAccounts.userId, userId));
          }
        }
        return;
      }

      if (!subscriptionEvent || !subscription) return;
      const userId = metadataUserId(subscription.metadata);
      const planKey = subscription.metadata?.productKey;
      if (!userId || !planKey || !Object.hasOwn(PLANS, planKey)) return;
      const plan = planKey as keyof typeof PLANS;
      const customerId = typeof subscription.customer === "string" ? subscription.customer : subscription.customer?.id ?? null;
      const linkedAccounts = await tx.select({ stripeCustomerId: billingAccounts.stripeCustomerId }).from(billingAccounts)
        .where(eq(billingAccounts.userId, userId)).limit(1);
      if (!linkedAccounts[0]) throw new Error("Subscription references an unknown application user.");
      if (customerId && linkedAccounts[0].stripeCustomerId && customerId !== linkedAccounts[0].stripeCustomerId) {
        throw new Error("Subscription customer does not match the user's linked Stripe customer.");
      }
      const linkedSubscriptions = await tx.select({ userId: subscriptions.userId }).from(subscriptions)
        .where(eq(subscriptions.stripeSubscriptionId, subscription.id)).limit(1);
      if (linkedSubscriptions[0] && linkedSubscriptions[0].userId !== userId) {
        throw new Error("Stripe subscription is already linked to a different application user.");
      }
      await saveSubscription(tx, subscription, userId, plan, customerId);

      if (subscription.status === "canceled" || subscription.status === "incomplete_expired") {
        await tx.update(billingAccounts).set({
          plan: "free",
          subscriptionStatus: subscription.status,
          stripeCustomerId: customerId,
          stripeSubscriptionId: null,
        }).where(eq(billingAccounts.userId, userId));
        const unsettledPurchases = await tx.select({ id: billingPayments.id, status: billingPayments.status }).from(billingPayments)
          .where(and(eq(billingPayments.userId, userId), eq(billingPayments.stripeSubscriptionId, subscription.id)));
        for (const purchase of unsettledPurchases) {
          if (purchase.status === "pending" || purchase.status === "processing") {
            await tx.update(billingPayments).set({ status: "canceled", updatedAt: new Date() }).where(eq(billingPayments.id, purchase.id));
          }
        }
        return;
      }
      if (subscription.status === "trialing") {
        await tx.update(billingAccounts).set({
          plan: "free",
          stripeCustomerId: customerId,
          stripeSubscriptionId: subscription.id,
          subscriptionStatus: "trialing",
          ...(subscription.trial_end ? { trialEndsAt: epochDate(subscription.trial_end) } : {}),
        }).where(eq(billingAccounts.userId, userId));
        return;
      }
      if (subscription.status !== "active") {
        await tx.update(billingAccounts).set({ subscriptionStatus: subscription.status }).where(eq(billingAccounts.userId, userId));
        return;
      }

      await tx.update(billingAccounts).set({
        stripeCustomerId: customerId,
        stripeSubscriptionId: subscription.id,
        subscriptionStatus: "active",
        plan,
      }).where(eq(billingAccounts.userId, userId));
      if (renewalInvoice?.status === "paid") {
        await grantPlanCredits(tx, userId, plan, subscription, `${PLANS[plan].name} renewal credits`);
        const invoiceCustomer = customerId;
        const invoiceId = renewalInvoice.id;
        if (!invoiceId) throw new Error("Stripe reported a paid invoice without an ID.");
        const existingInvoiceRows = await tx.select({ id: billingPayments.id }).from(billingPayments)
          .where(and(eq(billingPayments.userId, userId), eq(billingPayments.invoiceId, invoiceId))).limit(1);
        if (!existingInvoiceRows[0]) {
          const recentPlanRows = await tx.select({
            id: billingPayments.id,
            status: billingPayments.status,
            stripeSubscriptionId: billingPayments.stripeSubscriptionId,
            createdAt: billingPayments.createdAt,
          }).from(billingPayments).where(and(eq(billingPayments.userId, userId), eq(billingPayments.productKey, plan)))
            .orderBy(desc(billingPayments.createdAt)).limit(10);
          const initialCheckout = recentPlanRows.find(row =>
            (row.status === "pending" || row.status === "processing") &&
            (row.stripeSubscriptionId === subscription.id || (!row.stripeSubscriptionId && Date.now() - row.createdAt.getTime() < 15 * 60 * 1000)),
          );
          if (initialCheckout) {
            await tx.update(billingPayments).set({
              stripeCustomerId: invoiceCustomer,
              invoiceId,
              stripeSubscriptionId: subscription.id,
              amountTotal: renewalInvoice.amount_paid,
              currency: renewalInvoice.currency ?? "usd",
              status: "paid",
              updatedAt: new Date(),
            }).where(eq(billingPayments.id, initialCheckout.id));
          } else {
            await tx.insert(billingPayments).values({
              userId,
              checkoutSessionId: `invoice:${invoiceId}`,
              stripeCustomerId: invoiceCustomer,
              invoiceId,
              stripeSubscriptionId: subscription.id,
              productKey: plan,
              productName: `${PLANS[plan].name} subscription renewal`,
              amountTotal: renewalInvoice.amount_paid,
              currency: renewalInvoice.currency ?? "usd",
              status: "paid",
            }).onDuplicateKeyUpdate({ set: { status: "paid", amountTotal: renewalInvoice.amount_paid, updatedAt: new Date() } });
          }
        }
      }
    });
  } catch (error) {
    if (isDuplicateKey(error)) return;
    throw error;
  }
}
