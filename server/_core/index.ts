import "dotenv/config";
import express from "express";
import Stripe from "stripe";
import { createServer } from "http";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { registerOAuthRoutes } from "./oauth";
import { publicPlatformScript } from "./publicConfig";
import { appRouter } from "../routers";
import { handleStripeEvent } from "../billing";
import { startRenderRecoveryLoop } from "../rendering";
import { createContext } from "./context";
import { registerReadinessRoute } from "./readiness";
import { serveStatic, setupVite } from "./vite";
import { Readable } from "node:stream";
import { and, eq, sql } from "drizzle-orm";
import { getDb } from "../db";
import { generationJobs } from "../../drizzle/schema";
import { storageGetSignedUrl } from "../storage";
import { sdk } from "./sdk";

async function startServer() {
  const app = express();
  const server = createServer(app);
  // Verify Stripe signatures against exact request bytes before any JSON parser runs.
  app.post("/api/stripe/webhook", express.raw({ type: "application/json", limit: "2mb" }), async (req, res) => {
    const signingSecret = process.env.STRIPE_WEBHOOK_SECRET;
    const stripeSecret = process.env.STRIPE_SECRET_KEY;
    const signature = req.get("stripe-signature");
    if (!signingSecret || !stripeSecret) return res.status(503).json({ error: "Stripe webhook is not configured." });
    if (!signature || !Buffer.isBuffer(req.body)) return res.status(400).json({ error: "A signed JSON webhook body is required." });

    let event: Stripe.Event;
    try {
      const stripe = new Stripe(stripeSecret);
      event = stripe.webhooks.constructEvent(req.body, signature, signingSecret);
    } catch (error) {
      console.warn("[Stripe] Webhook signature rejected:", error instanceof Error ? error.message : "invalid signature");
      return res.status(400).json({ error: "Invalid webhook signature." });
    }

    try {
      await handleStripeEvent(event);
      return res.status(200).json({ received: true });
    } catch (error) {
      console.error("[Stripe] Webhook fulfillment failed:", error);
      return res.status(500).json({ error: "Webhook fulfillment could not be completed." });
    }
  });
  // Configure body parser with larger size limit for file uploads
  app.use(express.json({ limit: "50mb" }));
  app.use(express.urlencoded({ limit: "50mb", extended: true }));
  app.get("/api/health", async (_req, res) => {
    try {
      const db = await getDb();
      if (!db) return res.status(503).json({ status: "not_ready", checks: { database: "unavailable" } });
      await db.execute(sql`SELECT 1`);
      return res.json({ status: "ok", checks: { database: "ready" } });
    } catch {
      return res.status(503).json({ status: "not_ready", checks: { database: "unavailable" } });
    }
  });
  registerReadinessRoute(app);
  app.get("/api/renderings/:jobId/media", async (req, res) => {
    try {
      const user = await sdk.authenticateRequest(req).catch(() => null);
      if (!user) return res.status(401).json({ error: "Sign in to access this video." });
      const jobId = Number(req.params.jobId);
      if (!Number.isSafeInteger(jobId) || jobId <= 0) return res.status(400).json({ error: "Invalid render id." });
      const db = await getDb();
      if (!db) return res.status(503).json({ error: "Media storage is not available." });
      const rows = await db.select({ key: generationJobs.outputStorageKey, status: generationJobs.status })
        .from(generationJobs).where(and(eq(generationJobs.id, jobId), eq(generationJobs.userId, user.id))).limit(1);
      const job = rows[0];
      if (!job || job.status !== "completed" || !job.key) return res.status(404).json({ error: "Completed video not found." });
      const signedUrl = await storageGetSignedUrl(job.key);
      const range = req.header("range");
      const upstream = await fetch(signedUrl, { headers: range ? { Range: range } : undefined });
      if (!upstream.ok && upstream.status !== 206) return res.status(502).json({ error: "Stored video could not be retrieved." });
      res.status(upstream.status);
      res.setHeader("Content-Type", upstream.headers.get("content-type") || "video/mp4");
      res.setHeader("Accept-Ranges", upstream.headers.get("accept-ranges") || "bytes");
      for (const header of ["content-length", "content-range"]) {
        const value = upstream.headers.get(header);
        if (value) res.setHeader(header, value);
      }
      res.setHeader("Cache-Control", "private, no-store");
      res.setHeader("Content-Disposition", req.query.download === "1"
        ? 'attachment; filename="reelcraft-short.mp4"'
        : 'inline; filename="reelcraft-short.mp4"');
      if (!upstream.body) return res.end();
      Readable.fromWeb(upstream.body as never).pipe(res);
    } catch (error) {
      console.error("[Media] Authenticated video delivery failed:", error instanceof Error ? error.message : "unknown error");
      if (!res.headersSent) return res.status(502).json({ error: "Video delivery failed. Try again shortly." });
      res.destroy();
    }
  });
  app.get("/api/platform/config.js", (_req, res) => {
    res.set("Cache-Control", "no-store").type("application/javascript").send(publicPlatformScript());
  });
  registerOAuthRoutes(app);
  // tRPC API
  app.use(
    "/api/trpc",
    createExpressMiddleware({
      router: appRouter,
      createContext,
    })
  );
  // development mode uses Vite, production mode uses static files
  if (process.env.NODE_ENV === "development") {
    await setupVite(app, server);
  } else {
    serveStatic(app);
  }

  const port = Number(process.env.PORT || "3000");
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid PORT");
  server.on("error", error => { console.error("Server failed:", error.message); process.exit(1); });
  server.listen(port, "0.0.0.0", () => {
    console.log(`Server listening on port ${port}`);
    startRenderRecoveryLoop();
  });
}

startServer().catch(error => { console.error(error); process.exit(1); });
