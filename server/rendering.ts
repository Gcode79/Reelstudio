import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { and, asc, desc, eq, inArray, isNotNull, isNull, or, sql } from "drizzle-orm";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import {
  CREDITS_PER_GENERATED_SECOND,
  CREDIT_PACKS,
  FREE_TRIAL,
  GEMINI_MAX_ATTEMPTS_PER_SEGMENT,
  GEMINI_TTS_USD_PER_SECOND,
  GEMINI_VIDEO_USD_PER_SECOND,
  LYRIA_SONG_USD_ESTIMATE,
  MAX_VIDEO_SECONDS,
  MUSIC_STYLES,
  NARRATION_VOICES,
  PLANS,
  SCRIPT_WORDS_PER_MINUTE,
  completedRenderCost,
  estimateGeminiProviderCostUsd,
  estimateNarrationDurationSeconds,
  maximumRenderReservation,
  GEMINI_MAX_CLIP_SECONDS,
  planRenderSegments,
  VISUAL_STYLES,
} from "@shared/billing";
import { splitRenderSegmentByScenes } from "@shared/editing";
import {
  billingAccounts,
  creditTransactions,
  creditWallets,
  generationJobs,
  generationSegments,
  videoProjects,
  videoShots,
} from "../drizzle/schema";
import { getDb } from "./db";
import { lockRenderLimits, renderLimitConfig, reserveRenderSpend } from "./renderLimits";
import { getGenerationAccess } from "./billing";
import { protectedProcedure, router } from "./_core/trpc";
import {
  createGeminiMusic,
  createGeminiSpeech,
  createGeminiVideo,
  decodeInlineMedia,
  downloadGeminiMedia,
  GeminiApiError,
  getAudioContent,
  getGeminiFileState,
  getGeminiInteraction,
  getVideoContent,
  type GeminiInteraction,
  type GeminiMediaContent,
} from "./geminiVideo";
import { assembleShort, probeDurationSeconds } from "./media";
import { storageGetSignedUrl, storagePut } from "./storage";

const activeWorkers = new Set<number>();
const MAX_VIDEO_BYTES = 64 * 1024 * 1024;
const MAX_AUDIO_BYTES = 48 * 1024 * 1024;
const POLL_INTERVAL_MS = 5_000;
const MAX_TASK_WAIT_MS = 20 * 60_000;
const WORKER_LEASE_SECONDS = 180;
const nextLease = sql`TIMESTAMPADD(SECOND, ${WORKER_LEASE_SECONDS}, CURRENT_TIMESTAMP)`;
const expiredLease = or(isNull(generationJobs.workerLeaseUntil), sql`${generationJobs.workerLeaseUntil} <= CURRENT_TIMESTAMP`);
const RENDERABLE_JOB_STATES = ["queued", "running", "assembling"] as const;

function duplicateKey(error: unknown) {
  return typeof error === "object" && error !== null &&
    (("code" in error && (error as { code?: string }).code === "ER_DUP_ENTRY") ||
      ("errno" in error && (error as { errno?: number }).errno === 1062));
}

function safeError(error: unknown) {
  const message = error instanceof Error ? error.message : "The render could not be completed.";
  return message.replace(/AIza[0-9A-Za-z_-]{20,}/g, "[redacted]").slice(0, 600);
}

function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function requireDb() {
  const db = await getDb();
  if (!db) throw new TRPCError({ code: "INTERNAL_SERVER_ERROR", message: "The generation database is unavailable." });
  return db;
}

async function ownedProject(userId: number, projectId: number) {
  const db = await requireDb();
  const rows = await db.select().from(videoProjects)
    .where(and(eq(videoProjects.id, projectId), eq(videoProjects.userId, userId))).limit(1);
  if (!rows[0]) throw new TRPCError({ code: "NOT_FOUND", message: "This project does not exist." });
  const shots = await db.select().from(videoShots).where(eq(videoShots.projectId, projectId)).orderBy(videoShots.position);
  if (!shots.length) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Add at least one scene before rendering." });
  return { project: rows[0], shots };
}

function renderReasons(access: Awaited<ReturnType<typeof getGenerationAccess>>, project: Awaited<ReturnType<typeof ownedProject>>["project"], shots: Awaited<ReturnType<typeof ownedProject>>["shots"]) {
  const reasons: string[] = [];
  if (project.durationSeconds > MAX_VIDEO_SECONDS) reasons.push(`The app maximum is ${MAX_VIDEO_SECONDS} seconds.`);
  if (project.durationSeconds > access.maxDurationSeconds) reasons.push(`Your current access allows videos up to ${access.maxDurationSeconds} seconds.`);
  const styles = [...new Set(shots.map(shot => shot.visualStyle))];
  if (styles.some(style => !access.allowedStyles.includes(style as typeof access.allowedStyles[number]))) {
    reasons.push("One or more scenes use a visual style that is not included in your current access.");
  }
  if (project.narrationEnabled && !project.narrationScript?.trim()) {
    reasons.push("Add the narration script or turn narration off before rendering.");
  }
  if (project.narrationEnabled && project.narrationScript) {
    const scriptSeconds = estimateNarrationDurationSeconds(project.narrationScript);
    if (scriptSeconds > access.maxDurationSeconds) {
      reasons.push(`Your full script is about ${scriptSeconds} seconds. Shorten it or choose a plan with a ${scriptSeconds}-second cap; Reelcraft will not truncate the script.`);
    }
  }
  const creditCost = maximumRenderReservation(project.durationSeconds, access.maxClipAttempts);
  const retryText = access.maxClipAttempts > 1 ? "including one retry per clip" : "for one attempt per clip";
  if (creditCost > access.credits) reasons.push(`This render reserves up to ${creditCost} credits ${retryText}; your available balance is ${access.credits}.`);
  return { reasons, creditCost };
}

function renderProjectVersion(project: typeof videoProjects.$inferSelect, shots: typeof videoShots.$inferSelect[]) {
  const renderInput = {
    project: [project.id, project.prompt, project.durationSeconds, project.narrationEnabled, project.narrationScript,
      project.narrationVoice, project.musicEnabled, project.musicStyle, project.musicPrompt, project.transitionStyle,
      project.transitionDurationMs, project.captionsEnabled, project.narrationVolume, project.musicVolume],
    shots: shots.map(shot => [shot.id, shot.position, shot.durationSeconds, shot.prompt, shot.visualStyle]),
  };
  return createHash("sha256").update(JSON.stringify(renderInput)).digest("hex");
}

