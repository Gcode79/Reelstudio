import { index, int, json, mysqlEnum, mysqlTable, text, timestamp, varchar } from "drizzle-orm/mysql-core";

/** Core user table backing the platform OAuth flow. */
export const users = mysqlTable("users", {
  id: int("id").autoincrement().primaryKey(),
  openId: varchar("openId", { length: 64 }).notNull().unique(),
  name: text("name"),
  email: varchar("email", { length: 320 }),
  loginMethod: varchar("loginMethod", { length: 64 }),
  role: mysqlEnum("role", ["user", "admin"]).default("user").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
  lastSignedIn: timestamp("lastSignedIn").defaultNow().notNull(),
});

export type User = typeof users.$inferSelect;
export type InsertUser = typeof users.$inferInsert;

export const billingAccounts = mysqlTable("billing_accounts", {
  userId: int("userId").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  plan: mysqlEnum("plan", ["free", "creator", "pro", "studio"]).default("free").notNull(),
  trialStartedAt: timestamp("trialStartedAt"),
  trialEndsAt: timestamp("trialEndsAt"),
  trialCreditsGrantedAt: timestamp("trialCreditsGrantedAt"),
  stripeCustomerId: varchar("stripeCustomerId", { length: 191 }).unique(),
  stripeSubscriptionId: varchar("stripeSubscriptionId", { length: 191 }).unique(),
  subscriptionStatus: varchar("subscriptionStatus", { length: 32 }).default("free").notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export const subscriptionCheckouts = mysqlTable("subscription_checkouts", {
  userId: int("userId").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  attemptId: varchar("attemptId", { length: 36 }).notNull(),
  plan: mysqlEnum("plan", ["creator", "pro", "studio"]).notNull(),
  origin: varchar("origin", { length: 512 }).notNull(),
  // Persist the exact Stripe request so a retry can reuse its idempotency key.
  payload: json("payload").$type<import("stripe").Stripe.Checkout.SessionCreateParams>().notNull(),
  sessionId: varchar("sessionId", { length: 191 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
});

export const creditWallets = mysqlTable("credit_wallets", {
  userId: int("userId").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  balance: int("balance").default(0).notNull(),
  paidBalance: int("paidBalance").default(0).notNull(),
  trialBalance: int("trialBalance").default(0).notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
});

export const creditTransactions = mysqlTable("credit_transactions", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
  amount: int("amount").notNull(),
  kind: mysqlEnum("kind", ["trial_grant", "subscription_grant", "credit_pack", "usage_debit", "refund"]).notNull(),
  sourceKey: varchar("sourceKey", { length: 191 }).notNull().unique(),
  description: varchar("description", { length: 255 }).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
}, table => ({ userCreatedIdx: index("credit_transactions_user_created_idx").on(table.userId, table.createdAt) }));

export const subscriptions = mysqlTable("subscriptions", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
  stripeSubscriptionId: varchar("stripeSubscriptionId", { length: 191 }).notNull().unique(),
  stripeCustomerId: varchar("stripeCustomerId", { length: 191 }),
  plan: mysqlEnum("plan", ["creator", "pro", "studio"]).notNull(),
  status: varchar("status", { length: 32 }).notNull(),
  currentPeriodStart: timestamp("currentPeriodStart"),
  currentPeriodEnd: timestamp("currentPeriodEnd"),
  cancelAtPeriodEnd: int("cancelAtPeriodEnd").default(0).notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, table => ({ userStatusIdx: index("subscriptions_user_status_idx").on(table.userId, table.status) }));

export const billingPayments = mysqlTable("billing_payments", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
  checkoutSessionId: varchar("checkoutSessionId", { length: 191 }).notNull().unique(),
  stripeCustomerId: varchar("stripeCustomerId", { length: 191 }),
  paymentIntentId: varchar("paymentIntentId", { length: 191 }),
  invoiceId: varchar("invoiceId", { length: 191 }),
  stripeSubscriptionId: varchar("stripeSubscriptionId", { length: 191 }),
  productKey: varchar("productKey", { length: 64 }).notNull(),
  productName: varchar("productName", { length: 128 }).notNull(),
  amountTotal: int("amountTotal").default(0).notNull(),
  currency: varchar("currency", { length: 8 }).default("usd").notNull(),
  status: mysqlEnum("status", ["pending", "processing", "paid", "canceled", "failed"]).default("pending").notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, table => ({ userCreatedIdx: index("billing_payments_user_created_idx").on(table.userId, table.createdAt) }));

export const processedStripeEvents = mysqlTable("processed_stripe_events", {
  id: int("id").autoincrement().primaryKey(),
  eventId: varchar("eventId", { length: 191 }).notNull().unique(),
  eventType: varchar("eventType", { length: 128 }).notNull(),
  processedAt: timestamp("processedAt").defaultNow().notNull(),
});

export const videoProjects = mysqlTable("video_projects", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
  title: varchar("title", { length: 160 }).notNull(),
  prompt: text("prompt").notNull(),
  narrationScript: text("narrationScript"),
  narrationVoice: varchar("narrationVoice", { length: 64 }).default("Kore").notNull(),
  musicPrompt: text("musicPrompt"),
  narrationStorageKey: varchar("narrationStorageKey", { length: 512 }),
  musicStorageKey: varchar("musicStorageKey", { length: 512 }),
  durationSeconds: int("durationSeconds").default(30).notNull(),
  narrationEnabled: int("narrationEnabled").default(0).notNull(),
  musicEnabled: int("musicEnabled").default(1).notNull(),
  musicStyle: varchar("musicStyle", { length: 64 }).default("cinematic-ambient").notNull(),
  transitionStyle: mysqlEnum("transitionStyle", ["cut", "crossfade"]).default("cut").notNull(),
  transitionDurationMs: int("transitionDurationMs").default(350).notNull(),
  captionsEnabled: int("captionsEnabled").default(0).notNull(),
  narrationVolume: int("narrationVolume").default(100).notNull(),
  musicVolume: int("musicVolume").default(20).notNull(),
  status: mysqlEnum("status", ["draft", "queued", "generating", "ready", "failed"]).default("draft").notNull(),
  previewUrl: varchar("previewUrl", { length: 512 }),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, table => ({ userUpdatedIdx: index("video_projects_user_updated_idx").on(table.userId, table.updatedAt) }));

export const videoShots = mysqlTable("video_shots", {
  id: int("id").autoincrement().primaryKey(),
  projectId: int("projectId").notNull().references(() => videoProjects.id, { onDelete: "cascade" }),
  position: int("position").notNull(),
  prompt: text("prompt").notNull(),
  visualStyle: varchar("visualStyle", { length: 64 }).notNull(),
  durationSeconds: int("durationSeconds").default(6).notNull(),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
}, table => ({ projectPositionIdx: index("video_shots_project_position_idx").on(table.projectId, table.position) }));

export const generationJobs = mysqlTable("generation_jobs", {
  id: int("id").autoincrement().primaryKey(),
  userId: int("userId").notNull().references(() => users.id, { onDelete: "cascade" }),
  projectId: int("projectId").notNull().references(() => videoProjects.id, { onDelete: "cascade" }),
  status: mysqlEnum("status", ["queued", "running", "assembling", "completed", "failed"]).default("queued").notNull(),
  providerJobId: varchar("providerJobId", { length: 191 }),
  providerModel: varchar("providerModel", { length: 64 }).default("gemini-omni-1.1-flash").notNull(),
  narrationInteractionId: varchar("narrationInteractionId", { length: 191 }),
  narrationStatus: mysqlEnum("narrationStatus", ["not_requested", "queued", "running", "completed", "failed"]).default("not_requested").notNull(),
  narrationAssetKey: varchar("narrationAssetKey", { length: 512 }),
  musicInteractionId: varchar("musicInteractionId", { length: 191 }),
  musicStatus: mysqlEnum("musicStatus", ["not_requested", "queued", "running", "completed", "failed"]).default("not_requested").notNull(),
  musicAssetKey: varchar("musicAssetKey", { length: 512 }),
  requestedDurationSeconds: int("requestedDurationSeconds").default(0).notNull(),
  maxAttemptsPerSegment: int("maxAttemptsPerSegment").default(1).notNull(),
  reservedCredits: int("reservedCredits").default(0).notNull(),
  trialCreditsReserved: int("trialCreditsReserved").default(0).notNull(),
  paidCreditsReserved: int("paidCreditsReserved").default(0).notNull(),
  billedCredits: int("billedCredits").default(0).notNull(),
  generatedDurationSeconds: int("generatedDurationSeconds").default(0).notNull(),
  finalDurationSeconds: int("finalDurationSeconds").default(0).notNull(),
  outputStorageKey: varchar("outputStorageKey", { length: 512 }),
  errorMessage: text("errorMessage"),
  workerLockToken: varchar("workerLockToken", { length: 64 }),
  workerLeaseUntil: timestamp("workerLeaseUntil"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, table => ({ userCreatedIdx: index("generation_jobs_user_created_idx").on(table.userId, table.createdAt) }));

export const generationSegments = mysqlTable("generation_segments", {
  id: int("id").autoincrement().primaryKey(),
  jobId: int("jobId").notNull().references(() => generationJobs.id, { onDelete: "cascade" }),
  shotId: int("shotId").notNull().references(() => videoShots.id, { onDelete: "cascade" }),
  position: int("position").notNull(),
  requestedDurationSeconds: int("requestedDurationSeconds").notNull(),
  prompt: text("prompt").notNull(),
  status: mysqlEnum("status", ["queued", "starting", "running", "saving", "completed", "failed"]).default("queued").notNull(),
  providerInteractionId: varchar("providerInteractionId", { length: 191 }),
  providerFileUri: text("providerFileUri"),
  assetKey: varchar("assetKey", { length: 512 }),
  retryAssetKey: varchar("retryAssetKey", { length: 512 }),
  attemptCount: int("attemptCount").default(0).notNull(),
  extensionCount: int("extensionCount").default(0).notNull(),
  providerUsageSeconds: int("providerUsageSeconds").default(0).notNull(),
  actualDurationMilliseconds: int("actualDurationMilliseconds").default(0).notNull(),
  errorMessage: text("errorMessage"),
  createdAt: timestamp("createdAt").defaultNow().notNull(),
  updatedAt: timestamp("updatedAt").defaultNow().onUpdateNow().notNull(),
}, table => ({ jobPositionIdx: index("generation_segments_job_position_idx").on(table.jobId, table.position) }));

// Scope 0 is the shared provider budget. Positive scopes are member IDs.
export const ideationUsage = mysqlTable("ideation_usage", {
  scope: int("scope").primaryKey(),
  day: int("day").notNull(),
  requests: int("requests").notNull(),
});

// The singleton row serializes render claims and provider budget reservations.
export const renderLimits = mysqlTable("render_limits", {
  id: int("id").primaryKey(),
  utcDay: int("utcDay").notNull().default(0),
  estimatedCents: int("estimatedCents").notNull().default(0),
});
