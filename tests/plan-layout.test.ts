import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addMonths,
  assignLanes,
  datesOverlap,
  daysBetween,
  formatPlanRange,
  isMonthString,
  lastDay,
  overlappingPairs,
  overlapRange,
} from "../src/lib/plan-layout.ts";

const entry = (id: string, startDate: string, endDate: string) => ({ id, startDate, endDate });

test("month arithmetic crosses years and handles leap years", () => {
  assert.equal(addMonths("2026-11", 3), "2027-02");
  assert.equal(addMonths("2027-01", -1), "2026-12");
  assert.equal(lastDay("2028-02"), "2028-02-29");
  assert.equal(lastDay("2027-02"), "2027-02-28");
  assert.equal(lastDay("2026-12"), "2026-12-31");
  assert.equal(daysBetween("2026-12-31", "2027-01-01"), 1);
  assert.equal(daysBetween("2027-03-01", "2027-02-01"), -28);
  assert.ok(isMonthString("2026-12"));
  assert.ok(!isMonthString("2026-13"));
  assert.ok(!isMonthString("2026-1"));
});

test("inclusive date ranges overlap when they share a day", () => {
  assert.ok(datesOverlap(entry("a", "2027-01-01", "2027-01-10"), entry("b", "2027-01-10", "2027-01-20")));
  assert.ok(!datesOverlap(entry("a", "2027-01-01", "2027-01-09"), entry("b", "2027-01-10", "2027-01-20")));
  assert.deepEqual(overlapRange(entry("a", "2027-01-01", "2027-02-03"), entry("b", "2027-01-19", "2027-03-01")), {
    startDate: "2027-01-19",
    endDate: "2027-02-03",
  });
});

test("lanes stack overlapping entries and reuse free lanes", () => {
  const items = [
    entry("a", "2027-01-01", "2027-01-31"),
    entry("b", "2027-01-15", "2027-02-15"),
    entry("c", "2027-02-01", "2027-02-28"),
    entry("d", "2027-02-16", "2027-03-10"),
  ];
  const { lane, laneCount } = assignLanes(items);
  assert.equal(laneCount, 2);
  assert.equal(lane.get("a"), 0);
  assert.equal(lane.get("b"), 1);
  assert.equal(lane.get("c"), 0, "a ended on Jan 31, so c can use its lane");
  assert.equal(lane.get("d"), 1, "b ended on Feb 15, so d can use its lane");
  assert.equal(assignLanes([]).laneCount, 1);
});

test("overlapping pairs are found once each", () => {
  const pairs = overlappingPairs([
    entry("a", "2027-01-01", "2027-01-31"),
    entry("b", "2027-01-31", "2027-02-10"),
    entry("c", "2027-03-01", "2027-03-02"),
  ]);
  assert.deepEqual(
    pairs.map(([x, y]) => `${x.id}${y.id}`),
    ["ab"],
  );
});

test("plan ranges are labeled with the year", () => {
  assert.equal(formatPlanRange("2027-01-19", "2027-02-03"), "Jan 19 – Feb 3, 2027");
  assert.equal(formatPlanRange("2026-12-01", "2027-01-05"), "Dec 1, 2026 – Jan 5, 2027");
});
