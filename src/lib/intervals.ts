// Pure interval arithmetic for availability. Intervals are half-open
// [start, end) in UTC milliseconds, so back-to-back bookings never overlap.
// No imports: runs under `node --test` without a database or framework.

export type Interval = { start: number; end: number };

export function overlaps(a: Interval, b: Interval): boolean {
  return a.start < b.end && b.start < a.end;
}

/** Sort and merge overlapping or touching intervals. */
export function mergeIntervals(list: Interval[]): Interval[] {
  const sorted = list.filter((i) => i.end > i.start).sort((a, b) => a.start - b.start);
  const out: Interval[] = [];
  for (const item of sorted) {
    const last = out[out.length - 1];
    if (last && item.start <= last.end) last.end = Math.max(last.end, item.end);
    else out.push({ ...item });
  }
  return out;
}

/** The parts of `window` not covered by any busy interval. */
export function freeIntervals(window: Interval, busy: Interval[]): Interval[] {
  const out: Interval[] = [];
  let cursor = window.start;
  for (const b of mergeIntervals(busy)) {
    if (b.end <= window.start || b.start >= window.end) continue;
    if (b.start > cursor) out.push({ start: cursor, end: b.start });
    cursor = Math.max(cursor, b.end);
  }
  if (cursor < window.end) out.push({ start: cursor, end: window.end });
  return out;
}

export function isFree(busy: Interval[], candidate: Interval): boolean {
  return !busy.some((b) => overlaps(b, candidate));
}

/**
 * Earliest start times at or after `from`, on the slot grid anchored at `from`,
 * where `duration` fits without touching a busy interval. Results do not overlap
 * each other.
 */
export function nextFreeStarts(
  busy: Interval[],
  opts: { from: number; duration: number; step: number; until: number; limit: number },
): number[] {
  const merged = mergeIntervals(busy);
  const out: number[] = [];
  let t = opts.from;
  while (out.length < opts.limit && t + opts.duration <= opts.until) {
    const candidate = { start: t, end: t + opts.duration };
    const blocker = merged.find((b) => overlaps(b, candidate));
    if (!blocker) {
      out.push(t);
      t += opts.duration;
    } else {
      t = opts.from + Math.ceil((blocker.end - opts.from) / opts.step) * opts.step;
    }
  }
  return out;
}