function renderQuoteVersion(input: {
  projectVersion: string;
  maxDurationSeconds: number;
  availableCredits: number;
  creditCost: number;
  maxAttemptsPerSegment: number;
  estimatedProviderCostUsd: number;
  accountTier: string;
  allowedStyles: string[];
}) {
  return createHash("sha256").update(JSON.stringify(input)).digest("hex");
}

async function makeQuote(userId: number, projectId: number) {
  const access = await getGenerationAccess(userId);
  const { project, shots } = await ownedProject(userId, projectId);
  const { reasons, creditCost } = renderReasons(access, project, shots);
  const narrationRequested = Boolean(project.narrationEnabled && project.narrationVolume > 0);
  const musicRequested = Boolean(project.musicEnabled && project.musicVolume > 0);
  const projectVersion = renderProjectVersion(project, shots);
  const estimatedProviderCostUsd = estimateGeminiProviderCostUsd(project.durationSeconds, narrationRequested, musicRequested, access.maxClipAttempts);
  const accountTier = access.isPaid ? "paid" : "trial/free";
  const quoteVersion = renderQuoteVersion({
    projectVersion,
    maxDurationSeconds: access.maxDurationSeconds,
    availableCredits: access.credits,
    creditCost,
    maxAttemptsPerSegment: access.maxClipAttempts,
    estimatedProviderCostUsd,
    accountTier,
    allowedStyles: access.allowedStyles,
  });
  return {
    projectId,
    projectVersion,
    quoteVersion,
    allowed: reasons.length === 0,
    reasons,
    durationSeconds: project.durationSeconds,
    maxDurationSeconds: access.maxDurationSeconds,
    availableCredits: access.credits,
    creditCost,
    maxAttemptsPerSegment: access.maxClipAttempts,
    estimatedProviderCostUsd,
    narrationEnabled: Boolean(project.narrationEnabled),
    musicEnabled: Boolean(project.musicEnabled),
    styles: [...new Set(shots.map(shot => shot.visualStyle))],
    styleLimit: access.allowedStyles.length,
    accountTier,
    provider: "Google Gemini API",
    note: "Provider usage is estimated, can change, and is billed by Google to the configured API account. App credits are reserved before generation and reconciled after completion.",
  };
}

function styleName(styleId: string) {
  return VISUAL_STYLES.find(item => item.id === styleId)?.name ?? styleId;
}

function wordsInScript(script: string | null | undefined, startSeconds: number, durationSeconds: number, totalSeconds: number) {
  if (!script?.trim()) return "";
  const words = script.trim().split(/\s+/);
  const start = Math.floor(words.length * startSeconds / Math.max(totalSeconds, 1));
  const end = Math.max(start + 1, Math.ceil(words.length * (startSeconds + durationSeconds) / Math.max(totalSeconds, 1)));
  return words.slice(start, end).join(" ");
}

function buildClipPrompt(project: typeof videoProjects.$inferSelect, clip: { position: number; startSeconds: number; durationSeconds: number }, shots: typeof videoShots.$inferSelect[], totalClips: number, retry: boolean) {
  const sceneSlices = splitRenderSegmentByScenes(shots, clip.startSeconds, clip.durationSeconds, project.durationSeconds);
  const timeEnd = Math.min(project.durationSeconds, clip.startSeconds + clip.durationSeconds);
  const music = MUSIC_STYLES.find(item => item.id === project.musicStyle);
  const timedScenes = sceneSlices.map((slice, index) => {
    const shot = shots.find(item => item.id === slice.shotId);
    if (!shot) throw new GeminiApiError("A saved scene prompt is missing from this render segment.");
    const segmentEnd = slice.segmentOffsetSeconds + slice.durationSeconds;
    const excerpt = wordsInScript(project.narrationScript, slice.globalStartSeconds, slice.durationSeconds, project.durationSeconds);
    return [
      `BEAT ${index + 1}: within this generated clip, show this scene from ${slice.segmentOffsetSeconds}s to ${segmentEnd}s; in the finished video it runs from ${slice.globalStartSeconds}s to ${slice.globalStartSeconds + slice.durationSeconds}s.`,
      `Visual style: ${styleName(shot.visualStyle)}. Scene direction: ${shot.prompt}`,
      excerpt ? `Visually support this narration beat without rendering text: “${excerpt}”` : "Use purposeful visual action, a clear beginning, and a resolved end beat for this scene.",
    ].join("\n");
  });
  return [
    "Generate original video pixels, not a storyboard, still image, or text answer.",
    `Create a portrait 9:16 ${clip.durationSeconds}-second visual segment for a premium short. This is segment ${clip.position + 1} of ${totalClips}, from about ${clip.startSeconds}s to ${timeEnd}s of the finished video.`,
    "Render every timed scene beat below, in order. Change scene direction and visual style at each listed boundary; align those changes as closely as possible to the stated timecodes. Keep different scenes visually distinct.",
    ...timedScenes,
    `Overall story context: ${project.prompt}`,
    retry ? "This is a fresh replacement take for this whole timed sequence. Preserve each beat's subject design, wardrobe, setting, palette, and camera direction; introduce fresh motion that can follow the first take." : "Keep each main subject recognizably consistent throughout its own scene beat.",
    `Use a ${music?.name ?? "cinematic ambient"} mood in the visuals only. Do not generate dialogue, voiceover, music, subtitles, captions, titles, logos, or readable text; sound will be mixed separately.`,
  ].join("\n\n");
}

async function waitForInteraction(jobId: number, token: string, interactionId: string) {
  const started = Date.now();
  while (Date.now() - started < MAX_TASK_WAIT_MS) {
    await heartbeat(jobId, token);
    const interaction = await getGeminiInteraction(interactionId);
    const status = interaction.status.toLowerCase();
    if (["completed", "succeeded", "success"].includes(status)) return interaction;
    if (["failed", "cancelled", "canceled", "expired"].includes(status)) {
      throw new GeminiApiError(interaction.error?.message || "Gemini marked this generation as failed.");
    }
    await sleep(POLL_INTERVAL_MS);
  }
  throw new GeminiApiError("Gemini generation took too long. The project remains saved; retry the render to resume.");
}

