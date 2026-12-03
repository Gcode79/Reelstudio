import type { Express } from "express";
import { eq } from "drizzle-orm";
import {
  billingAccounts, billingPayments, creditTransactions, creditWallets,
  generationJobs, generationSegments, ideationUsage, processedStripeEvents, renderLimits,
  subscriptions, subscriptionCheckouts, users, videoProjects, videoShots,
} from "../../drizzle/schema";
import { getDb } from "../db";
import { renderLimitConfig } from "../renderLimits";
import { ENV } from "./env";

const tables = [
  users, billingAccounts, billingPayments, creditTransactions, creditWallets,
  generationJobs, generationSegments, ideationUsage, processedStripeEvents, renderLimits,
  subscriptions, subscriptionCheckouts, videoProjects, videoShots,
];

async function databaseReady() {
  try {
    const db = await getDb();
    if (!db) return false;
    for (const table of tables) await db.select().from(table).limit(0);
    const [limits] = await db.select({ id: renderLimits.id }).from(renderLimits).where(eq(renderLimits.id, 1)).limit(1);
    return limits?.id === 1;
  } catch {
    return false;
  }
}

function renderLimitsConfigured() {
  try { renderLimitConfig(); return true; } catch { return false; }
}

export function registerReadinessRoute(app: Express) {
  let databaseCheck: Promise<boolean> | undefined;
  app.get("/api/ready", async (_req, res) => {
    databaseCheck ??= databaseReady().finally(() => { databaseCheck = undefined; });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<false>(resolve => { timer = setTimeout(() => resolve(false), 3_000); });
    const schema = await Promise.race([databaseCheck, timeout]);
    clearTimeout(timer);

    const checks = {
      schema,
      renderLimitsConfigured: renderLimitsConfigured(),
      oauthConfigured: Boolean(ENV.appId.trim() && ENV.cookieSecret.trim() && ENV.oAuthServerUrl.trim()),
      storageConfigured: Boolean(ENV.forgeApiUrl.trim() && ENV.forgeApiKey.trim()),
      stripeConfigured: Boolean(process.env.STRIPE_SECRET_KEY?.trim() && process.env.STRIPE_WEBHOOK_SECRET?.trim()),
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    };
    const ready = Object.values(checks).every(Boolean);
    res.set("Cache-Control", "no-store").status(ready ? 200 : 503)
      .json({ status: ready ? "ready" : "not_ready", checks });
  });
}
