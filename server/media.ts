import { writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { buildCaptionCues, formatSrtTimestamp } from "@shared/editing";
import type { RenderSceneSlice } from "@shared/editing";

const execFileAsync = promisify(execFile);
type TransitionStyle = "cut" | "crossfade";

async function run(command: string, args: string[], timeout = 180_000) {
  try {
    return await execFileAsync(command, args, { timeout, maxBuffer: 8 * 1024 * 1024 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "media command failed";
    throw new Error(`${command} failed: ${message.slice(0, 240)}`);
  }
}

export async function probeDurationSeconds(filePath: string): Promise<number> {
  const { stdout } = await run("ffprobe", [
    "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", filePath,
  ], 20_000);
  const duration = Number(stdout.trim());
  if (!Number.isFinite(duration) || duration <= 0) throw new Error("Media file has no readable duration.");
  return duration;
}

async function concatVideoFiles(paths: string[], destination: string): Promise<string> {
  if (!paths.length) throw new Error("No generated video clips are available to assemble.");
  if (paths.length === 1) return paths[0];
  const inputs = paths.flatMap(path => ["-i", path]);
  const filters = paths.map((_, index) => `[${index}:v:0]fps=30,setsar=1,settb=AVTB,setpts=PTS-STARTPTS,format=yuv420p[v${index}]`).join(";")
    + ";" + paths.map((_, index) => `[v${index}]`).join("") + `concat=n=${paths.length}:v=1:a=0[outv]`;
  await run("ffmpeg", ["-y", ...inputs, "-filter_complex", filters, "-map", "[outv]", "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p", "-movflags", "+faststart", destination]);
  return destination;
}

async function mergeAttempts(paths: string[], destination: string): Promise<string> {
  if (!paths.length) throw new Error("No generated video clips are available to assemble.");
  if (paths.length === 1) return paths[0];
  const inputs = paths.flatMap(path => ["-i", path]);
  const filters = paths.map((_, index) => `[${index}:v:0]scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,fps=30,setsar=1,settb=AVTB,setpts=PTS-STARTPTS,format=yuv420p[v${index}]`).join(";")
    + ";" + paths.map((_, index) => `[v${index}]`).join("") + `concat=n=${paths.length}:v=1:a=0[outv]`;
  await run("ffmpeg", ["-y", ...inputs, "-filter_complex", filters, "-map", "[outv]", "-an", "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p", "-movflags", "+faststart", destination]);
  return destination;
}

async function normalizeClip(source: string, destination: string, targetSeconds: number) {
  const sourceSeconds = await probeDurationSeconds(source);
  const paddingSeconds = Math.max(0, targetSeconds - sourceSeconds);
  const filter = [
    "scale=720:1280:force_original_aspect_ratio=increase",
    "crop=720:1280",
    "fps=30",
    "setsar=1",
    `tpad=stop_mode=clone:stop_duration=${paddingSeconds.toFixed(3)}`,
    `trim=duration=${targetSeconds.toFixed(3)}`,
    "setpts=PTS-STARTPTS",
    "format=yuv420p",
  ].join(",");
  await run("ffmpeg", [
    "-y", "-i", source, "-vf", filter, "-an", "-t", targetSeconds.toFixed(3),
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p",
    "-movflags", "+faststart", destination,
  ]);
}

async function extractSceneSlice(source: string, destination: string, offsetSeconds: number, durationSeconds: number) {
  const filter = [
    `trim=start=${offsetSeconds.toFixed(3)}:duration=${durationSeconds.toFixed(3)}`,
    "setpts=PTS-STARTPTS",
    "fps=30",
    "setsar=1",
    "format=yuv420p",
  ].join(",");
  await run("ffmpeg", ["-y", "-i", source, "-vf", filter, "-an", "-t", durationSeconds.toFixed(3),
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p", "-movflags", "+faststart", destination]);
}

function narrationSpeedFactor(sourceSeconds: number, targetSeconds: number) {
  const factor = sourceSeconds / targetSeconds;
  if (factor < 0.8 || factor > 1.25) {
    throw new Error("Narration timing differs too much from the script estimate. Adjust the script or narration delivery and try again; no text was removed.");
  }
  return Math.max(0.8, Math.min(1.25, factor));
}

function makeSrt(script: string, durationSeconds: number) {
  return buildCaptionCues(script, durationSeconds).map((cue, index) =>
    `${index + 1}\n${formatSrtTimestamp(cue.startSeconds)} --> ${formatSrtTimestamp(cue.endSeconds)}\n${cue.text}\n`,
  ).join("\n");
}

function filterValue(value: string) {
  return value.replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\\'").replace(/\[/g, "\\[").replace(/\]/g, "\\]");
}

function subtitlesFilter(path: string) {
  const fontStyle = "FontName=DejaVu Sans,FontSize=24,PrimaryColour=&H00FFFFFF,OutlineColour=&H00160F0C,BorderStyle=1,Outline=2,Shadow=0,Alignment=2,MarginV=84";
  return `subtitles=filename='${filterValue(path)}':force_style='${fontStyle}'`;
}

interface ScenePart {
  shotId: number;
  paths: string[];
  durationSeconds: number;
}

function groupSceneParts(paths: string[], durations: number[], shotIds: number[]): ScenePart[] {
  const scenes: ScenePart[] = [];
  for (let index = 0; index < paths.length; index += 1) {
    const shotId = shotIds[index];
    const previous = scenes.at(-1);
    if (previous && previous.shotId === shotId) {
      previous.paths.push(paths[index]);
      previous.durationSeconds += durations[index];
    } else {
      scenes.push({ shotId, paths: [paths[index]], durationSeconds: durations[index] });
    }
  }
  return scenes;
}

async function assembleWithCrossfades(scenes: ScenePart[], destination: string, targetSeconds: number, transitionDurationMs: number) {
  if (scenes.length < 2) return concatVideoFiles(scenes.flatMap(scene => scene.paths), destination);
  const sceneFiles: string[] = [];
  for (let index = 0; index < scenes.length; index += 1) {
    const path = await concatVideoFiles(scenes[index].paths, `${destination}.scene-${index}.mp4`);
    sceneFiles.push(path);
  }
  const fadeSeconds = Math.min(
    Math.max(0.12, Math.min(1.2, transitionDurationMs / 1000)),
    ...scenes.map(scene => Math.max(0.12, scene.durationSeconds / 3)),
  );
  const extraTail = fadeSeconds * (scenes.length - 1);
  const filterParts = sceneFiles.map((_, index) => {
    // Normalize frame rate after padding and timestamp reset for xfade.
    const pad = index === sceneFiles.length - 1 ? `tpad=stop_mode=clone:stop_duration=${extraTail.toFixed(3)},` : "";
    return `[${index}:v:0]${pad}setpts=PTS-STARTPTS,fps=30,setsar=1,format=yuv420p[v${index}]`;
  });
  let previous = "v0";
  let accumulatedDuration = scenes[0].durationSeconds;
  for (let index = 1; index < sceneFiles.length; index += 1) {
    const offset = Math.max(0, accumulatedDuration - fadeSeconds);
    const next = `xfade${index}`;
    filterParts.push(`[${previous}][v${index}]xfade=transition=fade:duration=${fadeSeconds.toFixed(3)}:offset=${offset.toFixed(3)},fps=30[${next}]`);
    previous = next;
    accumulatedDuration += scenes[index].durationSeconds - fadeSeconds;
  }
  const inputs = sceneFiles.flatMap(path => ["-i", path]);
  await run("ffmpeg", ["-y", ...inputs, "-filter_complex", filterParts.join(";"), "-map", `[${previous}]`, "-an", "-t", targetSeconds.toFixed(3),
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p", "-movflags", "+faststart", destination]);
  return destination;
}

export async function assembleShort(input: {
  clipGroups: string[][];
  clipDurationsSeconds: number[];
  clipShotIds?: number[];
  clipSceneParts?: RenderSceneSlice[][];
  outputPath: string;
  targetDurationSeconds: number;
  narrationPath?: string;
  musicPath?: string;
  narrationScript?: string;
  captionsEnabled?: boolean;
  transitionStyle?: TransitionStyle;
  transitionDurationMs?: number;
  narrationVolume?: number;
  musicVolume?: number;
}) {
  if (!input.clipGroups.length || input.clipGroups.length !== input.clipDurationsSeconds.length) {
    throw new Error("The video assembly plan is incomplete.");
  }
  if (input.clipShotIds && input.clipShotIds.length !== input.clipGroups.length) {
    throw new Error("The scene assembly plan does not match its generated clips.");
  }
  if (input.clipSceneParts && input.clipSceneParts.length !== input.clipGroups.length) {
    throw new Error("The timed scene slices do not match the generated clips.");
  }
  const scenePaths: string[] = [];
  const sceneDurations: number[] = [];
  const sceneShotIds: number[] = [];
  for (let index = 0; index < input.clipGroups.length; index += 1) {
    const mergedPath = `${input.outputPath}.source-${index}.mp4`;
    const normalizedPath = `${input.outputPath}.part-${index}.mp4`;
    const sourcePath = await mergeAttempts(input.clipGroups[index], mergedPath);
    await normalizeClip(sourcePath, normalizedPath, input.clipDurationsSeconds[index]);
    const slices = input.clipSceneParts?.[index];
    if (!slices) {
      scenePaths.push(normalizedPath);
      sceneDurations.push(input.clipDurationsSeconds[index]);
      sceneShotIds.push(input.clipShotIds?.[index] ?? 0);
      continue;
    }
    if (!slices.length) throw new Error("A generated clip has no matching saved scene intervals.");
    let expectedOffset = 0;
    for (let partIndex = 0; partIndex < slices.length; partIndex += 1) {
      const slice = slices[partIndex];
      if (slice.segmentOffsetSeconds !== expectedOffset || slice.durationSeconds < 1) {
        throw new Error("Saved scene intervals contain a gap, overlap, or invalid duration.");
      }
      const coversWholeClip = slices.length === 1 && slice.segmentOffsetSeconds === 0
        && slice.durationSeconds === input.clipDurationsSeconds[index];
      const slicePath = coversWholeClip ? normalizedPath : `${input.outputPath}.scene-part-${index}-${partIndex}.mp4`;
      if (!coversWholeClip) await extractSceneSlice(normalizedPath, slicePath, slice.segmentOffsetSeconds, slice.durationSeconds);
      scenePaths.push(slicePath);
      sceneDurations.push(slice.durationSeconds);
      sceneShotIds.push(slice.shotId);
      expectedOffset += slice.durationSeconds;
    }
    if (expectedOffset !== input.clipDurationsSeconds[index]) {
      throw new Error("Saved scene intervals do not cover the full generated clip.");
    }
  }

  const picturePath = `${input.outputPath}.picture.mp4`;
  const sceneParts = groupSceneParts(scenePaths, sceneDurations, sceneShotIds);
  const requestedTransition = input.transitionStyle ?? "cut";
  if (requestedTransition === "crossfade" && sceneParts.length > 1) {
    await assembleWithCrossfades(sceneParts, picturePath, input.targetDurationSeconds, input.transitionDurationMs ?? 350);
  } else {
    const concatList = `${input.outputPath}.concat.txt`;
    const quoteConcat = (value: string) => `'${value.replace(/'/g, "'\\''")}'`;
    await writeFile(concatList, scenePaths.map(path => `file ${quoteConcat(path)}`).join("\n") + "\n", "utf8");
    await run("ffmpeg", ["-y", "-f", "concat", "-safe", "0", "-i", concatList, "-c", "copy", "-movflags", "+faststart", picturePath]);
  }

  const target = input.targetDurationSeconds;
  const fadeSeconds = Math.min(1.5, target / 5);
  const voiceGain = Math.min(1.5, Math.max(0, (input.narrationVolume ?? 100) / 100));
  const musicGain = Math.min(1, Math.max(0, (input.musicVolume ?? 20) / 100));
  let audioInputArgs: string[] = [];
  let audioFilter = "";
  if (input.narrationPath && input.musicPath) {
    const voiceSeconds = await probeDurationSeconds(input.narrationPath);
    const speed = narrationSpeedFactor(voiceSeconds, target);
    audioInputArgs = ["-i", input.narrationPath, "-stream_loop", "-1", "-i", input.musicPath];
    audioFilter = [
      `[1:a]aformat=sample_rates=44100:channel_layouts=stereo,atempo=${speed.toFixed(4)},atrim=duration=${target.toFixed(3)},apad=pad_dur=0.5,volume=${voiceGain.toFixed(3)}[voice]`,
      `[2:a]aformat=sample_rates=44100:channel_layouts=stereo,atrim=duration=${target.toFixed(3)},apad=pad_dur=0.5,afade=t=out:st=${Math.max(0, target - fadeSeconds).toFixed(3)}:d=${fadeSeconds.toFixed(3)},volume=${musicGain.toFixed(3)}[music]`,
      "[voice][music]amix=inputs=2:duration=first:dropout_transition=0.5,alimiter=limit=0.95[aout]",
    ].join(";");
  } else if (input.narrationPath) {
    const voiceSeconds = await probeDurationSeconds(input.narrationPath);
    const speed = narrationSpeedFactor(voiceSeconds, target);
    audioInputArgs = ["-i", input.narrationPath];
    audioFilter = `[1:a]aformat=sample_rates=44100:channel_layouts=stereo,atempo=${speed.toFixed(4)},atrim=duration=${target.toFixed(3)},apad=pad_dur=0.5,volume=${voiceGain.toFixed(3)}[aout]`;
  } else if (input.musicPath) {
    audioInputArgs = ["-stream_loop", "-1", "-i", input.musicPath];
    audioFilter = `[1:a]aformat=sample_rates=44100:channel_layouts=stereo,atrim=duration=${target.toFixed(3)},apad=pad_dur=0.5,afade=t=out:st=${Math.max(0, target - fadeSeconds).toFixed(3)}:d=${fadeSeconds.toFixed(3)},volume=${musicGain.toFixed(3)}[aout]`;
  }

  let captionArgs: string[] = [];
  if (input.captionsEnabled) {
    if (!input.narrationScript?.trim()) throw new Error("Captions need the complete saved narration script.");
    const cues = makeSrt(input.narrationScript, target);
    if (!cues) throw new Error("Captions could not be generated from the saved narration script.");
    const captionPath = `${input.outputPath}.captions.srt`;
    await writeFile(captionPath, cues, "utf8");
    captionArgs = ["-vf", subtitlesFilter(captionPath), "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p"];
  } else {
    captionArgs = ["-c:v", "copy"];
  }

  if (audioFilter) {
    await run("ffmpeg", ["-y", "-i", picturePath, ...audioInputArgs, "-filter_complex", audioFilter,
      "-map", "0:v:0", "-map", "[aout]", ...captionArgs, "-t", target.toFixed(3), "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", input.outputPath]);
  } else {
    await run("ffmpeg", ["-y", "-i", picturePath, "-map", "0:v:0", ...captionArgs, "-t", target.toFixed(3), "-movflags", "+faststart", input.outputPath]);
  }

  const finalDurationSeconds = await probeDurationSeconds(input.outputPath);
  if (finalDurationSeconds > target + 0.25) throw new Error("The assembled short exceeds its authorized duration cap.");
  return { finalDurationSeconds };
}
