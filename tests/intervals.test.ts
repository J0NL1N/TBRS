import assert from "node:assert/strict";
import { test } from "node:test";
import { freeIntervals, isFree, mergeIntervals, nextFreeStarts, overlaps } from "../src/lib/intervals.ts";

const H = 3_600_000;
const at = (hour: number) => hour * H;
const span = (from: number, to: number) => ({ start: at(from), end: at(to) });

test("back-to-back intervals do not overlap (half-open ranges)", () => {
  assert.equal(overlaps(span(8, 10), span(10, 12)), false);
  assert.equal(overlaps(span(8, 10), span(9, 11)), true);
  assert.equal(overlaps(span(8, 12), span(9, 10)), true);
});

test("merges overlapping and touching intervals", () => {
  assert.deepEqual(mergeIntervals([span(9, 11), span(8, 10), span(11, 12), span(14, 15)]), [span(8, 12), span(14, 15)]);
});

test("free intervals are the gaps in a window", () => {
  assert.deepEqual(freeIntervals(span(0, 24), [span(8, 12), span(13, 16)]), [span(0, 8), span(12, 13), span(16, 24)]);
  assert.deepEqual(freeIntervals(span(9, 11), [span(8, 12)]), []);
  assert.deepEqual(freeIntervals(span(0, 24), []), [span(0, 24)]);
});

test("isFree respects the half-open rule", () => {
  const busy = [span(8, 12)];
  assert.equal(isFree(busy, span(12, 13)), true);
  assert.equal(isFree(busy, span(6, 8)), true);
  assert.equal(isFree(busy, span(11, 13)), false);
});

test("next free starts skip busy blocks and stay on the slot grid", () => {
  const busy = [span(8, 12), span(13, 16)];
  // A 2 h request at 9: the 12 to 13 gap is too short, so the first fit is 16.
  assert.deepEqual(nextFreeStarts(busy, { from: at(9), duration: 2 * H, step: H / 2, until: at(48), limit: 2 }), [at(16), at(18)]);
  // A 1 h request fits in the gap.
  assert.deepEqual(nextFreeStarts(busy, { from: at(9), duration: H, step: H / 2, until: at(48), limit: 1 }), [at(12)]);
  // Nothing fits before the search horizon.
  assert.deepEqual(nextFreeStarts([span(0, 48)], { from: at(9), duration: H, step: H / 2, until: at(24), limit: 2 }), []);
});
