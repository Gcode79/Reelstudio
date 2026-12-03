import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eq, sql } from "drizzle-orm";
import { VISUAL_STYLES } from "@shared/billing";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  billingPayments, creditTransactions, creditWallets, generationJobs, generationSegments,
  ideationUsage, renderLimits, subscriptionCheckouts, users, videoProjects, videoShots,
} from "../drizzle/schema";
import type { TrpcContext } from "./_core/context";
import { billingRouter } from "./billing";
import { getDb } from "./db";
import { reserveIdeationRequest } from "./ideationQuota";
import { reserveRenderSpend } from "./renderLimits";
import { renderingRouter } from "./rendering";

const provider = vi.hoisted(() => ({
  video: vi.fn(),
  speech: vi.fn(),
  music: vi.fn(),
  interaction: vi.fn(),
  store: vi.fn(),
  assets: new Map<string, string>(),
  checkoutCreate: vi.fn(),
  checkoutRetrieve: vi.fn(),
}));
vi.mock("stripe", async importOriginal => {
  const { default: Stripe } = await importOriginal<typeof import("stripe")>();
  return {
    default: class {
      static errors = Stripe.errors;
      checkout = { sessions: { create: provider.checkoutCreate, retrieve: provider.checkoutRetrieve } };
    },
  };
});
vi.mock("./geminiVideo", async importOriginal => ({
  ...await importOriginal<typeof import("./geminiVideo")>(),
  createGeminiVideo: provider.video,
  createGeminiSpeech: provider.speech,
  createGeminiMusic: provider.music,
  getGeminiInteraction: provider.interaction,
}));
vi.mock("./storage", () => ({
  storagePut: provider.store,
  storageGetSignedUrl: async (key: string) => {
    const url = provider.assets.get(key);
    if (!url) throw new Error("Missing fake storage object");
    return url;
  },
}));

const testUrl = process.env.REELSTUDIO_TEST_DATABASE_URL;
const duration = 3;
const testUsers: number[] = [];
let db: NonNullable<Awaited<ReturnType<typeof getDb>>>;
let scratch: string;
let clip: string;
let audio: string;

