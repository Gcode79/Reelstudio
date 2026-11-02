import { and, desc, eq } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { MAX_VIDEO_SECONDS, VISUAL_STYLES } from "@shared/billing";
import { generationJobs, videoProjects, videoShots } from "../drizzle/schema";
import { getDb } from "./db";
import { getGenerationAccess } from "./billing";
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
    durationSeconds: z.number().int().min(1).max(MAX_VIDEO_SECONDS),
    visualStyle: styleIdSchema,
  })).mutation(async ({ ctx, input }) => {
    const access = await requireStyle(ctx.user.id, input.visualStyle);
    if (input.durationSeconds > access.maxDurationSeconds) {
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
      durationSeconds: input.durationSeconds,
      status: "draft",
    });
    const projectId = Number((created as unknown as [{ insertId: number }])[0]?.insertId);
    if (!Number.isSafeInteger(projectId) || projectId <= 0) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The project draft could not be saved." });
    const perShot = Math.max(1, Math.round(input.durationSeconds / shotNames.length));
    await db.insert(videoShots).values(shotNames.map((_, position) => ({
      projectId,
      position,
      prompt: shotPrompts[position],
      visualStyle: input.visualStyle,
      durationSeconds: perShot,
    })));
    return { projectId };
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
    const owned = await db.select({ id: videoProjects.id }).from(videoProjects)
      .where(and(eq(videoProjects.id, input.projectId), eq(videoProjects.userId, ctx.user.id))).limit(1);
    if (!owned[0]) throw new TRPCError({ code: "NOT_FOUND", message: "This project does not exist." });
    const updated = await db.update(videoShots).set({ prompt: input.prompt, visualStyle: input.visualStyle })
      .where(and(eq(videoShots.id, input.shotId), eq(videoShots.projectId, input.projectId)));
    if (updated[0].affectedRows < 1) throw new TRPCError({ code: "NOT_FOUND", message: "This shot does not exist." });
    await db.update(videoProjects).set({ updatedAt: new Date() }).where(eq(videoProjects.id, input.projectId));
    return { saved: true };
  }),
  reorderShots: protectedProcedure.input(z.object({
    projectId: z.number().int().positive(),
    shotIds: z.array(z.number().int().positive()).min(1).max(40),
  })).mutation(async ({ ctx, input }) => {
    const db = await getDb();
    if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The project database is unavailable." });
    const owned = await db.select({ id: videoProjects.id }).from(videoProjects)
      .where(and(eq(videoProjects.id, input.projectId), eq(videoProjects.userId, ctx.user.id))).limit(1);
    if (!owned[0]) throw new TRPCError({ code: "NOT_FOUND", message: "This project does not exist." });
    if (new Set(input.shotIds).size !== input.shotIds.length) throw new TRPCError({ code: "BAD_REQUEST", message: "Each shot can appear only once in the edit order." });
    const currentShots = await db.select({ id: videoShots.id }).from(videoShots).where(eq(videoShots.projectId, input.projectId));
    const currentIds = currentShots.map(shot => shot.id).sort((a, b) => a - b);
    const nextIds = [...input.shotIds].sort((a, b) => a - b);
    if (currentIds.length !== nextIds.length || currentIds.some((id, index) => id !== nextIds[index])) {
      throw new TRPCError({ code: "BAD_REQUEST", message: "The order must contain every shot in this project exactly once." });
    }
    await db.transaction(async tx => {
      for (const [position, shotId] of input.shotIds.entries()) {
        await tx.update(videoShots).set({ position }).where(and(eq(videoShots.id, shotId), eq(videoShots.projectId, input.projectId)));
      }
      await tx.update(videoProjects).set({ updatedAt: new Date() }).where(eq(videoProjects.id, input.projectId));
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
