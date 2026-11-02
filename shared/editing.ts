export interface TimedShot {
  id: number;
  durationSeconds: number;
}

export interface CaptionCue {
  text: string;
  startSeconds: number;
  endSeconds: number;
}

export interface RenderSceneSlice {
  shotId: number;
  segmentOffsetSeconds: number;
  globalStartSeconds: number;
  durationSeconds: number;
}

/** Map one provider clip to all exact scene intervals that overlap it. */
export function splitRenderSegmentByScenes(
  shots: readonly TimedShot[],
  segmentStartSeconds: number,
  segmentDurationSeconds: number,
  totalDurationSeconds: number,
): RenderSceneSlice[] {
  if (!shots.length || new Set(shots.map(shot => shot.id)).size !== shots.length) {
    throw new Error("The scene timing data is incomplete.");
  }
  if (!Number.isInteger(totalDurationSeconds) || totalDurationSeconds < 1
    || !Number.isInteger(segmentStartSeconds) || segmentStartSeconds < 0
    || !Number.isInteger(segmentDurationSeconds) || segmentDurationSeconds < 1
    || segmentStartSeconds + segmentDurationSeconds > totalDurationSeconds) {
    throw new Error("The render segment is outside the saved project runtime.");
  }
  const shotTotal = shots.reduce((sum, shot) => sum + shot.durationSeconds, 0);
  if (shotTotal !== totalDurationSeconds || shots.some(shot => !Number.isInteger(shot.durationSeconds) || shot.durationSeconds < 1)) {
    throw new Error("Scene timings do not match the saved project runtime.");
  }

  const segmentEndSeconds = segmentStartSeconds + segmentDurationSeconds;
  const slices: RenderSceneSlice[] = [];
  let shotStartSeconds = 0;
  for (const shot of shots) {
    const shotEndSeconds = shotStartSeconds + shot.durationSeconds;
    const overlapStart = Math.max(segmentStartSeconds, shotStartSeconds);
    const overlapEnd = Math.min(segmentEndSeconds, shotEndSeconds);
    if (overlapEnd > overlapStart) {
      slices.push({
        shotId: shot.id,
        segmentOffsetSeconds: overlapStart - segmentStartSeconds,
        globalStartSeconds: overlapStart,
        durationSeconds: overlapEnd - overlapStart,
      });
    }
    shotStartSeconds = shotEndSeconds;
  }
  if (slices.reduce((sum, slice) => sum + slice.durationSeconds, 0) !== segmentDurationSeconds) {
    throw new Error("The saved scene boundaries do not fully cover this render segment.");
  }
  return slices;
}

/**
 * Change one shot's duration while preserving the project runtime. Other shots
 * are rebalanced proportionally to their existing durations, with a one-second
 * floor so even a very short three-beat storyboard remains editable.
 */
export function rebalanceShotDurations<T extends TimedShot>(
  shots: readonly T[],
  shotId: number,
  requestedSeconds: number,
  totalDurationSeconds: number,
): T[] {
  if (!Number.isInteger(totalDurationSeconds) || totalDurationSeconds < shots.length) {
    throw new Error("The project is too short to give every scene one second.");
  }
  if (!Number.isInteger(requestedSeconds) || requestedSeconds < 1) {
    throw new Error("A scene must be at least one second long.");
  }
  if (!shots.length || new Set(shots.map(shot => shot.id)).size !== shots.length) {
    throw new Error("The scene timing data is incomplete.");
  }
  const currentTotal = shots.reduce((sum, shot) => sum + shot.durationSeconds, 0);
  if (currentTotal !== totalDurationSeconds || shots.some(shot => !Number.isInteger(shot.durationSeconds) || shot.durationSeconds < 1)) {
    throw new Error("Scene timings do not match the saved project runtime.");
  }
  const targetIndex = shots.findIndex(shot => shot.id === shotId);
  if (targetIndex < 0) throw new Error("The selected scene is not in this project.");
  const maxTarget = totalDurationSeconds - (shots.length - 1);
  if (requestedSeconds > maxTarget) {
    throw new Error(`A scene cannot exceed ${maxTarget} seconds while preserving at least one second for every other scene.`);
  }
  if (shots.length === 1) {
    if (requestedSeconds !== totalDurationSeconds) throw new Error("A single-scene project must keep its full runtime.");
    return shots.map(shot => ({ ...shot, durationSeconds: requestedSeconds }));
  }

  const others = shots.map((shot, index) => ({ shot, index })).filter(item => item.index !== targetIndex);
  const remaining = totalDurationSeconds - requestedSeconds;
  let open = [...others];
  let budget = remaining;
  const allocations = new Map<number, number>();

  while (open.length) {
    const weightTotal = open.reduce((sum, item) => sum + item.shot.durationSeconds, 0);
    const belowMinimum = open.filter(item => budget * item.shot.durationSeconds / weightTotal < 1);
    if (belowMinimum.length) {
      for (const item of belowMinimum) allocations.set(item.index, 1);
      budget -= belowMinimum.length;
      const fixed = new Set(belowMinimum.map(item => item.index));
      open = open.filter(item => !fixed.has(item.index));
      continue;
    }
    const shares = open.map(item => {
      const raw = budget * item.shot.durationSeconds / weightTotal;
      return { ...item, raw, whole: Math.floor(raw) };
    });
    let spare = budget - shares.reduce((sum, item) => sum + item.whole, 0);
    shares.sort((a, b) => (b.raw - b.whole) - (a.raw - a.whole) || a.index - b.index);
    for (const item of shares) {
      allocations.set(item.index, item.whole + (spare > 0 ? 1 : 0));
      if (spare > 0) spare -= 1;
    }
    break;
  }

  return shots.map((shot, index) => ({
    ...shot,
    durationSeconds: index === targetIndex ? requestedSeconds : allocations.get(index) ?? 1,
  }));
}

/** Split all narration words into deterministic, proportional subtitle cues. */
export function buildCaptionCues(script: string, durationSeconds: number, maxWordsPerCue = 7): CaptionCue[] {
  const words = script.trim().split(/\s+/).filter(Boolean);
  if (!words.length || !Number.isFinite(durationSeconds) || durationSeconds < 1) return [];
  const duration = Math.floor(durationSeconds);
  const safeMaxWords = Math.max(1, Math.floor(maxWordsPerCue));
  const cueCount = Math.min(Math.ceil(words.length / safeMaxWords), duration);
  const wordsPerCue = Math.ceil(words.length / cueCount);
  const cues: CaptionCue[] = [];
  let previousEnd = 0;
  for (let start = 0; start < words.length; start += wordsPerCue) {
    const end = Math.min(words.length, start + wordsPerCue);
    const cueEnd = end === words.length
      ? duration
      : Math.max(previousEnd + 1, Math.round(end / words.length * duration));
    cues.push({
      text: words.slice(start, end).join(" "),
      startSeconds: previousEnd,
      endSeconds: Math.min(duration, cueEnd),
    });
    previousEnd = Math.min(duration, cueEnd);
  }
  return cues;
}

export function formatSrtTimestamp(seconds: number): string {
  const milliseconds = Math.max(0, Math.round(seconds * 1000));
  const hours = Math.floor(milliseconds / 3_600_000);
  const minutes = Math.floor((milliseconds % 3_600_000) / 60_000);
  const wholeSeconds = Math.floor((milliseconds % 60_000) / 1000);
  const remainder = milliseconds % 1000;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}:${String(wholeSeconds).padStart(2, "0")},${String(remainder).padStart(3, "0")}`;
}
