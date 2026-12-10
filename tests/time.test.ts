import assert from "node:assert/strict";
import { test } from "node:test";
import {
  addDays,
  DAY,
  formatRange,
  HOUR,
  localDate,
  localTime,
  localToUtc,
  startOfDayUtc,
} from "../src/lib/time.ts";

const LA = "America/Los_Angeles";
const NY = "America/New_York";

test("converts lab-local time to UTC in winter and summer", () => {
  assert.deepEqual(localToUtc("2026-11-17", "09:00", LA), { ok: true, ms: Date.parse("2026-11-17T17:00:00Z") });
  assert.deepEqual(localToUtc("2026-07-01", "09:00", LA), { ok: true, ms: Date.parse("2026-07-01T16:00:00Z") });
  assert.deepEqual(localToUtc("2026-11-17", "09:00", NY), { ok: true, ms: Date.parse("2026-11-17T14:00:00Z") });
});

test("rejects a time skipped by the spring daylight saving change", () => {
  // 2027-03-14 02:00 to 03:00 does not exist in Los Angeles.
  assert.deepEqual(localToUtc("2027-03-14", "02:30", LA), { ok: false, reason: "nonexistent" });
  assert.equal(localToUtc("2027-03-14", "03:00", LA).ok, true);
});

test("rejects a time repeated by the autumn daylight saving change", () => {
  // 2027-11-07 01:00 to 02:00 happens twice in Los Angeles.
  assert.deepEqual(localToUtc("2027-11-07", "01:30", LA), { ok: false, reason: "ambiguous" });
  assert.equal(localToUtc("2027-11-07", "02:00", LA).ok, true);
});

test("rejects malformed dates and times", () => {
  assert.deepEqual(localToUtc("2026-02-30", "09:00", LA), { ok: false, reason: "invalid" });
  assert.deepEqual(localToUtc("2026-11-17", "24:00", LA), { ok: false, reason: "invalid" });
});

test("a daylight saving day is 23 or 25 hours long", () => {
  const spring = startOfDayUtc("2027-03-15", LA) - startOfDayUtc("2027-03-14", LA);
  const autumn = startOfDayUtc("2027-11-08", LA) - startOfDayUtc("2027-11-07", LA);
  const normal = startOfDayUtc("2026-11-18", LA) - startOfDayUtc("2026-11-17", LA);
  assert.equal(spring, 23 * HOUR);
  assert.equal(autumn, 25 * HOUR);
  assert.equal(normal, DAY);
});

test("round-trips an instant through local date and time", () => {
  const ms = Date.parse("2026-11-18T06:30:00Z"); // 10:30 PM on the 17th in Los Angeles
  assert.equal(localDate(ms, LA), "2026-11-17");
  assert.equal(localTime(ms, LA), "22:30");
  assert.equal(localDate(ms, NY), "2026-11-18");
});

test("addDays crosses month and year boundaries", () => {
  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2026-03-01", -1), "2026-02-28");
});

test("formats a range, spelling out the end date across midnight", () => {
  const start = Date.parse("2026-11-18T06:00:00Z"); // 10 PM PST on the 17th
  assert.equal(formatRange(start, start + 2 * HOUR, LA), "Tue, Nov 17, 10:00 PM – Wed, Nov 18, 12:00 AM PST");
  assert.equal(formatRange(start - 12 * HOUR, start - 10 * HOUR, LA), "Tue, Nov 17, 10:00 AM – 12:00 PM PST");
});
