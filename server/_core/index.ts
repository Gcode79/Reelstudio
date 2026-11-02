import "dotenv/config";
import express from "express";
import Stripe from "stripe";
import { createServer } from "http";
import { createExpressMiddleware } from "@trpc/server/adapters/express";
import { registerOAuthRoutes } from "./oauth";
import { publicPlatformScript } from "./publicConfig";
import { appRouter } from "../routers";
import { handleStripeEvent } from "../billing";
import { createContext } from "./context";
import { serveStatic, setupVite } from "./vite";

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
  app.get("/api/health", (_req, res) => res.json({ status: "ok" }));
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
  server.listen(port, "0.0.0.0", () => console.log(`Server listening on port ${port}`));
}

startServer().catch(error => { console.error(error); process.exit(1); });
