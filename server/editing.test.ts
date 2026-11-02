import { describe, expect, it } from "vitest";
import { buildCaptionCues, formatSrtTimestamp, rebalanceShotDurations, splitRenderSegmentByScenes } from "../shared/editing";

describe("shot timing", () => {
  it("rebalances other scenes proportionally while preserving the project's runtime", () => {
    const result = rebalanceShotDurations([
      { id: 1, durationSeconds: 10 },
      { id: 2, durationSeconds: 10 },
      { id: 3, durationSeconds: 10 },
    ], 1, 12, 30);
    expect(result.map(shot => shot.durationSeconds)).toEqual([12, 9, 9]);
    expect(result.reduce((sum, shot) => sum + shot.durationSeconds, 0)).toBe(30);
  });

  it("does not let one shot consume another scene's minimum time", () => {
    expect(() => rebalanceShotDurations([
      { id: 1, durationSeconds: 10 },
      { id: 2, durationSeconds: 10 },
      { id: 3, durationSeconds: 10 },
    ], 1, 29, 30)).toThrow(/at least one second/);
  });

  it("splits a ten-second provider clip at saved scene boundaries inside the clip", () => {
    const scenes = [{ id: 1, durationSeconds: 6 }, { id: 2, durationSeconds: 14 }, { id: 3, durationSeconds: 10 }];
    expect(splitRenderSegmentByScenes(scenes, 0, 10, 30)).toEqual([
      { shotId: 1, segmentOffsetSeconds: 0, globalStartSeconds: 0, durationSeconds: 6 },
      { shotId: 2, segmentOffsetSeconds: 6, globalStartSeconds: 6, durationSeconds: 4 },
    ]);
    expect(splitRenderSegmentByScenes(scenes, 10, 10, 30)).toEqual([
      { shotId: 2, segmentOffsetSeconds: 0, globalStartSeconds: 10, durationSeconds: 10 },
    ]);
  });

  it("rejects a scene ID that does not belong to the current timeline", () => {
    expect(() => rebalanceShotDurations([{ id: 1, durationSeconds: 30 }], 2, 30, 30)).toThrow(/not in this project/);
  });
});

describe("script captions", () => {
  it("preserves every word and covers the complete authorized duration", () => {
    const script = "Open on the question. Show the small discovery, then reveal the answer.";
    const cues = buildCaptionCues(script, 12, 3);
    expect(cues.flatMap(cue => cue.text.split(/\s+/)).join(" ")).toBe(script);
    expect(cues[0].startSeconds).toBe(0);
    expect(cues.at(-1)?.endSeconds).toBe(12);
    expect(cues.every(cue => cue.endSeconds > cue.startSeconds)).toBe(true);
  });

  it("formats subtitle timestamps with millisecond precision", () => {
    expect(formatSrtTimestamp(62.345)).toBe("00:01:02,345");
  });
});