describe.skipIf(!testUrl)("render worker with disposable MySQL, fake provider and real FFmpeg", () => {
  beforeAll(async () => {
    const url = new URL(testUrl!);
    if (url.protocol !== "mysql:" || url.hostname !== "127.0.0.1" ||
        !url.port || url.pathname !== "/reelstudio_test" || url.search || url.hash) {
      throw new Error("Use a migrated, disposable loopback MySQL database named reelstudio_test.");
    }
    vi.stubEnv("DATABASE_URL", testUrl!);
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_fixture");
    db = (await getDb())!;
    scratch = await mkdtemp(join(tmpdir(), "reelstudio-integration-"));
    const videoPath = join(scratch, "provider.mp4");
    const audioPath = join(scratch, "provider.wav");
    execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "color=blue:s=180x320:r=30:d=3",
      "-c:v", "libx264", "-pix_fmt", "yuv420p", videoPath]);
    execFileSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "sine=frequency=440:duration=3", audioPath]);
    clip = await readFile(videoPath, "base64");
    audio = await readFile(audioPath, "base64");
  }, 15_000);

  beforeEach(async () => {
    vi.clearAllMocks();
    vi.stubEnv("RENDER_MAX_CONCURRENT_JOBS", "1");
    vi.stubEnv("RENDER_DAILY_BUDGET_CENTS", "2500");
    await db.update(renderLimits).set({ utcDay: 0, estimatedCents: 0 }).where(eq(renderLimits.id, 1));
    provider.assets.clear();
    provider.video.mockResolvedValue({ id: "fake-video" });
    provider.speech.mockResolvedValue({ id: "fake-voice" });
    provider.music.mockResolvedValue({ id: "fake-music" });
    provider.interaction.mockImplementation(async id => ({
      id, status: "completed",
      ...(id === "fake-video"
        ? { output_video: { type: "video", mime_type: "video/mp4", data: clip } }
        : { output_audio: { type: "audio", mime_type: "audio/wav", data: audio } }),
    }));
    provider.store.mockImplementation(storeAsset);
  });

  afterAll(async () => {
    if (db) {
      for (const id of testUsers) {
        await db.delete(ideationUsage).where(eq(ideationUsage.scope, id));
        await db.delete(users).where(eq(users.id, id));
      }
      await db.delete(ideationUsage).where(eq(ideationUsage.scope, 0));
      await db.$client.end();
    }
    if (scratch) await rm(scratch, { recursive: true, force: true });
    vi.unstubAllEnvs();
  });

  async function fixture(includeAudio = false) {
    const [{ id: userId }] = await db.insert(users).values({ openId: randomUUID() }).$returningId();
    testUsers.push(userId);
    const [user] = await db.select().from(users).where(eq(users.id, userId));
    const [{ id: projectId }] = await db.insert(videoProjects).values({
      userId, title: "Fixture", prompt: "A blue backdrop", durationSeconds: duration,
      musicEnabled: Number(includeAudio), narrationEnabled: Number(includeAudio), narrationScript: "A blue backdrop.",
    }).$returningId();
    await db.insert(videoShots).values({
      projectId, position: 0, durationSeconds: duration, prompt: "Use the blue backdrop.", visualStyle: VISUAL_STYLES[0].id,
    });
    const caller = renderingRouter.createCaller({ user, req: {}, res: {} } as TrpcContext);
    const quote = await caller.quote({ projectId });
    return { caller, projectId, userId, user, quote };
  }

  async function start({ caller, projectId, quote }: Awaited<ReturnType<typeof fixture>>) {
    return caller.start({ projectId, quoteVersion: quote.quoteVersion, userConfirmed: true });
  }

  async function getJob(id: number) {
    return (await db.select().from(generationJobs).where(eq(generationJobs.id, id)))[0];
  }

  async function replaceClaim(id: number) {
    await db.update(generationJobs).set({
      workerLockToken: "replacement-worker",
      workerLeaseUntil: sql`TIMESTAMPADD(SECOND, 180, CURRENT_TIMESTAMP)`,
    }).where(eq(generationJobs.id, id));
  }

  function storeAsset(path: string, data: Buffer, contentType: string) {
    const key = `${path}.${randomUUID()}`;
    provider.assets.set(key, `data:${contentType};base64,${data.toString("base64")}`);
    return { key, url: key };
  }

  it("reserves credits, creates a clip and optional audio, assembles the short and settles once", async () => {
    const setup = await fixture(true);
    const { jobId, reservedCredits } = await start(setup);
    await vi.waitFor(async () => {
      expect(await setup.caller.status({ projectId: setup.projectId })).toMatchObject({
        status: "completed", completedSegments: 1, finalDurationSeconds: duration,
        narrationStatus: "completed", musicStatus: "completed", billedCredits: duration,
        outputUrl: `/api/renderings/${jobId}/media`,
      });
    }, { timeout: 20_000, interval: 100 });
    expect(provider.video).toHaveBeenCalledTimes(1);
    expect(provider.video.mock.calls[0][0]).toContain("Use the blue backdrop.");
    expect(provider.speech).toHaveBeenCalledTimes(1);
    expect(provider.music).toHaveBeenCalledTimes(1);
    const job = await getJob(jobId);
    expect(provider.assets.get(job.outputStorageKey!)).toMatch(/^data:video\/mp4;base64,/);
    await setup.caller.advance({ jobId });
    const ledger = await db.select().from(creditTransactions).where(eq(creditTransactions.userId, setup.userId));
    expect(ledger.filter(row => row.sourceKey.startsWith(`render:${jobId}:`)).map(row => row.amount))
      .toEqual([-reservedCredits, reservedCredits - duration]);
    const [wallet] = await db.select().from(creditWallets).where(eq(creditWallets.userId, setup.userId));
    expect(wallet.balance).toBe(setup.quote.availableCredits - duration);
  }, 25_000);

  it("leaves completion and credit settlement to the worker that takes over during upload", async () => {
    const setup = await fixture();
    let obsoleteKey: string | undefined;
    provider.store.mockImplementation(async (path: string, data: Buffer, mime: string) => {
      const stored = storeAsset(path, data, mime);
      if (path.endsWith("/final.mp4") && !obsoleteKey) {
        const id = Number(path.split("/").at(-2));
        await replaceClaim(id);
        obsoleteKey = stored.key;
      }
      return stored;
    });
    const { jobId } = await start(setup);
    await vi.waitFor(() => expect(obsoleteKey).toBeDefined(), { timeout: 20_000 });
    expect(await getJob(jobId)).toMatchObject({ status: "assembling", outputStorageKey: null, billedCredits: 0, workerLockToken: "replacement-worker" });
    await db.update(generationJobs).set({ workerLeaseUntil: sql`CURRENT_TIMESTAMP` }).where(eq(generationJobs.id, jobId));
    await vi.waitFor(async () => {
      await setup.caller.advance({ jobId });
      expect((await getJob(jobId)).status).toBe("completed");
    }, { timeout: 20_000, interval: 100 });
    const result = await getJob(jobId);
    expect(result.outputStorageKey).not.toBe(obsoleteKey);
    expect(result.billedCredits).toBe(duration);
    expect(provider.video).toHaveBeenCalledTimes(1);
  }, 45_000);

  it("leaves refund and segment state alone when a stale provider call fails", async () => {
    const setup = await fixture();
    let replaced = false;
    provider.video.mockImplementationOnce(async () => {
      const [job] = await db.select().from(generationJobs).where(eq(generationJobs.projectId, setup.projectId));
      await replaceClaim(job.id);
      replaced = true;
      throw new Error("Fake failed provider call from previous worker");
    });
    const { jobId, reservedCredits } = await start(setup);
    await vi.waitFor(() => expect(replaced).toBe(true));
    const [wallet] = await db.select().from(creditWallets).where(eq(creditWallets.userId, setup.userId));
    expect(wallet.balance).toBe(setup.quote.availableCredits - reservedCredits);
    expect(await getJob(jobId)).toMatchObject({ status: "running", workerLockToken: "replacement-worker" });
    const [segment] = await db.select().from(generationSegments).where(eq(generationSegments.jobId, jobId));
    expect(segment).toMatchObject({ status: "queued", attemptCount: 0 });
    // Retry under a new claim and make sure the old worker never refunded the reservation.
    await db.update(generationJobs).set({ workerLeaseUntil: sql`CURRENT_TIMESTAMP` }).where(eq(generationJobs.id, jobId));
    await vi.waitFor(async () => {
      await setup.caller.advance({ jobId });
      expect((await getJob(jobId)).status).toBe("completed");
    }, { timeout: 20_000, interval: 100 });
    const ledger = await db.select().from(creditTransactions).where(eq(creditTransactions.userId, setup.userId));
    expect(ledger.some(row => row.sourceKey.endsWith(":failed-refund"))).toBe(false);
  }, 25_000);

  it("limits simultaneous render claims and starts the queued job after a slot opens", async () => {
    const first = await fixture();
    const second = await fixture();
    let releaseProvider!: () => void;
    const held = new Promise<void>(resolve => { releaseProvider = resolve; });
    provider.video.mockImplementationOnce(async () => {
      await held;
      return { id: "fake-video" };
    });
    const firstStart = await start(first);
    await vi.waitFor(() => expect(provider.video).toHaveBeenCalledTimes(1));
    const secondStart = await start(second);
    try {
      await second.caller.advance({ jobId: secondStart.jobId });
      expect(await getJob(secondStart.jobId)).toMatchObject({ status: "queued", workerLockToken: null });
    } finally {
      releaseProvider();
    }
    await vi.waitFor(async () => {
      expect((await getJob(firstStart.jobId)).status).toBe("completed");
      await second.caller.advance({ jobId: secondStart.jobId });
      expect((await getJob(secondStart.jobId)).status).toBe("completed");
    }, { timeout: 20_000, interval: 100 });
    expect(provider.video).toHaveBeenCalledTimes(2);
  }, 25_000);

  it("charges concurrent submissions to one daily estimate and blocks before calling the provider", async () => {
    vi.stubEnv("RENDER_DAILY_BUDGET_CENTS", "102");
    const reservations = await Promise.allSettled([reserveRenderSpend(0.51), reserveRenderSpend(0.51), reserveRenderSpend(0.51)]);
    expect(reservations.map(result => result.status).sort()).toEqual(["fulfilled", "fulfilled", "rejected"]);
    const [limits] = await db.select().from(renderLimits).where(eq(renderLimits.id, 1));
    expect(limits.estimatedCents).toBe(102);

    const setup = await fixture();
    const { jobId } = await start(setup);
    await vi.waitFor(async () => {
      expect(await getJob(jobId)).toMatchObject({
        status: "failed",
        errorMessage: "The daily render budget has been reached. Try again after midnight UTC.",
      });
    });
    expect(provider.video).not.toHaveBeenCalled();
    const [wallet] = await db.select().from(creditWallets).where(eq(creditWallets.userId, setup.userId));
    expect(wallet.balance).toBe(setup.quote.availableCredits);
  });

  const checkoutOrigin = "https://reelstudio.example";
  const subscriptionRequest = { productType: "subscription" as const, productKey: "creator", origin: checkoutOrigin };

  async function subscriptionFixture() {
    const { user, userId } = await fixture();
    const caller = billingRouter.createCaller({ user, req: { get: () => checkoutOrigin }, res: {} } as TrpcContext);
    const sessions = new Map<string, { id: string; url: string; status: string; subscription?: { status: string } }>();
    const attempts = new Map<string, string>();
    provider.checkoutCreate.mockImplementation(async (_payload, options: { idempotencyKey: string }) => {
      const known = attempts.get(options.idempotencyKey);
      if (known) return sessions.get(known);
      const id = `cs_fixture_${sessions.size + 1}`;
      const session = { id, status: "open", url: `https://checkout.example/${id}` };
      attempts.set(options.idempotencyKey, id);
      sessions.set(id, session);
      return session;
    });
    provider.checkoutRetrieve.mockImplementation(async (id: string) => {
      const session = sessions.get(id);
      if (!session) throw new Error("Unknown fake session");
      return session;
    });
    return { caller, userId, sessions };
  }

  it("shares one idempotent subscription session across concurrent and repeated requests", async () => {
    const { caller, userId, sessions } = await subscriptionFixture();
    const [first, second] = await Promise.all([
      caller.createCheckout(subscriptionRequest),
      caller.createCheckout(subscriptionRequest),
    ]);
    expect(first).toEqual(second);
    expect(sessions.size).toBe(1);
    const providerKeys = provider.checkoutCreate.mock.calls.map(([, options]) => options.idempotencyKey);
    expect(new Set(providerKeys).size).toBe(1);
    await expect(caller.createCheckout({ ...subscriptionRequest, productKey: "pro" })).rejects.toMatchObject({ code: "CONFLICT" });
    const orders = await db.select().from(billingPayments).where(eq(billingPayments.userId, userId));
    expect(orders).toHaveLength(1);
    sessions.get("cs_fixture_1")!.status = "expired";
    const replacement = await caller.createCheckout({ ...subscriptionRequest, productKey: "pro" });
    expect(replacement.url).toContain("cs_fixture_2");
    sessions.get("cs_fixture_2")!.status = "complete";
    sessions.get("cs_fixture_2")!.subscription = { status: "active" };
    await expect(caller.createCheckout(subscriptionRequest)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(sessions.size).toBe(2);
  });

  it("reuses the frozen checkout request after an ambiguous Stripe response", async () => {
    const { caller, userId, sessions } = await subscriptionFixture();
    const create = provider.checkoutCreate.getMockImplementation()!;
    provider.checkoutCreate.mockImplementationOnce(async (payload, options) => {
      await create(payload, options);
      throw new Error("Fixture lost the response after creating Checkout");
    });
    await expect(caller.createCheckout(subscriptionRequest)).rejects.toThrow("Fixture lost the response");
    const [pending] = await db.select().from(subscriptionCheckouts).where(eq(subscriptionCheckouts.userId, userId));
    expect(pending.sessionId).toBeNull();
    const retried = await caller.createCheckout(subscriptionRequest);
    expect(retried.url).toContain("cs_fixture_1");
    expect(sessions.size).toBe(1);
    expect(provider.checkoutCreate.mock.calls[0][0]).toEqual(provider.checkoutCreate.mock.calls[1][0]);
    expect(provider.checkoutCreate.mock.calls[1][1]).toEqual({ idempotencyKey: pending.attemptId });
  });

  it("checks legacy pending subscription sessions before opening a new checkout", async () => {
    const { caller, userId, sessions } = await subscriptionFixture();
    sessions.set("cs_fixture_legacy", { id: "cs_fixture_legacy", status: "open", url: "https://checkout.example/legacy" });
    await db.insert(billingPayments).values({
      userId, checkoutSessionId: "cs_fixture_legacy", productKey: "creator", productName: "Creator", status: "pending",
    });
    await expect(caller.createCheckout(subscriptionRequest)).rejects.toMatchObject({ code: "CONFLICT" });
    expect(provider.checkoutCreate).not.toHaveBeenCalled();
    sessions.get("cs_fixture_legacy")!.status = "expired";
    await expect(caller.createCheckout(subscriptionRequest)).resolves.toMatchObject({ url: expect.stringContaining("cs_fixture_2") });
    const [legacy] = await db.select().from(billingPayments).where(eq(billingPayments.checkoutSessionId, "cs_fixture_legacy"));
    expect(legacy.status).toBe("canceled");
  });

  it("enforces member and shared ideation caps across concurrent reservations", async () => {
    const first = await fixture();
    const second = await fixture();
    const reservations = await Promise.allSettled(Array.from({ length: 12 }, () => reserveIdeationRequest(first.userId)));
    expect(reservations.filter(result => result.status === "fulfilled")).toHaveLength(10);
    expect(reservations.filter(result => result.status === "rejected").map(result => result.reason.code))
      .toEqual(["TOO_MANY_REQUESTS", "TOO_MANY_REQUESTS"]);
    const [shared] = await db.select().from(ideationUsage).where(eq(ideationUsage.scope, 0));
    expect(shared.requests).toBe(10);
    await db.update(ideationUsage).set({ requests: 99 }).where(eq(ideationUsage.scope, 0));
    await reserveIdeationRequest(second.userId);
    await expect(reserveIdeationRequest(second.userId)).rejects.toMatchObject({ code: "TOO_MANY_REQUESTS" });
  }, 10_000);
});
