import { eq, sql } from "drizzle-orm";
import { renderLimits } from "../drizzle/schema";
import { getDb } from "./db";

type Database = NonNullable<Awaited<ReturnType<typeof getDb>>>;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

export function renderLimitConfig() {
  const concurrency = process.env.RENDER_MAX_CONCURRENT_JOBS ?? "1";
  const budget = process.env.RENDER_DAILY_BUDGET_CENTS ?? "2500";
  const maxConcurrentJobs = Number(concurrency);
  const dailyBudgetCents = Number(budget);
  if (!/^\d+$/.test(concurrency) || !Number.isSafeInteger(maxConcurrentJobs) || maxConcurrentJobs < 1 ||
      !/^\d+$/.test(budget) || !Number.isSafeInteger(dailyBudgetCents) || dailyBudgetCents > 2_147_483_647) {
    throw new Error("Render limits are misconfigured.");
  }
  return { maxConcurrentJobs, dailyBudgetCents };
}

export async function lockRenderLimits(tx: Transaction) {
  const [limits] = await tx.select().from(renderLimits).where(eq(renderLimits.id, 1)).for("update").limit(1);
  if (!limits) throw new Error("Render capacity is unavailable.");
  return limits;
}

export async function reserveRenderSpend(estimateUsd: number) {
  const { dailyBudgetCents } = renderLimitConfig();
  const cents = Math.ceil(estimateUsd * 100);
  if (!Number.isSafeInteger(cents) || cents <= 0) throw new Error("Invalid render cost estimate.");
  const db = await getDb();
  if (!db) throw new Error("Render capacity is unavailable.");
  await db.transaction(async tx => {
    const limits = await lockRenderLimits(tx);
    const [{ day }] = await tx.select({ day: sql<number>`TO_DAYS(UTC_DATE())`.mapWith(Number) }).from(sql`DUAL`);
    const spent = limits.utcDay === day ? limits.estimatedCents : 0;
    if (cents > dailyBudgetCents - spent) {
      throw new Error("The daily render budget has been reached. Try again after midnight UTC.");
    }
    // Charge every submission attempt, even when its response or output is lost.
    await tx.update(renderLimits).set({ utcDay: day, estimatedCents: spent + cents }).where(eq(renderLimits.id, 1));
  });
}
