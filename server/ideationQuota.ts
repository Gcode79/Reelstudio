import { TRPCError } from "@trpc/server";
import { and, eq, lt, sql } from "drizzle-orm";
import { ideationUsage } from "../drizzle/schema";
import { getDb } from "./db";

const DAILY_LIMITS = { app: 100, member: 10 } as const;

export async function reserveIdeationRequest(userId: number) {
  try {
    const db = await getDb();
    if (!db) throw new Error("Database unavailable.");
    await db.transaction(async tx => {
      const window = (await tx.select({
        day: sql<number>`TO_DAYS(UTC_DATE())`.mapWith(Number),
      }).from(sql`DUAL`))[0]!.day;

      // All callers lock the shared counter first, then their member counter.
      // A rejected member request rolls back its shared reservation too.
      for (const [scope, limit] of [[0, DAILY_LIMITS.app], [userId, DAILY_LIMITS.member]] as const) {
        await tx.insert(ideationUsage).values({ scope, day: window, requests: 0 })
          .onDuplicateKeyUpdate({ set: { scope } });
        await tx.update(ideationUsage).set({ day: window, requests: 0 })
          .where(and(eq(ideationUsage.scope, scope), lt(ideationUsage.day, window)));
        const [result] = await tx.update(ideationUsage).set({ requests: sql`${ideationUsage.requests} + 1` })
          .where(and(eq(ideationUsage.scope, scope), eq(ideationUsage.day, window), lt(ideationUsage.requests, limit)));
        if (result.affectedRows !== 1) {
          throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: "The daily AI ideation limit has been reached. Try again after midnight UTC." });
        }
      }
    });
  } catch (error) {
    if (error instanceof TRPCError) throw error;
    throw new TRPCError({ code: "SERVICE_UNAVAILABLE", message: "AI ideation capacity is temporarily unavailable." });
  }
}
