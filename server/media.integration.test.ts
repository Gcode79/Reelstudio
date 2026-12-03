import { execFileSync, spawnSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { assembleShort, probeDurationSeconds } from "./media";

const hasFfmpeg = spawnSync("ffmpeg", ["-version"], { stdio: "ignore" }).status === 0
  && spawnSync("ffprobe", ["-version"], { stdio: "ignore" }).status === 0;
const scratchFolders: string[] = [];

describe.skipIf(!hasFfmpeg)("FFmpeg short assembly", () => {
  afterAll(async () => {
    await Promise.all(scratchFolders.map(folder => rm(folder, { recursive: true, force: true })));
  });

  it("splits intra-clip scene boundaries, chains crossfades, burns captions, and mixes audio", async () => {
    const folder = await mkdtemp(join(tmpdir(), "reelcraft-media-test-"));
    scratchFolders.push(folder);
    const providerClip = join(folder, "single-provider-clip.mp4");
    execFileSync("ffmpeg", [
      "-v", "error", "-y",
      "-f", "lavfi", "-i", "color=c=red:s=320x180:r=30:d=6",
      "-f", "lavfi", "-i", "color=c=blue:s=320x180:r=30:d=4",
      "-filter_complex", "[0:v][1:v]concat=n=2:v=1:a=0,format=yuv420p[v]",
      "-map", "[v]", "-an", "-t", "10", "-c:v", "libx264", "-pix_fmt", "yuv420p", providerClip,
    ]);
    const narrationPath = join(folder, "narration.wav");
    const musicPath = join(folder, "music.wav");
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=10", "-c:a", "pcm_s16le", narrationPath]);
    execFileSync("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "sine=frequency=220:duration=10", "-c:a", "pcm_s16le", musicPath]);
    const outputPath = join(folder, "finished.mp4");
    const result = await assembleShort({
      clipGroups: [[providerClip]],
      clipDurationsSeconds: [10],
      clipSceneParts: [[
        { shotId: 10, segmentOffsetSeconds: 0, globalStartSeconds: 0, durationSeconds: 6 },
        { shotId: 11, segmentOffsetSeconds: 6, globalStartSeconds: 6, durationSeconds: 2 },
        { shotId: 12, segmentOffsetSeconds: 8, globalStartSeconds: 8, durationSeconds: 2 },
      ]],
      outputPath,
      targetDurationSeconds: 10,
      narrationPath,
      musicPath,
      narrationScript: "A tiny comet draws a bright trail across the midnight sky.",
      captionsEnabled: true,
      transitionStyle: "crossfade",
      transitionDurationMs: 350,
      narrationVolume: 100,
      musicVolume: 20,
    });
    const duration = await probeDurationSeconds(outputPath);
    const probe = JSON.parse(execFileSync("ffprobe", ["-v", "error", "-show_streams", "-of", "json", outputPath], { encoding: "utf8" })) as { streams: { codec_type: string; width?: number; height?: number }[] };
    const video = probe.streams.find(stream => stream.codec_type === "video");
    expect(result.finalDurationSeconds).toBeLessThanOrEqual(10.25);
    expect(duration).toBeGreaterThan(9.7);
    expect(video?.width).toBe(720);
    expect(video?.height).toBe(1280);
    expect(probe.streams.some(stream => stream.codec_type === "audio")).toBe(true);
  }, 60_000);
});
