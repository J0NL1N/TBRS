// A thin one-row timeline: busy blocks over a window, with an optional
// outlined range (the window being searched) and a "now" marker.
import { formatRange } from "@/lib/time";

export type StripBlock = { startsAt: string; endsAt: string; label: string };

export function DayStrip({
  start,
  end,
  blocks,
  timezone,
  highlight,
  now,
}: {
  start: number;
  end: number;
  blocks: StripBlock[];
  timezone: string;
  highlight?: { start: number; end: number };
  now?: number;
}) {
  const span = end - start;
  const pct = (ms: number) => `${(Math.min(Math.max(ms, start), end) - start) / span * 100}%`;
  const width = (s: number, e: number) =>
    `${((Math.min(e, end) - Math.max(s, start)) / span) * 100}%`;

  return (
    <div className="relative h-5 w-full min-w-40 overflow-hidden rounded bg-slate-100 ring-1 ring-inset ring-slate-200">
      {blocks.map((b, i) => {
        const s = Date.parse(b.startsAt);
        const e = Date.parse(b.endsAt);
        if (e <= start || s >= end) return null;
        return (
          <div
            key={i}
            className="absolute inset-y-0 bg-indigo-400"
            style={{ left: pct(s), width: width(s, e) }}
            title={`${b.label} · ${formatRange(b.startsAt, b.endsAt, timezone)}`}
          />
        );
      })}
      {highlight && highlight.end > start && highlight.start < end && (
        <div
          className="absolute inset-y-0 border-x-2 border-slate-900 bg-slate-900/10"
          style={{ left: pct(highlight.start), width: width(highlight.start, highlight.end) }}
        />
      )}
      {now !== undefined && now > start && now < end && (
        <div className="absolute inset-y-0 w-px bg-rose-500" style={{ left: pct(now) }} />
      )}
    </div>
  );
}