class WorkerLeaseLost extends Error {}

function claimedJob(jobId: number, token: string) {
  return and(
    eq(generationJobs.id, jobId),
    eq(generationJobs.workerLockToken, token),
    inArray(generationJobs.status, [...RENDERABLE_JOB_STATES]),
    sql`${generationJobs.workerLeaseUntil} > CURRENT_TIMESTAMP`,
  );
}

async function heartbeat(jobId: number, token: string) {
  const db = await requireDb();
  const [result] = await db.update(generationJobs).set({ workerLeaseUntil: nextLease })
    .where(claimedJob(jobId, token));
  if (result.affectedRows !== 1) throw new WorkerLeaseLost();
}

type WorkerTransaction = Parameters<Parameters<Awaited<ReturnType<typeof requireDb>>["transaction"]>[0]>[0];

// Lock the claim until every related write commits, so recovery cannot acquire
// it between the ownership check and a segment, project, or ledger update.
async function withWorkerClaim<T>(
  jobId: number,
  token: string,
  write: (tx: WorkerTransaction, job: typeof generationJobs.$inferSelect) => Promise<T>,
) {
  const db = await requireDb();
  return db.transaction(async tx => {
    const [job] = await tx.select().from(generationJobs).where(claimedJob(jobId, token)).for("update").limit(1);
    if (!job) throw new WorkerLeaseLost();
    return write(tx, job);
  });
}

async function updateSegment(
  jobId: number,
  token: string,
  segmentId: number,
  changes: Partial<typeof generationSegments.$inferInsert>,
) {
  await withWorkerClaim(jobId, token, async tx => {
    await tx.update(generationSegments).set({ ...changes, updatedAt: new Date() })
      .where(and(eq(generationSegments.id, segmentId), eq(generationSegments.jobId, jobId)));
  });
}

async function finishParallelWork(tasks: Promise<void>[]) {
  const failure = (await Promise.allSettled(tasks)).find(result => result.status === "rejected");
  if (failure) throw failure.reason;
}

async function mediaBuffer(content: GeminiMediaContent, maxBytes: number) {
  if (content.data) return decodeInlineMedia(content, maxBytes);
  if (!content.uri) throw new GeminiApiError("Gemini completed without returning an output media file.");
  const fileId = content.uri.match(/\/files\/([A-Za-z0-9_-]+)/)?.[1];
  if (!fileId) throw new GeminiApiError("Gemini returned an unsupported media-file reference.");
  const started = Date.now();
  while (Date.now() - started < 3 * 60_000) {
    const state = (await getGeminiFileState(fileId)).toUpperCase();
    if (state === "ACTIVE") return downloadGeminiMedia(content.uri, maxBytes);
    if (state === "FAILED") throw new GeminiApiError("Gemini could not finalize its output media file.");
    await sleep(POLL_INTERVAL_MS);
  }
  throw new GeminiApiError("Gemini's output file did not become available in time.");
}

function audioExtension(content: GeminiMediaContent) {
  const mime = content.mime_type ?? content.mimeType ?? "audio/wav";
  return mime.includes("mpeg") || mime.includes("mp3") ? "mp3" : "wav";
}

async function saveAudioOutput(jobId: number, token: string, kind: "narration" | "music") {
  const db = await requireDb();
  const jobs = await db.select().from(generationJobs).where(eq(generationJobs.id, jobId)).limit(1);
  const job = jobs[0];
  if (!job) throw new GeminiApiError("The render job was not found.");
  const isNarration = kind === "narration";
  const interactionId = isNarration ? job.narrationInteractionId : job.musicInteractionId;
  if (!interactionId) throw new GeminiApiError(`The ${kind} task has no Gemini interaction ID.`);
  const interaction = await waitForInteraction(jobId, token, interactionId);
  const content = getAudioContent(interaction);
  if (!content) throw new GeminiApiError(`Gemini completed without ${kind} audio.`);
  const data = await mediaBuffer(content, MAX_AUDIO_BYTES);
  const ext = audioExtension(content);
  await heartbeat(jobId, token);
  const stored = await storagePut(`reelcraft/users/${job.userId}/projects/${job.projectId}/jobs/${job.id}/${kind}.${ext}`, data, ext === "mp3" ? "audio/mpeg" : "audio/wav");
  const now = new Date();
  await withWorkerClaim(jobId, token, async tx => {
    await tx.update(generationJobs).set(isNarration
      ? { narrationAssetKey: stored.key, narrationStatus: "completed", updatedAt: now }
      : { musicAssetKey: stored.key, musicStatus: "completed", updatedAt: now }
    ).where(eq(generationJobs.id, jobId));
    await tx.update(videoProjects).set(isNarration
      ? { narrationStorageKey: stored.key, updatedAt: now }
      : { musicStorageKey: stored.key, updatedAt: now }
    ).where(eq(videoProjects.id, job.projectId));
  });
}

async function ensureAudio(jobId: number, token: string, kind: "narration" | "music") {
  const db = await requireDb();
  const [jobRows] = await Promise.all([
    db.select().from(generationJobs).where(eq(generationJobs.id, jobId)).limit(1),
  ]);
  const job = jobRows[0];
  if (!job) throw new GeminiApiError("The render job was not found.");
  const [projectRows] = await Promise.all([
    db.select().from(videoProjects).where(eq(videoProjects.id, job.projectId)).limit(1),
  ]);
  const project = projectRows[0];
  if (!project) throw new GeminiApiError("The project was not found.");

  if (kind === "narration") {
    if (!project.narrationEnabled) return;
    if (job.narrationStatus === "completed") return;
    if (!job.narrationInteractionId) {
      await reserveRenderSpend(job.requestedDurationSeconds * GEMINI_TTS_USD_PER_SECOND);
      await heartbeat(jobId, token);
      const interaction = await createGeminiSpeech(
        project.narrationScript ?? "",
        project.narrationVoice,
        "Warm, natural short-form storyteller. Clear articulation and medium pacing. Read the supplied words verbatim; do not add an intro, outro, or ad-lib.",
      );
      await withWorkerClaim(jobId, token, async tx => {
        await tx.update(generationJobs).set({ narrationInteractionId: interaction.id, narrationStatus: "running", updatedAt: new Date() }).where(eq(generationJobs.id, jobId));
      });
    }
  } else {
    if (!project.musicEnabled) return;
    if (job.musicStatus === "completed") return;
    if (!job.musicInteractionId) {
      const style = MUSIC_STYLES.find(item => item.id === project.musicStyle) ?? MUSIC_STYLES[0];
      const customBrief = project.musicPrompt?.trim();
      const prompt = [
        "Create an original instrumental soundtrack for a short-form vertical video.",
        style.prompt,
        `Target duration approximately ${project.durationSeconds} seconds.`,
        "Instrumental only: no vocals, no lyrics, no spoken words. Start gently, build to a warm middle, then resolve cleanly for an editor fade-out.",
        customBrief ? `Creative direction: ${customBrief}` : "",
      ].filter(Boolean).join("\n");
      await reserveRenderSpend(LYRIA_SONG_USD_ESTIMATE);
      await heartbeat(jobId, token);
      const interaction = await createGeminiMusic(prompt);
      await withWorkerClaim(jobId, token, async tx => {
        await tx.update(generationJobs).set({ musicInteractionId: interaction.id, musicStatus: "running", updatedAt: new Date() }).where(eq(generationJobs.id, jobId));
      });
    }
  }
  await saveAudioOutput(jobId, token, kind);
}

