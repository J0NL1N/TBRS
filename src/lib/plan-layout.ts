// Pure date arithmetic and layout for the strategic plan timeline.
// Dates are "YYYY-MM-DD" calendar dates, ranges are inclusive, months are
// "YYYY-MM". No imports: runs under `node --test`.

export type DatedItem = { id: string; startDate: string; endDate: string };

const DAY_MS = 86_400_000;
const MONTH_NAMES = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function utc(date: string): number {
  const [y, m, d] = date.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

export function isMonthString(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

/** Whole days from `from` to `to` (negative if `to` is earlier). */
export function daysBetween(from: string, to: string): number {
  return Math.round((utc(to) - utc(from)) / DAY_MS);
}

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

export function firstDay(month: string): string {
  return `${month}-01`;
}

/** Last day of the month, "YYYY-MM-DD". */
export function lastDay(month: string): string {
  const next = utc(firstDay(addMonths(month, 1)));
  return new Date(next - DAY_MS).toISOString().slice(0, 10);
}

export function monthOf(date: string): string {
  return date.slice(0, 7);
}

/** "2027-01-19" to "Jan 19, 2027". */
export function formatPlanDate(date: string): string {
  const [y, m, d] = date.split("-").map(Number);
  return `${MONTH_NAMES[m - 1]} ${d}, ${y}`;
}

/** "2027-01" to "Jan 2027". */
export function formatMonth(month: string): string {
  return `${MONTH_NAMES[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
}

/** An inclusive range, such as "Jan 19 – Feb 3, 2027" or "Dec 1, 2026 – Jan 5, 2027". */
export function formatPlanRange(startDate: string, endDate: string): string {
  if (startDate.slice(0, 4) !== endDate.slice(0, 4)) return `${formatPlanDate(startDate)} – ${formatPlanDate(endDate)}`;
  const short = (date: string) => formatPlanDate(date).replace(/, \d{4}$/, "");
  return `${short(startDate)} – ${formatPlanDate(endDate)}`;
}

/** Inclusive ranges overlap when each starts on or before the other ends. */
export function datesOverlap(a: DatedItem, b: DatedItem): boolean {
  return a.startDate <= b.endDate && b.startDate <= a.endDate;
}

/** The shared part of two overlapping inclusive ranges. */
export function overlapRange(a: DatedItem, b: DatedItem): { startDate: string; endDate: string } {
  return {
    startDate: a.startDate > b.startDate ? a.startDate : b.startDate,
    endDate: a.endDate < b.endDate ? a.endDate : b.endDate,
  };
}

/**
 * Stack items into lanes so that no two items in a lane overlap. Returns the
 * lane of each item (0-based) and how many lanes are needed.
 */
export function assignLanes<T extends DatedItem>(items: T[]): { lane: Map<string, number>; laneCount: number } {
  const sorted = [...items].sort((a, b) => a.startDate.localeCompare(b.startDate) || a.endDate.localeCompare(b.endDate));
  const laneEnds: string[] = [];
  const lane = new Map<string, number>();
  for (const item of sorted) {
    let index = laneEnds.findIndex((end) => end < item.startDate);
    if (index < 0) {
      index = laneEnds.length;
      laneEnds.push(item.endDate);
    } else {
      laneEnds[index] = item.endDate;
    }
    lane.set(item.id, index);
  }
  return { lane, laneCount: Math.max(1, laneEnds.length) };
}

/** Every pair of items whose ranges overlap. */
export function overlappingPairs<T extends DatedItem>(items: T[]): [T, T][] {
  const sorted = [...items].sort((a, b) => a.startDate.localeCompare(b.startDate));
  const pairs: [T, T][] = [];
  for (let i = 0; i < sorted.length; i += 1) {
    for (let j = i + 1; j < sorted.length && sorted[j].startDate <= sorted[i].endDate; j += 1) {
      pairs.push([sorted[i], sorted[j]]);
    }
  }
  return pairs;
}
