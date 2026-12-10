// Increment 4: all-bench timeline. Benches are rows, time runs left to right.
// Each lab is drawn in its own timezone, so "9 AM" always means 9 AM there.
// A plain CSS grid on purpose: no calendar library to license or approve.
// From stage 6, requests waiting for adjudication show as a thin amber bar.
import Link from "next/link";
import { cookies } from "next/headers";
import { CalendarTabs } from "@/components/CalendarTabs";
import { StatusDot } from "@/components/Status";
import { COOKIE_EMAIL, isEnabled, requireFeature } from "@/lib/config";
import { getStore } from "@/lib/data/store";
import { first, href, type SearchParams } from "@/lib/params";
import { loadCatalog } from "@/lib/services/catalog";
import {
  addDays,
  formatDateString,
  formatRange,
  HOUR,
  isDateString,
  localDate,
  localTime,
  startOfDayUtc,
  toIso,
  tzAbbrev,
  zonedParts,
} from "@/lib/time";
import type { AllocationView, Lab, Resource } from "@/lib/types";

export const metadata = { title: "Calendar" };

type View = "day" | "week";
type Cell = { start: number; end: number; label: string };

export default async function CalendarPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  requireFeature("calendar");
  const sp = await searchParams;
  const catalog = await loadCatalog();
  const now = Date.now();

  const labCode = first(sp.lab) ?? "all";
  const selected = catalog.labs.filter((l) => labCode === "all" || l.code === labCode);
  const labs = selected.length ? selected : catalog.labs;
  const view: View = first(sp.view) === "week" ? "week" : "day";
  const dateParam = first(sp.date);
  const today = localDate(now, labs[0].timezone);
  const date = isDateString(dateParam) ? dateParam : today;
  const days = view === "week" ? 7 : 1;
  const showPending = isEnabled("admin");

  const windows = new Map(
    labs.map((lab) => [
      lab.id,
      { start: startOfDayUtc(date, lab.timezone), end: startOfDayUtc(addDays(date, days), lab.timezone) },
    ]),
  );
  const allocations = await getStore().listAllocations({
    from: toIso(Math.min(...[...windows.values()].map((w) => w.start))),
    to: toIso(Math.max(...[...windows.values()].map((w) => w.end))),
    labId: labs.length === 1 ? labs[0].id : undefined,
    includePending: showPending,
  });
  const byResource = new Map<string, AllocationView[]>();
  for (const a of allocations) {
    const list = byResource.get(a.resourceId) ?? [];
    list.push(a);
    byResource.set(a.resourceId, list);
  }

  const viewerEmail = (await cookies()).get(COOKIE_EMAIL)?.value;
  const canBook = isEnabled("booking");
  const labParam = selected.length ? labCode : "all";
  const link = (patch: { lab?: string; view?: View; date?: string }) =>
    href("/calendar", { lab: labParam, view, date, ...patch });
  const title =
    view === "day"
      ? formatDateString(date, true)
      : `${formatDateString(date)} – ${formatDateString(addDays(date, 6))}`;

  return (
    <div className="space-y-5">
      <CalendarTabs current="schedule" lab={labParam === "all" ? undefined : labParam} />

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Calendar</h1>
          <p className="mt-1 text-sm text-slate-600">{title}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href={link({ date: addDays(date, -days) })} className="btn btn-secondary" aria-label="Previous">
            ←
          </Link>
          <Link href={link({ date: today })} className="btn btn-secondary">
            Today
          </Link>
          <Link href={link({ date: addDays(date, days) })} className="btn btn-secondary" aria-label="Next">
            →
          </Link>
          <div className="ml-2 inline-flex overflow-hidden rounded-md border border-slate-300 text-sm">
            {(["day", "week"] as const).map((v) => (
              <Link
                key={v}
                href={link({ view: v })}
                className={`px-3 py-1.5 font-medium ${
                  view === v ? "bg-slate-900 text-white" : "bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                {v === "day" ? "Day" : "Week"}
              </Link>
            ))}
          </div>
        </div>
      </div>

      <form action="/calendar" className="flex flex-wrap items-end gap-3">
        <input type="hidden" name="view" value={view} />
        <div>
          <label htmlFor="lab" className="label">
            Lab
          </label>
          <select id="lab" name="lab" defaultValue={labParam} className="input w-44">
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
            {view === "week" ? "Week starting" : "Date"}
          </label>
          <input id="date" name="date" type="date" defaultValue={date} className="input w-40" />
        </div>
        <button className="btn btn-secondary">Show</button>
        <ul className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
          <Legend className="bg-indigo-500" label="Booked" />
          {viewerEmail && <Legend className="bg-emerald-600" label="Your bookings" />}
          <Legend className="bg-indigo-300" label="Ended" />
          {showPending && <Legend className="h-1 bg-amber-500" label="Requested, awaiting decision" />}
          <li className="flex items-center gap-1.5">
            <span className="h-3 w-px bg-rose-500" /> Now
          </li>
        </ul>
      </form>

      {canBook && view === "day" && (
        <p className="text-xs text-slate-500">
          Select an empty hour to book that bench at that time. The dot by each bench is its operational status:{" "}
          <span className="inline-flex items-center gap-1">
            <StatusDot status="fmc" /> full,
          </span>{" "}
          <span className="inline-flex items-center gap-1">
            <StatusDot status="pmc" /> partial,
          </span>{" "}
          <span className="inline-flex items-center gap-1">
            <StatusDot status="nmc" /> not mission capable.
          </span>
        </p>
      )}

      <div className="space-y-5">
        {labs.map((lab) => (
          <LabTimeline
            key={lab.id}
            lab={lab}
            view={view}
            date={date}
            window={windows.get(lab.id)!}
            rows={catalog.resources.filter((r) => r.labId === lab.id && r.status !== "retired")}
            byResource={byResource}
            now={now}
            canBook={canBook}
            viewerEmail={viewerEmail}
          />
        ))}
      </div>
    </div>
  );
}

function Legend({ className, label }: { className: string; label: string }) {
  return (
    <li className="flex items-center gap-1.5">
      <span className={`h-2.5 w-4 rounded-sm ${className}`} /> {label}
    </li>
  );
}

function buildCells(view: View, date: string, lab: Lab, window: { start: number; end: number }): Cell[] {
  if (view === "week") {
    return Array.from({ length: 7 }, (_, i) => {
      const day = addDays(date, i);
      return {
        start: startOfDayUtc(day, lab.timezone),
        end: startOfDayUtc(addDays(day, 1), lab.timezone),
        label: formatDateString(day),
      };
    });
  }
  // One cell per hour. A daylight saving day has 23 or 25 of them.
  const cells: Cell[] = [];
  for (let t = window.start; t < window.end; t += HOUR) {
    const hour = zonedParts(t, lab.timezone).hour;
    cells.push({
      start: t,
      end: Math.min(t + HOUR, window.end),
      label: `${hour % 12 === 0 ? 12 : hour % 12}${hour < 12 ? "a" : "p"}`,
    });
  }
  return cells;
}

function LabTimeline({
  lab,
  view,
  date,
  window,
  rows,
  byResource,
  now,
  canBook,
  viewerEmail,
}: {
  lab: Lab;
  view: View;
  date: string;
  window: { start: number; end: number };
  rows: Resource[];
  byResource: Map<string, AllocationView[]>;
  now: number;
  canBook: boolean;
  viewerEmail: string | undefined;
}) {
  const cells = buildCells(view, date, lab, window);
  const span = window.end - window.start;
  const pct = (ms: number) => ((ms - window.start) / span) * 100;
  const nowInView = now > window.start && now < window.end;

  return (
    <section className="card overflow-hidden">
      <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 px-4 py-2.5">
        <h2 className="text-base font-semibold">
          <Link href={`/labs/${encodeURIComponent(lab.code)}`} className="hover:underline">
            {lab.name}
          </Link>
        </h2>
        <p className="text-xs text-slate-500">
          {rows.length} {rows.length === 1 ? "row" : "rows"} · {tzAbbrev(window.start, lab.timezone)}
        </p>
      </header>
      <div className="overflow-x-auto">
        <div className="min-w-[880px]">
          <div className="flex border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500">
            <div className="sticky left-0 z-20 w-48 shrink-0 border-r border-slate-200 bg-slate-50 px-3 py-1">
              Bench
            </div>
            <div className="flex flex-1">
              {cells.map((cell) => (
                <div
                  key={cell.start}
                  className="overflow-hidden border-l border-slate-200 px-1 py-1 first:border-l-0"
                  style={{ flex: `${cell.end - cell.start} 0 0` }}
                >
                  {cell.label}
                </div>
              ))}
            </div>
          </div>

          {rows.map((resource) => {
            const entries = byResource.get(resource.id) ?? [];
            return (
              <div key={resource.id} className="flex border-b border-slate-100 last:border-b-0">
                <div className="sticky left-0 z-20 w-48 shrink-0 border-r border-slate-200 bg-white px-3 py-1.5">
                  <span className="flex items-center gap-1.5">
                    <StatusDot status={resource.operationalStatus} />
                    {resource.kind === "bench" ? (
                      <Link
                        href={`/benches/${resource.id}`}
                        className="block truncate text-sm font-medium text-slate-900 hover:underline"
                      >
                        {resource.name}
                      </Link>
                    ) : (
                      <span className="block truncate text-sm font-medium text-slate-900">{resource.name}</span>
                    )}
                  </span>
                  <p className="truncate text-[11px] text-slate-500" title={resource.description ?? undefined}>
                    {resource.kind === "equipment" ? "Equipment" : (resource.description ?? "")}
                  </p>
                </div>

                <div className="relative flex flex-1">
                  {cells.map((cell) => {
                    const style = { flex: `${cell.end - cell.start} 0 0` };
                    const base = "border-l border-slate-100 first:border-l-0";
                    if (view === "week") {
                      return (
                        <Link
                          key={cell.start}
                          href={href("/calendar", { lab: lab.code, view: "day", date: localDate(cell.start, lab.timezone) })}
                          className={`${base} hover:bg-slate-50`}
                          style={style}
                          aria-label={`Open ${cell.label}`}
                        />
                      );
                    }
                    const bookable = canBook && resource.kind === "bench" && resource.status === "active" && cell.end > now;
                    if (!bookable) {
                      return <div key={cell.start} className={`${base} ${cell.end <= now ? "bg-slate-50" : ""}`} style={style} />;
                    }
                    return (
                      <Link
                        key={cell.start}
                        href={href("/book", {
                          bench: resource.id,
                          date: localDate(cell.start, lab.timezone),
                          start: localTime(cell.start, lab.timezone),
                        })}
                        className={`${base} hover:bg-indigo-50`}
                        style={style}
                        aria-label={`Book ${resource.name} at ${cell.label}`}
                      />
                    );
                  })}

                  {entries.map((a) => {
                    const s = Math.max(Date.parse(a.startsAt), window.start);
                    const e = Math.min(Date.parse(a.endsAt), window.end);
                    if (e <= s) return null;
                    const style = { left: `${pct(s)}%`, width: `${pct(e) - pct(s)}%` };
                    const range = formatRange(a.startsAt, a.endsAt, lab.timezone);
                    if (a.state === "pending") {
                      const tooltip = `Requested by ${a.requesterName} · ${a.programName}\n${range}\nAwaiting adjudication`;
                      return (
                        <Link
                          key={`${a.bookingId}-pending`}
                          href={`/bookings/${a.bookingId}`}
                          className="absolute bottom-0.5 z-10 h-1.5 rounded-full bg-amber-500 hover:bg-amber-600"
                          style={style}
                          title={tooltip}
                          aria-label={`Request awaiting decision: ${a.requesterName}, ${range}`}
                        />
                      );
                    }
                    const mine = !!viewerEmail && a.requesterEmail === viewerEmail;
                    const ended = Date.parse(a.endsAt) <= now;
                    const color = mine
                      ? "bg-emerald-600 hover:bg-emerald-700"
                      : ended
                        ? "bg-indigo-300"
                        : "bg-indigo-500 hover:bg-indigo-600";
                    const label = `${a.requesterName} · ${a.programName}`;
                    const className = `absolute top-1 bottom-2.5 z-10 overflow-hidden rounded px-1.5 text-[11px] leading-6 whitespace-nowrap text-white ${color}`;
                    const tooltip = `${label}\n${range}\n${a.purpose}`;
                    return canBook ? (
                      <Link key={a.bookingId} href={`/bookings/${a.bookingId}`} className={className} style={style} title={tooltip}>
                        {label}
                      </Link>
                    ) : (
                      <div key={a.bookingId} className={className} style={style} title={tooltip}>
                        {label}
                      </div>
                    );
                  })}

                  {nowInView && (
                    <div className="pointer-events-none absolute inset-y-0 z-10 w-px bg-rose-500" style={{ left: `${pct(now)}%` }} />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