async function storeClipOutput(jobId: number, segmentId: number, interaction: GeminiInteraction, token: string, maxAttempts: number) {
  const db = await requireDb();
  const video = getVideoContent(interaction);
  if (!video) throw new GeminiApiError("Gemini completed without a video clip.");
  await updateSegment(jobId, token, segmentId, { status: "saving", providerFileUri: video.uri ?? null });
  const data = await mediaBuffer(video, MAX_VIDEO_BYTES);
  await heartbeat(jobId, token);
  const folder = await mkdtemp(join(tmpdir(), "reelcraft-clip-"));
  try {
    const localPath = join(folder, "clip.mp4");
    await writeFile(localPath, data);
    const duration = await probeDurationSeconds(localPath);
    const rows = await db.select().from(generationSegments).where(eq(generationSegments.id, segmentId)).limit(1);
    const segment = rows[0];
    if (!segment) throw new GeminiApiError("The scene clip record disappeared.");
    await heartbeat(jobId, token);
    const stored = await storagePut(
      `reelcraft/users/${(await db.select({ userId: generationJobs.userId }).from(generationJobs).where(eq(generationJobs.id, jobId)).limit(1))[0]?.userId}/jobs/${jobId}/scene-${segment.position + 1}/attempt-${segment.attemptCount}.mp4`,
      data,
      "video/mp4",
    );
    await withWorkerClaim(jobId, token, async tx => {
      const currentUsage = segment.providerUsageSeconds + Math.ceil(duration);
      const currentDurationMs = segment.actualDurationMilliseconds + Math.round(duration * 1000);
      const needsRetry = duration < segment.requestedDurationSeconds - 0.5 && segment.attemptCount < maxAttempts;
      await tx.update(generationSegments).set({
        ...(needsRetry
          ? { retryAssetKey: segment.retryAssetKey ?? stored.key, assetKey: null, providerInteractionId: null, status: "queued" as const }
          : { assetKey: stored.key, status: "completed" as const }),
        actualDurationMilliseconds: currentDurationMs,
        providerUsageSeconds: currentUsage,
        providerFileUri: null,
        errorMessage: null,
        updatedAt: new Date(),
      }).where(and(eq(generationSegments.id, segmentId), eq(generationSegments.jobId, jobId)));
      const all = await tx.select({ providerUsageSeconds: generationSegments.providerUsageSeconds })
        .from(generationSegments).where(eq(generationSegments.jobId, jobId));
      const generatedDurationSeconds = all.reduce((sum, item) => sum + item.providerUsageSeconds, 0);
      await tx.update(generationJobs).set({ generatedDurationSeconds, updatedAt: new Date() }).where(eq(generationJobs.id, jobId));
    });
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

async function processSegment(jobId: number, segmentId: number, token: string, maxAttempts: number) {
  const db = await requireDb();
  const startAt = Date.now();
  while (Date.now() - startAt < MAX_TASK_WAIT_MS) {
    await heartbeat(jobId, token);
    const rows = await db.select().from(generationSegments).where(and(eq(generationSegments.id, segmentId), eq(generationSegments.jobId, jobId))).limit(1);
    const segment = rows[0];
    if (!segment) throw new GeminiApiError("A render segment could not be found.");
    if (segment.status === "completed") return;

    if (!segment.providerInteractionId) {
      if (segment.attemptCount >= maxAttempts) {
        throw new GeminiApiError("A scene could not be generated after the allowed retry. App credits will be returned.");
      }
      const parents = await db.select({ job: generationJobs, project: videoProjects, shot: videoShots })
        .from(generationJobs)
        .innerJoin(videoProjects, eq(generationJobs.projectId, videoProjects.id))
        .innerJoin(generationSegments, eq(generationSegments.jobId, generationJobs.id))
        .innerJoin(videoShots, and(eq(generationSegments.shotId, videoShots.id), eq(videoShots.projectId, videoProjects.id)))
        .where(and(eq(generationJobs.id, jobId), eq(generationSegments.id, segmentId))).limit(1);
      const parent = parents[0];
      if (!parent) throw new GeminiApiError("The scene prompt is unavailable.");
      const clip = { position: segment.position, startSeconds: Math.max(0, segment.position * GEMINI_MAX_CLIP_SECONDS), durationSeconds: segment.requestedDurationSeconds };
      const projectShots = await db.select().from(videoShots).where(eq(videoShots.projectId, parent.project.id)).orderBy(videoShots.position);
      const basePrompt = segment.prompt || buildClipPrompt(parent.project, clip, projectShots, Math.ceil(parent.project.durationSeconds / GEMINI_MAX_CLIP_SECONDS), false);
      const prompt = segment.attemptCount > 0
        ? `${basePrompt}\n\nCreate a fresh replacement take. Preserve the same subject, style, and setting, but use different natural movement so this version can follow the first take.`
        : basePrompt;
      await reserveRenderSpend(GEMINI_MAX_CLIP_SECONDS * GEMINI_VIDEO_USD_PER_SECOND);
      await heartbeat(jobId, token);
      const interaction = await createGeminiVideo(prompt);
      await updateSegment(jobId, token, segmentId, {
        status: "running",
        providerInteractionId: interaction.id,
        attemptCount: segment.attemptCount + 1,
        errorMessage: null,
      });
      continue;
    }

    let interaction: GeminiInteraction;
    try {
      interaction = await getGeminiInteraction(segment.providerInteractionId);
    } catch (error) {
      if (segment.attemptCount < maxAttempts) {
        await updateSegment(jobId, token, segmentId, { status: "queued", providerInteractionId: null, errorMessage: safeError(error) });
        continue;
      }
      throw error;
    }
    const state = interaction.status.toLowerCase();
    if (["failed", "cancelled", "canceled", "expired"].includes(state)) {
      if (segment.attemptCount < maxAttempts) {
        await updateSegment(jobId, token, segmentId, { status: "queued", providerInteractionId: null, errorMessage: "Gemini could not finish this clip; retrying once." });
        continue;
      }
      throw new GeminiApiError(interaction.error?.message || "Gemini marked a scene as failed.");
    }
    if (!["completed", "succeeded", "success"].includes(state)) {
      await sleep(POLL_INTERVAL_MS);
      continue;
    }
    await storeClipOutput(jobId, segmentId, interaction, token, maxAttempts);
  }
  throw new GeminiApiError("A scene took too long to render. The project remains saved; try resuming the render.");
}

async function downloadStoredAsset(key: string, destination: string) {
  const signedUrl = await storageGetSignedUrl(key);
  const response = await fetch(signedUrl, { signal: AbortSignal.timeout(120_000) });
  if (!response.ok) throw new Error(`Saved media download failed (${response.status}).`);
  const contentLength = Number(response.headers.get("content-length") ?? 0);
  if (contentLength > MAX_VIDEO_BYTES) throw new Error("A saved scene clip is larger than the assembly limit.");
  const data = Buffer.from(await response.arrayBuffer());
  if (!data.length || data.length > MAX_VIDEO_BYTES) throw new Error("A saved scene clip is empty or too large.");
  await writeFile(destination, data);
}

async function settleCredits(jobId: number, token: string, generatedSeconds: number, outputKey: string, finalDurationSeconds: number) {
  await withWorkerClaim(jobId, token, async (tx, job) => {
    if (generatedSeconds > job.reservedCredits) throw new Error("Provider output exceeded the credit reservation; the render was stopped for review.");
    const actualCharge = Math.min(job.reservedCredits, completedRenderCost(generatedSeconds));
    const trialSpent = Math.min(actualCharge, job.trialCreditsReserved);
    const paidSpent = actualCharge - trialSpent;
    const trialRefund = Math.max(0, job.trialCreditsReserved - trialSpent);
    const paidRefund = Math.max(0, job.paidCreditsReserved - paidSpent);
    const refundAmount = trialRefund + paidRefund;
    if (refundAmount > 0) {
      try {
        await tx.insert(creditTransactions).values({
          userId: job.userId,
          amount: refundAmount,
          kind: "refund",
          sourceKey: `render:${job.id}:settlement`,
          description: `Unused render reservation returned for job ${job.id}`,
        });
        await tx.update(creditWallets).set({
          balance: sql`${creditWallets.balance} + ${refundAmount}`,
          trialBalance: sql`${creditWallets.trialBalance} + ${trialRefund}`,
          paidBalance: sql`${creditWallets.paidBalance} + ${paidRefund}`,
        }).where(eq(creditWallets.userId, job.userId));
      } catch (error) {
        if (!duplicateKey(error)) throw error;
      }
    }
    const now = new Date();
    await tx.update(generationJobs).set({
      status: "completed",
      generatedDurationSeconds: generatedSeconds,
      billedCredits: actualCharge,
      finalDurationSeconds: Math.round(finalDurationSeconds),
      outputStorageKey: outputKey,
      errorMessage: null,
      workerLockToken: null,
      workerLeaseUntil: null,
      updatedAt: now,
    }).where(eq(generationJobs.id, job.id));
    await tx.update(videoProjects).set({ status: "ready", previewUrl: `/manus-storage/${outputKey}`, updatedAt: now }).where(eq(videoProjects.id, job.projectId));
  });
}

async function refundFailedJob(jobId: number, token: string, error: unknown) {
  await withWorkerClaim(jobId, token, async (tx, job) => {
    if (job.reservedCredits > 0) {
      try {
        await tx.insert(creditTransactions).values({
          userId: job.userId,
          amount: job.reservedCredits,
          kind: "refund",
          sourceKey: `render:${job.id}:failed-refund`,
          description: `Render reservation returned for failed job ${job.id}`,
        });
        await tx.update(creditWallets).set({
          balance: sql`${creditWallets.balance} + ${job.reservedCredits}`,
          trialBalance: sql`${creditWallets.trialBalance} + ${job.trialCreditsReserved}`,
          paidBalance: sql`${creditWallets.paidBalance} + ${job.paidCreditsReserved}`,
        }).where(eq(creditWallets.userId, job.userId));
      } catch (duplicateError) {
        if (!duplicateKey(duplicateError)) throw duplicateError;
      }
    }
    const message = safeError(error);
    const now = new Date();
    await tx.update(generationJobs).set({ status: "failed", errorMessage: message, workerLockToken: null, workerLeaseUntil: null, updatedAt: now }).where(eq(generationJobs.id, job.id));
    await tx.update(videoProjects).set({ status: "failed", updatedAt: now }).where(eq(videoProjects.id, job.projectId));
  });
}

async function runWorker(jobId: number, token: string) {
  if (activeWorkers.has(jobId)) return;
  activeWorkers.add(jobId);
  let folder: string | undefined;
  let renewing = false;
  const renewal = setInterval(async () => {
    if (renewing) return;
    renewing = true;
    try { await heartbeat(jobId, token); }
    catch (error) {
      if (error instanceof WorkerLeaseLost) clearInterval(renewal);
    } finally { renewing = false; }
  }, WORKER_LEASE_SECONDS * 1000 / 3);
  renewal.unref();
  try {
    const db = await requireDb();
    await heartbeat(jobId, token);
    const job = await withWorkerClaim(jobId, token, async (tx, job) => {
      await tx.update(generationJobs).set({ status: "running", updatedAt: new Date() }).where(eq(generationJobs.id, jobId));
      await tx.update(videoProjects).set({ status: "generating", updatedAt: new Date() }).where(eq(videoProjects.id, job.projectId));
      return job;
    });
    const segments = await db.select({
      id: generationSegments.id,
      shotProjectId: videoShots.projectId,
    }).from(generationSegments).innerJoin(videoShots, eq(videoShots.id, generationSegments.shotId))
      .where(eq(generationSegments.jobId, jobId)).orderBy(generationSegments.position);
    if (!segments.length || segments.some(segment => segment.shotProjectId !== job.projectId)) {
      throw new Error("The render job does not have a valid scene plan.");
    }

    await finishParallelWork([
      job.narrationStatus === "not_requested" ? Promise.resolve() : ensureAudio(jobId, token, "narration"),
      job.musicStatus === "not_requested" ? Promise.resolve() : ensureAudio(jobId, token, "music"),
    ]);

    for (let index = 0; index < segments.length; index += 2) {
      await finishParallelWork(segments.slice(index, index + 2).map(segment => processSegment(jobId, segment.id, token, job.maxAttemptsPerSegment)));
    }
    await withWorkerClaim(jobId, token, async tx => {
      await tx.update(generationJobs).set({ status: "assembling", updatedAt: new Date() }).where(eq(generationJobs.id, jobId));
    });

    const finalJobRows = await db.select().from(generationJobs).where(eq(generationJobs.id, jobId)).limit(1);
    const finalJob = finalJobRows[0];
    const projectRows = await db.select().from(videoProjects).where(eq(videoProjects.id, job.projectId)).limit(1);
    const project = projectRows[0];
    if (!finalJob || !project) throw new Error("The project or render record was removed.");
    const projectShots = await db.select().from(videoShots).where(eq(videoShots.projectId, job.projectId)).orderBy(videoShots.position);
    if (!projectShots.length) throw new Error("The project no longer has any saved scenes.");
    const finalSegments = await db.select().from(generationSegments).where(eq(generationSegments.jobId, jobId)).orderBy(generationSegments.position);
    if (!finalSegments.length || finalSegments.some(segment => segment.status !== "completed" || !segment.assetKey)) {
      throw new Error("Not all requested scenes produced a usable clip.");
    }

    folder = await mkdtemp(join(tmpdir(), "reelcraft-render-"));
    const clipGroups: string[][] = [];
    const clipDurations: number[] = [];
    for (const segment of finalSegments) {
      const group: string[] = [];
      for (const key of [segment.retryAssetKey, segment.assetKey].filter((value): value is string => Boolean(value))) {
        const path = join(folder, `segment-${segment.position}-attempt-${group.length}.mp4`);
        await downloadStoredAsset(key, path);
        group.push(path);
      }
      clipGroups.push(group);
      clipDurations.push(segment.requestedDurationSeconds);
    }
    const narrationPath = finalJob.narrationAssetKey ? join(folder, `narration.${finalJob.narrationAssetKey.toLowerCase().endsWith(".mp3") ? "mp3" : "wav"}`) : undefined;
    const musicPath = finalJob.musicAssetKey ? join(folder, `music.${finalJob.musicAssetKey.toLowerCase().endsWith(".mp3") ? "mp3" : "wav"}`) : undefined;
    if (finalJob.narrationAssetKey && narrationPath) await downloadStoredAsset(finalJob.narrationAssetKey, narrationPath);
    if (finalJob.musicAssetKey && musicPath) await downloadStoredAsset(finalJob.musicAssetKey, musicPath);
    const outputPath = join(folder, "reelcraft-final.mp4");
    const clipSceneParts = finalSegments.map(segment => splitRenderSegmentByScenes(
      projectShots,
      segment.position * GEMINI_MAX_CLIP_SECONDS,
      segment.requestedDurationSeconds,
      finalJob.requestedDurationSeconds,
    ));
    const assembly = await assembleShort({
      clipGroups,
      clipDurationsSeconds: clipDurations,
      clipSceneParts,
      outputPath,
      targetDurationSeconds: finalJob.requestedDurationSeconds,
      narrationPath,
      musicPath,
      narrationScript: project.narrationScript ?? undefined,
      captionsEnabled: Boolean(project.captionsEnabled),
      transitionStyle: project.transitionStyle,
      transitionDurationMs: project.transitionDurationMs,
      narrationVolume: project.narrationVolume,
      musicVolume: project.musicVolume,
    });
    const outputData = await readFile(outputPath);
    if (outputData.byteLength > 128 * 1024 * 1024) throw new Error("The assembled short exceeds the 128 MB storage limit.");
    await heartbeat(jobId, token);
    const stored = await storagePut(`reelcraft/users/${job.userId}/projects/${job.projectId}/renders/${job.id}/final.mp4`, outputData, "video/mp4");
    const usageRows = await db.select({ providerUsageSeconds: generationSegments.providerUsageSeconds }).from(generationSegments).where(eq(generationSegments.jobId, jobId));
    const generatedSeconds = usageRows.reduce((sum, row) => sum + row.providerUsageSeconds, 0);
    await settleCredits(jobId, token, generatedSeconds, stored.key, assembly.finalDurationSeconds);
  } catch (error) {
    if (!(error instanceof WorkerLeaseLost)) {
      console.error(`[render] Job ${jobId} failed:`, safeError(error));
      try { await refundFailedJob(jobId, token, error); }
      catch (refundError) {
        if (!(refundError instanceof WorkerLeaseLost)) console.error(`[render] Could not settle failed job ${jobId}:`, safeError(refundError));
      }
    }
  } finally {
    clearInterval(renewal);
    if (folder) await rm(folder, { recursive: true, force: true }).catch(() => undefined);
    activeWorkers.delete(jobId);
  }
}

async function acquireAndRun(jobId: number) {
  if (activeWorkers.has(jobId)) return;
  const db = await requireDb();
  const token = randomUUID();
  const { maxConcurrentJobs } = renderLimitConfig();
  const acquired = await db.transaction(async tx => {
    await lockRenderLimits(tx);
    const [{ active }] = await tx.select({ active: sql<number>`count(*)`.mapWith(Number) })
      .from(generationJobs).where(and(
        inArray(generationJobs.status, [...RENDERABLE_JOB_STATES]),
        isNotNull(generationJobs.workerLockToken),
        sql`${generationJobs.workerLeaseUntil} > CURRENT_TIMESTAMP`,
      ));
    if (active >= maxConcurrentJobs) return false;
    const [result] = await tx.update(generationJobs).set({ workerLockToken: token, workerLeaseUntil: nextLease })
      .where(and(
        eq(generationJobs.id, jobId),
        inArray(generationJobs.status, [...RENDERABLE_JOB_STATES]),
        expiredLease,
      ));
    return result.affectedRows === 1;
  });
  if (!acquired) return;
  void runWorker(jobId, token);
}

async function startRender(userId: number, projectId: number, expectedQuoteVersion: string) {
  const quote = await makeQuote(userId, projectId);
  if (!quote.allowed) throw new TRPCError({ code: "PRECONDITION_FAILED", message: quote.reasons.join(" ") });
  if (quote.quoteVersion !== expectedQuoteVersion) throw new TRPCError({ code: "CONFLICT", message: "This project or its render estimate changed. Review the updated quote before starting." });
  const db = await requireDb();
  const jobId = await db.transaction(async tx => {
    const lockedProject = await tx.select().from(videoProjects)
      .where(and(eq(videoProjects.id, projectId), eq(videoProjects.userId, userId))).for("update").limit(1);
    if (!lockedProject[0]) throw new TRPCError({ code: "NOT_FOUND", message: "This project does not exist." });
    const lockedShots = await tx.select().from(videoShots).where(eq(videoShots.projectId, projectId)).orderBy(videoShots.position);
    const lockedProjectVersion = renderProjectVersion(lockedProject[0], lockedShots);
    if (lockedProjectVersion !== quote.projectVersion) throw new TRPCError({ code: "CONFLICT", message: "The project changed after the estimate. Review the updated quote before starting." });
    const current = await tx.select().from(generationJobs)
      .where(and(eq(generationJobs.userId, userId), eq(generationJobs.projectId, projectId), inArray(generationJobs.status, [...RENDERABLE_JOB_STATES])))
      .limit(1);
    if (current[0]) throw new TRPCError({ code: "CONFLICT", message: "This project already has a render in progress." });

    const walletRows = await tx.select().from(creditWallets).where(eq(creditWallets.userId, userId)).for("update").limit(1);
    const wallet = walletRows[0];
    const accountRows = await tx.select().from(billingAccounts).where(eq(billingAccounts.userId, userId)).limit(1);
    const account = accountRows[0];
    const isPaid = account?.subscriptionStatus === "active";
    const trialActive = Boolean(account?.trialEndsAt && account.trialEndsAt.getTime() > Date.now());
    const usableTrial = trialActive ? wallet?.trialBalance ?? 0 : 0;
    const paidBalance = wallet?.paidBalance ?? 0;
    const usable = usableTrial + paidBalance;
    const plan = isPaid && account?.plan !== "free" ? PLANS[account.plan as keyof typeof PLANS] : undefined;
    const maxDurationSeconds = plan?.maxDurationSeconds ?? FREE_TRIAL.maxDurationSeconds;
    const maxAttemptsPerSegment = isPaid || paidBalance > 0 ? GEMINI_MAX_ATTEMPTS_PER_SEGMENT : 1;
    const currentCreditCost = maximumRenderReservation(lockedProject[0].durationSeconds, maxAttemptsPerSegment);
    const allowedStyles = VISUAL_STYLES.slice(0, isPaid ? VISUAL_STYLES.length : FREE_TRIAL.styleCount).map(style => style.id);
    const narrationRequested = Boolean(lockedProject[0].narrationEnabled && lockedProject[0].narrationVolume > 0);
    const musicRequested = Boolean(lockedProject[0].musicEnabled && lockedProject[0].musicVolume > 0);
    const estimatedProviderCostUsd = estimateGeminiProviderCostUsd(lockedProject[0].durationSeconds, narrationRequested, musicRequested, maxAttemptsPerSegment);
    const lockedQuoteVersion = renderQuoteVersion({
      projectVersion: lockedProjectVersion,
      maxDurationSeconds,
      availableCredits: usable,
      creditCost: currentCreditCost,
      maxAttemptsPerSegment,
      estimatedProviderCostUsd,
      accountTier: isPaid ? "paid" : "trial/free",
      allowedStyles,
    });
    if (lockedQuoteVersion !== expectedQuoteVersion) throw new TRPCError({ code: "CONFLICT", message: "Your plan, credits, or project changed. Review the updated render quote before starting." });
    if (lockedProject[0].durationSeconds > maxDurationSeconds || (lockedProject[0].narrationEnabled && lockedProject[0].narrationScript && estimateNarrationDurationSeconds(lockedProject[0].narrationScript) > maxDurationSeconds)) {
      throw new TRPCError({ code: "PRECONDITION_FAILED", message: `Your current access is limited to ${maxDurationSeconds} seconds; the complete script will not be shortened.` });
    }
    if (lockedShots.some(shot => !allowedStyles.includes(shot.visualStyle as typeof allowedStyles[number]))) {
      throw new TRPCError({ code: "FORBIDDEN", message: "One or more shot styles are no longer available on your current plan." });
    }
    if (currentCreditCost !== quote.creditCost) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "Your plan or available credits changed. Refresh the render quote before continuing." });
    if (usable < currentCreditCost) throw new TRPCError({ code: "PRECONDITION_FAILED", message: `You need ${currentCreditCost} available credits to start this render.` });
    const trialReserved = Math.min(usableTrial, currentCreditCost);
    const paidReserved = currentCreditCost - trialReserved;
    if (paidReserved > paidBalance) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "There are not enough current, usable credits for this render." });

    const inserted = await tx.insert(generationJobs).values({
      userId,
      projectId,
      status: "queued",
      providerModel: "gemini-omni-1.1-flash",
      narrationStatus: lockedProject[0].narrationEnabled && lockedProject[0].narrationVolume > 0 ? "queued" : "not_requested",
      musicStatus: lockedProject[0].musicEnabled && lockedProject[0].musicVolume > 0 ? "queued" : "not_requested",
      requestedDurationSeconds: lockedProject[0].durationSeconds,
      reservedCredits: currentCreditCost,
      trialCreditsReserved: trialReserved,
      paidCreditsReserved: paidReserved,
      maxAttemptsPerSegment,
      generatedDurationSeconds: 0,
      finalDurationSeconds: 0,
    });
    const id = Number((inserted as unknown as [{ insertId: number }])[0]?.insertId);
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error("Could not create a durable render-job record.");
    const lockedClipPlan = planRenderSegments(lockedProject[0].durationSeconds);
    const lockedClipRows = lockedClipPlan.map(clip => {
      const sceneSlices = splitRenderSegmentByScenes(lockedShots, clip.startSeconds, clip.durationSeconds, lockedProject[0].durationSeconds);
      const shot = lockedShots.find(item => item.id === sceneSlices[0]?.shotId);
      if (!shot) throw new TRPCError({ code: "PRECONDITION_FAILED", message: "The render timeline does not cover every requested scene." });
      return { clip, shot, prompt: buildClipPrompt(lockedProject[0], clip, lockedShots, lockedClipPlan.length, false) };
    });
    await tx.insert(generationSegments).values(lockedClipRows.map(({ clip, shot, prompt }) => ({
      jobId: id,
      shotId: shot.id,
      position: clip.position,
      requestedDurationSeconds: clip.durationSeconds,
      prompt,
      status: "queued" as const,
      attemptCount: 0,
      extensionCount: 0,
      providerUsageSeconds: 0,
      actualDurationMilliseconds: 0,
    })));
    await tx.insert(creditTransactions).values({
      userId,
      amount: -currentCreditCost,
      kind: "usage_debit",
      sourceKey: `render:${id}:reservation`,
      description: `Reserved credits for ${lockedProject[0].durationSeconds}-second render ${id}`,
    });
    await tx.update(creditWallets).set({
      balance: sql`${creditWallets.balance} - ${currentCreditCost}`,
      trialBalance: sql`${creditWallets.trialBalance} - ${trialReserved}`,
      paidBalance: sql`${creditWallets.paidBalance} - ${paidReserved}`,
    }).where(eq(creditWallets.userId, userId));
    await tx.update(videoProjects).set({ status: "queued", updatedAt: new Date() }).where(eq(videoProjects.id, projectId));
    return { id, reservedCredits: currentCreditCost, maxAttemptsPerSegment, estimatedProviderCostUsd };
  });
  void acquireAndRun(jobId.id).catch(error => console.error(`[render] Could not start job ${jobId.id}:`, safeError(error)));
  return {
    jobId: jobId.id,
    status: "queued" as const,
    reservedCredits: jobId.reservedCredits,
    estimatedProviderCostUsd: jobId.estimatedProviderCostUsd,
  };
}

