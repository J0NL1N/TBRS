// Time helpers. Everything is stored and compared in UTC; these functions
// convert to and from a lab's IANA timezone for input and display.
// This module has no imports so it can run in the browser, on the server,
// and directly under `node --test`.

export const MINUTE = 60_000;
export const HOUR = 3_600_000;
export const DAY = 86_400_000;

export type Instant = number | string | Date;

export type ZonedParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WEEKDAYS_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTHS_LONG = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export function toMs(value: Instant): number {
  if (typeof value === "number") return value;
  if (typeof value === "string") return Date.parse(value);
  return value.getTime();
}

export function toIso(value: Instant): string {
  return new Date(toMs(value)).toISOString();
}

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(kind: "parts" | "zone", tz: string): Intl.DateTimeFormat {
  const key = `${kind}|${tz}`;
  let f = formatters.get(key);
  if (!f) {
    f =
      kind === "parts"
        ? new Intl.DateTimeFormat("en-US", {
            timeZone: tz,
            hourCycle: "h23",
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
          })
        : new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", timeZoneName: "short" });
    formatters.set(key, f);
  }
  return f;
}

/** Wall-clock date and time of an instant in the given timezone. */
export function zonedParts(at: Instant, tz: string): ZonedParts {
  const out: Record<string, number> = {};
  for (const part of formatter("parts", tz).formatToParts(toMs(at))) {
    if (part.type !== "literal") out[part.type] = Number(part.value);
  }
  return {
    year: out.year,
    month: out.month,
    day: out.day,
    hour: out.hour,
    minute: out.minute,
    second: out.second,
  };
}

/** Offset of the timezone from UTC at an instant, in ms (local minus UTC). */
export function offsetMs(at: Instant, tz: string): number {
  const ms = Math.floor(toMs(at) / 1000) * 1000;
  const p = zonedParts(ms, tz);
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - ms;
}

export function isDateString(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3];
}

export function isTimeString(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const m = /^(\d{2}):(\d{2})$/.exec(value);
  return !!m && +m[1] < 24 && +m[2] < 60;
}

/** Every UTC instant that shows the given wall-clock time in the timezone (0, 1 or 2). */
function resolveLocal(date: string, time: string, tz: string): number[] {
  const [y, mo, d] = date.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  const offsets = new Set([offsetMs(wall - DAY, tz), offsetMs(wall + DAY, tz)]);
  const matches = new Set<number>();
  for (const offset of offsets) {
    const utc = wall - offset;
    if (offsetMs(utc, tz) === offset) matches.add(utc);
  }
  return [...matches].sort((a, b) => a - b);
}

export type LocalToUtc =
  | { ok: true; ms: number }
  | { ok: false; reason: "invalid" | "nonexistent" | "ambiguous" };

/**
 * Convert a lab-local date ("YYYY-MM-DD") and time ("HH:mm") to a UTC instant.
 * Times skipped or repeated by a daylight saving change are rejected.
 */
export function localToUtc(date: string, time: string, tz: string): LocalToUtc {
  if (!isDateString(date) || !isTimeString(time)) return { ok: false, reason: "invalid" };
  const matches = resolveLocal(date, time, tz);
  if (matches.length === 0) return { ok: false, reason: "nonexistent" };
  if (matches.length > 1) return { ok: false, reason: "ambiguous" };
  return { ok: true, ms: matches[0] };
}

/** UTC instant at which the given local calendar day begins. */
export function startOfDayUtc(date: string, tz: string): number {
  for (const time of ["00:00", "01:00", "02:00"]) {
    const matches = resolveLocal(date, time, tz);
    if (matches.length) return matches[0];
  }
  const [y, mo, d] = date.split("-").map(Number);
  return Date.UTC(y, mo - 1, d);
}

export function addDays(date: string, days: number): string {
  const [y, mo, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, mo - 1, d + days)).toISOString().slice(0, 10);
}

const pad = (n: number) => String(n).padStart(2, "0");

/** Local calendar date of an instant, "YYYY-MM-DD". */
export function localDate(at: Instant, tz: string): string {
  const p = zonedParts(at, tz);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** Local wall-clock time of an instant, "HH:mm". */
export function localTime(at: Instant, tz: string): string {
  const p = zonedParts(at, tz);
  return `${pad(p.hour)}:${pad(p.minute)}`;
}

/** "13:30" to "1:30 PM". */
export function formatClock(time: string): string {
  const [h, m] = time.split(":").map(Number);
  const suffix = h < 12 ? "AM" : "PM";
  return `${h % 12 === 0 ? 12 : h % 12}:${pad(m)} ${suffix}`;
}

export function formatTime(at: Instant, tz: string): string {
  return formatClock(localTime(at, tz));
}

/** "2026-11-17" to "Tue, Nov 17". */
export function formatDateString(date: string, long = false): string {
  const [y, mo, d] = date.split("-").map(Number);
  const weekday = new Date(Date.UTC(y, mo - 1, d)).getUTCDay();
  return long
    ? `${WEEKDAYS_LONG[weekday]}, ${MONTHS_LONG[mo - 1]} ${d}, ${y}`
    : `${WEEKDAYS[weekday]}, ${MONTHS[mo - 1]} ${d}`;
}

export function formatDate(at: Instant, tz: string): string {
  return formatDateString(localDate(at, tz));
}

export function formatDateTime(at: Instant, tz: string): string {
  return `${formatDate(at, tz)}, ${formatTime(at, tz)}`;
}

/** Short timezone name at an instant, such as "PST" or "EDT". */
export function tzAbbrev(at: Instant, tz: string): string {
  const part = formatter("zone", tz)
    .formatToParts(toMs(at))
    .find((p) => p.type === "timeZoneName");
  return part?.value ?? tz;
}

/** "Tue, Nov 17, 9:00 AM – 12:00 PM PST", spelling out the end date when it differs. */
export function formatRange(start: Instant, end: Instant, tz: string): string {
  const sameDay = localDate(start, tz) === localDate(end, tz);
  const endText = sameDay ? formatTime(end, tz) : formatDateTime(end, tz);
  return `${formatDateTime(start, tz)} – ${endText} ${tzAbbrev(start, tz)}`;
}

export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  if (minutes % 1440 === 0) return minutes === 1440 ? "24 h" : `${minutes / 1440} days`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** All slot start times in a day, "00:00", "00:30", ... */
export function slotTimes(slotMinutes: number): string[] {
  const out: string[] = [];
  for (let t = 0; t < 1440; t += slotMinutes) out.push(`${pad(Math.floor(t / 60))}:${pad(t % 60)}`);
  return out;
}

/** Duration choices offered in forms, limited to the lab's rules. */
export function durationChoices(slotMinutes: number, minMinutes: number, maxMinutes: number): number[] {
  const candidates = [15, 30, 45, 60, 90, 120, 180, 240, 360, 480, 600, 720, 1440, 2880, 4320, 7200, 10080];
  return candidates.filter((m) => m % slotMinutes === 0 && m >= minMinutes && m <= maxMinutes);
}
