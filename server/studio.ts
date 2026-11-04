import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { MAX_VIDEO_SECONDS, MUSIC_STYLES, NARRATION_VOICES, VISUAL_STYLES, estimateNarrationDurationSeconds } from "@shared/billing";
import { generationJobs, videoProjects, videoShots } from "../drizzle/schema";
import { getDb } from "./db";
import { getGenerationAccess } from "./billing";
import { rebalanceShotDurations } from "@shared/editing";
import { protectedProcedure, router } from "./_core/trpc";

const styleIdSchema = z.string().min(1).max(64);

async function requireStyle(userId: number, styleId: string) {
  const access = await getGenerationAccess(userId);
  if (!access.isPaid && !access.trialActive && !access.hasPaidCredits) {
    throw new TRPCError({ code: "FORBIDDEN", message: "Your 7-day free trial has ended. Choose a plan or add paid credits to continue." });
  }
  if (!access.allowedStyles.includes(styleId as typeof access.allowedStyles[number])) {
    throw new TRPCError({ code: "FORBIDDEN", message: "That visual style is available with a paid plan." });
  }
  return access;
}

export const studioRouter = router({
  dashboardStats: protectedProcedure.query(async ({ ctx }) => {
    const db = await getDb();
    if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The project database is unavailable." });
    const [projectRows, activeRows] = await Promise.all([
      db.select({ total: sql<number>`count(*)`, drafts: sql<number>`sum(case when ${videoProjects.status} = 'draft' then 1 else 0 end)` })
        .from(videoProjects).where(eq(videoProjects.userId, ctx.user.id)),
      db.select({ total: sql<number>`count(*)` }).from(generationJobs)
        .where(and(eq(generationJobs.userId, ctx.user.id), inArray(generationJobs.status, ["queued", "running", "assembling"]))),
    ]);
    return { total: Number(projectRows[0]?.total ?? 0), drafts: Number(projectRows[0]?.drafts ?? 0), activeRenders: Number(activeRows[0]?.total ?? 0) };
  }),
  listProjects: protectedProcedure.query(async ({ ctx }) => {
    const db = await getDb();
    if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The project database is unavailable." });
    return db.select().from(videoProjects).where(eq(videoProjects.userId, ctx.user.id))
      .orderBy(desc(videoProjects.updatedAt)).limit(30);
  }),
  getProject: protectedProcedure.input(z.object({ projectId: z.number().int().positive() })).query(async ({ ctx, input }) => {
    const db = await getDb();
    if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The project database is unavailable." });
    const projects = await db.select().from(videoProjects)
      .where(and(eq(videoProjects.id, input.projectId), eq(videoProjects.userId, ctx.user.id))).limit(1);
    if (!projects[0]) throw new TRPCError({ code: "NOT_FOUND", message: "This project does not exist." });
    const shots = await db.select().from(videoShots).where(eq(videoShots.projectId, input.projectId)).orderBy(videoShots.position);
    return { ...projects[0], shots };
  }),
  createDraft: protectedProcedure.input(z.object({
    prompt: z.string().trim().min(12).max(1200),
    durationSeconds: z.number().int().min(3).max(MAX_VIDEO_SECONDS),
    visualStyle: styleIdSchema,
    narrationEnabled: z.boolean().default(true),
    narrationScript: z.string().trim().max(5000).optional().default(""),
    narrationVoice: z.enum(NARRATION_VOICES).default("Kore"),
    musicEnabled: z.boolean().default(true),
    musicStyle: z.enum(MUSIC_STYLES.map(item => item.id) as [string, ...string[]]).default("cinematic-ambient"),
    musicPrompt: z.string().trim().max(500).optional().default(""),
    transitionStyle: z.enum(["cut", "crossfade"]).default("cut"),
    captionsEnabled: z.boolean().default(true),
    narrationVolume: z.number().int().min(0).max(150).default(100),
    musicVolume: z.number().int().min(0).max(100).default(20),
  })).mutation(async ({ ctx, input }) => {
    const access = await requireStyle(ctx.user.id, input.visualStyle);
    const narrationScript = input.narrationScript.trim();
    if (input.narrationEnabled && !narrationScript) {
      throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Add a complete narration script or turn narration off before creating this draft." });
    }
    const narrationDuration = input.narrationEnabled && narrationScript
      ? estimateNarrationDurationSeconds(narrationScript)
      : 0;
    const durationSeconds = narrationDuration || input.durationSeconds;
    if (durationSeconds > access.maxDurationSeconds) {
      throw new TRPCError({ code: "FORBIDDEN", message: `Your current access is limited to ${access.maxDurationSeconds}-second videos.` });
    }
    const db = await getDb();
    if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The project database is unavailable." });
    const title = input.prompt.split(/[.!?\n]/)[0].trim().slice(0, 72) || "Untitled short";
    const shotNames = ["Opening frame", "The moment", "Closing beat"];
    const shotPrompts = [
      `Establish the world and subject. ${input.prompt}`,
      `Move closer to the central moment. ${input.prompt}`,
      `Land on a memorable final image. ${input.prompt}`,
    ];
    const created = await db.insert(videoProjects).values({
      userId: ctx.user.id,
      title,
      prompt: input.prompt,
      narrationScript: narrationScript || null,
      narrationVoice: input.narrationVoice,
      musicPrompt: input.musicPrompt || null,
      durationSeconds,
      narrationEnabled: input.narrationEnabled ? 1 : 0,
      musicEnabled: input.musicEnabled ? 1 : 0,
      musicStyle: input.musicStyle,
      transitionStyle: input.transitionStyle,
      transitionDurationMs: 350,
      captionsEnabled: input.captionsEnabled && input.narrationEnabled && Boolean(narrationScript) ? 1 : 0,
      narrationVolume: input.narrationVolume,
      musicVolume: input.musicVolume,
      status: "draft",
    });
    const projectId = Number((created as unknown as [{ insertId: number }])[0]?.insertId);
    if (!Number.isSafeInteger(projectId) || projectId <= 0) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The project draft could not be saved." });
    const baseDuration = Math.floor(durationSeconds / shotNames.length);
    const remainder = durationSeconds % shotNames.length;
    await db.insert(videoShots).values(shotNames.map((_, position) => ({
      projectId,
      position,
      prompt: shotPrompts[position],
      visualStyle: input.visualStyle,
      durationSeconds: baseDuration + (position < remainder ? 1 : 0),
    })));
    return { projectId, durationSeconds };
  }),
  updateShot: protectedProcedure.input(z.object({
    projectId: z.number().int().positive(),
    shotId: z.number().int().positive(),
    prompt: z.string().trim().min(4).max(1200),
    visualStyle: styleIdSchema,
  })).mutation(async ({ ctx, input }) => {
    await requireStyle(ctx.user.id, input.visualStyle);
    const db = await getDb();
    if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The project database is unavailable." });
    await db.transaction(async tx => {
      const owned = await tx.select({ id: videoProjects.id }).from(videoProjects)
        .where(and(eq(videoProjects.id, input.projectId), eq(videoProjects.userId, ctx.user.id))).for("update").limit(1);
      if (!owned[0]) throw new TRPCError({ code: "NOT_FOUND", message: "This project does not exist." });
      const active = await tx.select({ id: generationJobs.id }).from(generationJobs)
        .where(and(eq(generationJobs.projectId, input.projectId), inArray(generationJobs.status, ["queued", "running", "assembling"]))).limit(1);
      if (active[0]) throw new TRPCError({ code: "CONFLICT", message: "This project is rendering. Wait for completion before changing its edit settings." });
      const updated = await tx.update(videoShots).set({ prompt: input.prompt, visualStyle: input.visualStyle })
        .where(and(eq(videoShots.id, input.shotId), eq(videoShots.projectId, input.projectId)));
      if (updated[0].affectedRows < 1) throw new TRPCError({ code: "NOT_FOUND", message: "This shot does not exist." });
      await tx.update(videoProjects).set({ updatedAt: new Date() }).where(eq(videoProjects.id, input.projectId));
    });
    return { saved: true };
  }),
  reorderShots: protectedProcedure.input(z.object({
    projectId: z.number().int().positive(),
    shotIds: z.array(z.number().int().positive()).min(1).max(40),
  })).mutation(async ({ ctx, input }) => {
    const db = await getDb();
    if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The project database is unavailable." });
    if (new Set(input.shotIds).size !== input.shotIds.length) throw new TRPCError({ code: "BAD_REQUEST", message: "Each shot can appear only once in the edit order." });
    await db.transaction(async tx => {
      const owned = await tx.select({ id: videoProjects.id }).from(videoProjects)
        .where(and(eq(videoProjects.id, input.projectId), eq(videoProjects.userId, ctx.user.id))).for("update").limit(1);
      if (!owned[0]) throw new TRPCError({ code: "NOT_FOUND", message: "This project does not exist." });
      const active = await tx.select({ id: generationJobs.id }).from(generationJobs)
        .where(and(eq(generationJobs.projectId, input.projectId), inArray(generationJobs.status, ["queued", "running", "assembling"]))).limit(1);
      if (active[0]) throw new TRPCError({ code: "CONFLICT", message: "This project is rendering. Wait for completion before changing its edit settings." });
      const currentShots = await tx.select({ id: videoShots.id }).from(videoShots).where(eq(videoShots.projectId, input.projectId));
      const currentIds = currentShots.map(shot => shot.id).sort((a, b) => a - b);
      const nextIds = [...input.shotIds].sort((a, b) => a - b);
      if (currentIds.length !== nextIds.length || currentIds.some((id, index) => id !== nextIds[index])) {
        throw new TRPCError({ code: "BAD_REQUEST", message: "The order must contain every shot in this project exactly once." });
      }
      for (const [position, shotId] of input.shotIds.entries()) {
        await tx.update(videoShots).set({ position }).where(and(eq(videoShots.id, shotId), eq(videoShots.projectId, input.projectId)));
      }
      await tx.update(videoProjects).set({ updatedAt: new Date() }).where(eq(videoProjects.id, input.projectId));
    });
    return { saved: true };
  }),
  setShotDuration: protectedProcedure.input(z.object({
    projectId: z.number().int().positive(),
    shotId: z.number().int().positive(),
    durationSeconds: z.number().int().min(1).max(MAX_VIDEO_SECONDS),
  })).mutation(async ({ ctx, input }) => {
    const db = await getDb();
    if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The project database is unavailable." });
    const balanced = await db.transaction(async tx => {
      const owned = await tx.select({ id: videoProjects.id, durationSeconds: videoProjects.durationSeconds }).from(videoProjects)
        .where(and(eq(videoProjects.id, input.projectId), eq(videoProjects.userId, ctx.user.id))).for("update").limit(1);
      if (!owned[0]) throw new TRPCError({ code: "NOT_FOUND", message: "This project does not exist." });
      const active = await tx.select({ id: generationJobs.id }).from(generationJobs)
        .where(and(eq(generationJobs.projectId, input.projectId), inArray(generationJobs.status, ["queued", "running", "assembling"]))).limit(1);
      if (active[0]) throw new TRPCError({ code: "CONFLICT", message: "This project is rendering. Wait for completion before changing its edit settings." });
      const currentShots = await tx.select({ id: videoShots.id, durationSeconds: videoShots.durationSeconds })
        .from(videoShots).where(eq(videoShots.projectId, input.projectId)).orderBy(videoShots.position);
      let nextShots: typeof currentShots;
      try {
        nextShots = rebalanceShotDurations(currentShots, input.shotId, input.durationSeconds, owned[0].durationSeconds);
      } catch (error) {
        throw new TRPCError({ code: "BAD_REQUEST", message: error instanceof Error ? error.message : "These scene timings are not valid." });
      }
      for (const shot of nextShots) {
        await tx.update(videoShots).set({ durationSeconds: shot.durationSeconds })
          .where(and(eq(videoShots.id, shot.id), eq(videoShots.projectId, input.projectId)));
      }
      await tx.update(videoProjects).set({ updatedAt: new Date() }).where(eq(videoProjects.id, input.projectId));
      return nextShots;
    });
    return { saved: true, shots: balanced };
  }),
  updateEditSettings: protectedProcedure.input(z.object({
    projectId: z.number().int().positive(),
    transitionStyle: z.enum(["cut", "crossfade"]),
    captionsEnabled: z.boolean(),
    narrationVolume: z.number().int().min(0).max(150),
    musicVolume: z.number().int().min(0).max(100),
  })).mutation(async ({ ctx, input }) => {
    const db = await getDb();
    if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The project database is unavailable." });
    await db.transaction(async tx => {
      const owned = await tx.select({ id: videoProjects.id, narrationEnabled: videoProjects.narrationEnabled, narrationScript: videoProjects.narrationScript })
        .from(videoProjects).where(and(eq(videoProjects.id, input.projectId), eq(videoProjects.userId, ctx.user.id))).for("update").limit(1);
      if (!owned[0]) throw new TRPCError({ code: "NOT_FOUND", message: "This project does not exist." });
      const active = await tx.select({ id: generationJobs.id }).from(generationJobs)
        .where(and(eq(generationJobs.projectId, input.projectId), inArray(generationJobs.status, ["queued", "running", "assembling"]))).limit(1);
      if (active[0]) throw new TRPCError({ code: "CONFLICT", message: "This project is rendering. Wait for completion before changing its edit settings." });
      if (input.captionsEnabled && (!owned[0].narrationEnabled || !owned[0].narrationScript?.trim())) {
        throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Captions need an enabled narration and its complete saved script." });
      }
      await tx.update(videoProjects).set({
        transitionStyle: input.transitionStyle,
        transitionDurationMs: 350,
        captionsEnabled: input.captionsEnabled ? 1 : 0,
        narrationVolume: input.narrationVolume,
        musicVolume: input.musicVolume,
        updatedAt: new Date(),
      }).where(and(eq(videoProjects.id, input.projectId), eq(videoProjects.userId, ctx.user.id)));
    });
    return { saved: true };
  }),
  generationStatus: protectedProcedure.input(z.object({ projectId: z.number().int().positive() })).query(async ({ ctx, input }) => {
    const db = await getDb();
    if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The project database is unavailable." });
    const owned = await db.select({ id: videoProjects.id }).from(videoProjects)
      .where(and(eq(videoProjects.id, input.projectId), eq(videoProjects.userId, ctx.user.id))).limit(1);
    if (!owned[0]) throw new TRPCError({ code: "NOT_FOUND", message: "This project does not exist." });
    return db.select().from(generationJobs).where(and(eq(generationJobs.projectId, input.projectId), eq(generationJobs.userId, ctx.user.id)))
      .orderBy(desc(generationJobs.createdAt)).limit(10);
  }),
});

export const accessibleStyles = VISUAL_STYLES;