let recoveryLoopStarted = false;

export function startRenderRecoveryLoop() {
  if (recoveryLoopStarted) return;
  recoveryLoopStarted = true;
  const recover = async () => {
    try {
      const db = await getDb();
      if (!db) return;
      const pending = await db.select({ id: generationJobs.id }).from(generationJobs).where(and(
        inArray(generationJobs.status, [...RENDERABLE_JOB_STATES]),
        expiredLease,
      )).orderBy(asc(generationJobs.createdAt)).limit(12);
      await Promise.all(pending.map(async job => {
        try { await acquireAndRun(job.id); }
        catch (error) { console.error(`[render] Recovery failed for job ${job.id}:`, safeError(error)); }
      }));
    } catch (error) {
      console.error("[render] Recovery scan failed:", safeError(error));
    }
  };
  void recover();
  const timer = setInterval(() => void recover(), 30_000);
  timer.unref?.();
}

export const renderingRouter = router({
  quote: protectedProcedure.input(z.object({ projectId: z.number().int().positive() })).query(async ({ ctx, input }) => makeQuote(ctx.user.id, input.projectId)),
  start: protectedProcedure.input(z.object({ projectId: z.number().int().positive(), quoteVersion: z.string().length(64).regex(/^[0-9a-f]{64}$/i), userConfirmed: z.literal(true) })).mutation(async ({ ctx, input }) => startRender(ctx.user.id, input.projectId, input.quoteVersion)),
  advance: protectedProcedure.input(z.object({ jobId: z.number().int().positive() })).mutation(async ({ ctx, input }) => {
    const db = await requireDb();
    const owned = await db.select({ id: generationJobs.id, status: generationJobs.status })
      .from(generationJobs).where(and(eq(generationJobs.id, input.jobId), eq(generationJobs.userId, ctx.user.id))).limit(1);
    if (!owned[0]) throw new TRPCError({ code: "NOT_FOUND", message: "This render job does not exist." });
    if (RENDERABLE_JOB_STATES.includes(owned[0].status as typeof RENDERABLE_JOB_STATES[number])) void acquireAndRun(input.jobId).catch(error => console.error(`[render] Resume failed for ${input.jobId}:`, safeError(error)));
    return { accepted: true, status: owned[0].status };
  }),
  status: protectedProcedure.input(z.object({ projectId: z.number().int().positive() })).query(async ({ ctx, input }) => {
    const db = await requireDb();
    const owned = await db.select({ id: videoProjects.id }).from(videoProjects)
      .where(and(eq(videoProjects.id, input.projectId), eq(videoProjects.userId, ctx.user.id))).limit(1);
    if (!owned[0]) throw new TRPCError({ code: "NOT_FOUND", message: "This project does not exist." });
    const jobs = await db.select().from(generationJobs)
      .where(and(eq(generationJobs.projectId, input.projectId), eq(generationJobs.userId, ctx.user.id)))
      .orderBy(desc(generationJobs.createdAt)).limit(1);
    const job = jobs[0];
    if (!job) return null;
    const segments = await db.select({ status: generationSegments.status }).from(generationSegments).where(eq(generationSegments.jobId, job.id));
    const completedSegments = segments.filter(segment => segment.status === "completed").length;
    const outputUrl = job.outputStorageKey ? `/api/renderings/${job.id}/media` : null;
    return {
      id: job.id,
      status: job.status,
      requestedDurationSeconds: job.requestedDurationSeconds,
      finalDurationSeconds: job.finalDurationSeconds,
      reservedCredits: job.reservedCredits,
      billedCredits: job.billedCredits,
      generatedDurationSeconds: job.generatedDurationSeconds,
      totalSegments: segments.length,
      completedSegments,
      narrationStatus: job.narrationStatus,
      musicStatus: job.musicStatus,
      outputUrl,
      errorMessage: job.errorMessage,
      updatedAt: job.updatedAt.toISOString(),
    };
  }),
});
