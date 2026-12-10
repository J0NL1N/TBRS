// Increment 2: which benches are free for a given window.
import Link from "next/link";
import { DayStrip } from "@/components/DayStrip";
import { StatusDot, StatusLegend } from "@/components/Status";
import { isEnabled, requireFeature } from "@/lib/config";
import { getStore } from "@/lib/data/store";
import { first, href, type SearchParams } from "@/lib/params";
import { loadCatalog } from "@/lib/services/catalog";
import {
  addDays,
  durationChoices,
  formatClock,
  formatDateString,
  formatDuration,
  formatTime,
  isDateString,
  isTimeString,
  localDate,
  localToUtc,
  MINUTE,
  slotTimes,
  startOfDayUtc,
  toIso,
  tzAbbrev,
  zonedParts,
} from "@/lib/time";
import type { AllocationView, Lab } from "@/lib/types";

export const metadata = { title: "Availability" };

export default async function AvailabilityPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  requireFeature("availability");
  const sp = await searchParams;
  const catalog = await loadCatalog();
  const now = Date.now();

  const labCode = first(sp.lab) ?? "all";
  const labs = catalog.labs.filter((l) => labCode === "all" || l.code === labCode);
  const shownLabs = labs.length ? labs : catalog.labs;
  const reference = shownLabs[0];

  const slot = Math.min(...shownLabs.map((l) => l.slotMinutes));
  const maxDuration = Math.max(...shownLabs.map((l) => l.settings.maxDurationMinutes));
  const durations = durationChoices(slot, slot, maxDuration);

  const dateParam = first(sp.date);
  const date = isDateString(dateParam) ? dateParam : localDate(now, reference.timezone);
  const startParam = first(sp.start);
  const start = isTimeString(startParam) ? startParam : defaultStart(now, reference);
  const durationParam = Number(first(sp.duration));
  const duration = durations.includes(durationParam) ? durationParam : 60;

  // The same wall-clock window is checked in each lab's own timezone.
  const windows = new Map(
    shownLabs.map((lab) => {
      const s = localToUtc(date, start, lab.timezone);
      return [lab.id, s.ok ? { start: s.ms, end: s.ms + duration * MINUTE } : null] as const;
    }),
  );
  const days = new Map(
    shownLabs.map((lab) => [
      lab.id,
      { start: startOfDayUtc(date, lab.timezone), end: startOfDayUtc(addDays(date, 1), lab.timezone) },
    ]),
  );
  const from = Math.min(...[...days.values()].map((d) => d.start));
  const to = Math.max(...[...days.values()].map((d) => d.end)) + duration * MINUTE;
  const allocations = await getStore().listAllocations({
    from: toIso(from),
    to: toIso(to),
    labId: shownLabs.length === 1 ? shownLabs[0].id : undefined,
  });
  const byResource = new Map<string, AllocationView[]>();
  for (const a of allocations) {
    const list = byResource.get(a.resourceId) ?? [];
    list.push(a);
    byResource.set(a.resourceId, list);
  }

  const canBook = isEnabled("booking");
  let freeCount = 0;
  const sections = shownLabs.map((lab) => {
    const window = windows.get(lab.id)!;
    const rows = catalog.benches
      .filter((b) => b.labId === lab.id)
      .map((bench) => {
        const all = byResource.get(bench.id) ?? [];
        const clash = window
          ? all.find((a) => Date.parse(a.startsAt) < window.end && window.start < Date.parse(a.endsAt))
          : undefined;
        const free = !!window && !clash && bench.status === "active";
        if (free) freeCount += 1;
        return { bench, all, clash, free };
      });
    // A window that has already started cannot be booked any more.
    const passed = !!window && window.start < now - lab.slotMinutes * MINUTE;
    return { lab, window, rows, passed };
  });
  const total = sections.reduce((n, s) => n + s.rows.length, 0);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Availability</h1>
        <p className="mt-1 text-sm text-slate-600">
          Pick a window to see which benches are free. Times are in each lab&apos;s local time.
        </p>
      </div>

      <form action="/availability" className="card flex flex-wrap items-end gap-3 p-4">
        <div>
          <label htmlFor="lab" className="label">
            Lab
          </label>
          <select id="lab" name="lab" defaultValue={labs.length ? labCode : "all"} className="input w-44">
            <option value="all">All labs</option>
            {catalog.labs.map((l) => (
              <option key={l.id} value={l.code}>
                {l.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="date" className="label">
            Date
          </label>
          <input id="date" name="date" type="date" defaultValue={date} className="input w-40" />
        </div>
        <div>
          <label htmlFor="start" className="label">
            Start
          </label>
          <select id="start" name="start" defaultValue={start} className="input w-32">
            {slotTimes(slot).map((t) => (
              <option key={t} value={t}>
                {formatClock(t)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="duration" className="label">
            Duration
          </label>
          <select id="duration" name="duration" defaultValue={duration} className="input w-32">
            {durations.map((m) => (
              <option key={m} value={m}>
                {formatDuration(m)}
              </option>
            ))}
          </select>
        </div>
        <button className="btn btn-primary">Check</button>
      </form>

      <StatusLegend />

      <p className="text-sm text-slate-700">
        <span className="font-semibold">{freeCount}</span> of {total} {total === 1 ? "bench" : "benches"}
        free on {formatDateString(date)} from {formatClock(start)} for {formatDuration(duration)}.
      </p>

      {sections.map(({ lab, window, rows, passed }) => {
        const day = days.get(lab.id)!;
        return (
          <section key={lab.id} className="card overflow-hidden">
            <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 px-4 py-3">
              <h2 className="text-base font-semibold">{lab.name}</h2>
              <p className="text-xs text-slate-500">
                {window
                  ? `${formatTime(window.start, lab.timezone)} – ${formatTime(window.end, lab.timezone)} ${tzAbbrev(window.start, lab.timezone)}${passed ? " · already started, so it can no longer be booked" : ""}`
                  : "That time does not exist or repeats on this date in this lab (daylight saving change)."}
              </p>
            </header>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="text-xs text-slate-500">
                  <tr className="border-b border-slate-100">
                    <th className="w-40 px-4 py-2 font-medium">Bench</th>
                    <th className="w-64 px-4 py-2 font-medium">Configuration</th>
                    <th className="w-56 px-4 py-2 font-medium">This window</th>
                    <th className="px-4 py-2 font-medium">Whole day (12 AM to 12 AM)</th>
                    {canBook && <th className="w-20 px-4 py-2" />}
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ bench, all, clash, free }) => (
                    <tr key={bench.id} className="border-b border-slate-100 last:border-0">
                      <td className="px-4 py-2 font-medium">
                        <span className="flex items-center gap-2">
                          <StatusDot status={bench.operationalStatus} />
                          <Link href={`/benches/${bench.id}`} className="link text-slate-900">
                            {bench.name}
                          </Link>
                        </span>
                      </td>
                      <td className="px-4 py-2 text-slate-600">{bench.description ?? "–"}</td>
                      <td className="px-4 py-2">
                        {free ? (
                          <>
                            <span className="badge bg-emerald-100 text-emerald-800">Free</span>
                            {bench.operationalStatus !== "fmc" && (
                              <span className="mt-0.5 block text-xs text-slate-500">
                                {bench.operationalStatus === "nmc" ? "Not Mission Capable" : "Partial Mission Capable"}
                              </span>
                            )}
                          </>
                        ) : clash ? (
                          <>
                            <span className="badge bg-amber-100 text-amber-800">
                              Booked until {formatTime(clash.endsAt, lab.timezone)}
                            </span>
                            <span className="mt-0.5 block text-xs text-slate-500">{clash.requesterName}</span>
                          </>
                        ) : (
                          <span className="badge bg-slate-100 text-slate-600">Not bookable</span>
                        )}
                      </td>
                      <td className="px-4 py-2">
                        <DayStrip
                          start={day.start}
                          end={day.end}
                          timezone={lab.timezone}
                          highlight={window ?? undefined}
                          blocks={all.map((a) => ({ startsAt: a.startsAt, endsAt: a.endsAt, label: a.requesterName }))}
                        />
                      </td>
                      {canBook && (
                        <td className="px-4 py-2 text-right">
                          {free && !passed && (
                            <Link href={href("/book", { bench: bench.id, date, start, duration })} className="link">
                              Book
                            </Link>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
    </div>
  );
}

/** The next full hour in the lab, capped at 11 PM. */
function defaultStart(now: number, lab: Lab): string {
  const hour = Math.min(zonedParts(now, lab.timezone).hour + 1, 23);
  return `${String(hour).padStart(2, "0")}:00`;
}
