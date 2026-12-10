// Increment 7: the strategic plan, under Calendar. Which program effort is
// expected on which bench, month by month, as agreed in the monthly program
// meetings. High level only: it reserves nothing, and daily use is still
// booked on the Schedule. Lab admins add and edit entries.
import Link from "next/link";
import { CalendarTabs } from "@/components/CalendarTabs";
import { StatusDot } from "@/components/Status";
import { getAdmin } from "@/lib/admin-auth";
import { isEnabled, requireFeature } from "@/lib/config";
import { getStore } from "@/lib/data/store";
import { first, href, type SearchParams } from "@/lib/params";
import {
  addMonths,
  assignLanes,
  daysBetween,
  firstDay,
  formatMonth,
  formatPlanRange,
  isMonthString,
  lastDay,
  monthOf,
  overlappingPairs,
  overlapRange,
} from "@/lib/plan-layout";
import { programColors } from "@/lib/program-colors";
import { loadCatalog } from "@/lib/services/catalog";
import { findPlanOverlaps } from "@/lib/services/plan";
import { localDate } from "@/lib/time";
import type { Lab, PlanEntry, Resource } from "@/lib/types";

export const metadata = { title: "Strategic plan" };

const MONTHS_SHOWN = 6;

export default async function PlanPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  requireFeature("plan");
  const sp = await searchParams;
  const catalog = await loadCatalog();
  const admin = isEnabled("admin") ? await getAdmin() : null;

  const labCode = first(sp.lab);
  const lab = labCode ? catalog.labByCode.get(labCode) : undefined;
  const programCode = first(sp.program);
  const focusProgram = programCode ? catalog.programs.find((p) => p.code === programCode) : undefined;
  const today = localDate(Date.now(), catalog.labs[0].timezone);
  const fromParam = first(sp.from);
  const fromMonth = isMonthString(fromParam) ? fromParam : monthOf(today);
  const windowStart = firstDay(fromMonth);
  const windowEnd = lastDay(addMonths(fromMonth, MONTHS_SHOWN - 1));
  const totalDays = daysBetween(windowStart, windowEnd) + 1;

  const entries = await getStore().listPlanEntries({ from: windowStart, to: windowEnd, labId: lab?.id });
  const colors = programColors(catalog.programs);
  const shownLabs = lab ? [lab] : catalog.labs.filter((l) => entries.some((e) => e.labId === l.id));

  // Overlaps on one bench are allowed, but flagged for the next meeting.
  const conflictIds = new Set<string>();
  const conflicts: { bench: Resource; a: PlanEntry; b: PlanEntry }[] = [];
  const byBench = new Map<string, PlanEntry[]>();
  for (const e of entries) byBench.set(e.resourceId, [...(byBench.get(e.resourceId) ?? []), e]);
  for (const [benchId, list] of byBench) {
    for (const [a, b] of overlappingPairs(list)) {
      conflictIds.add(a.id);
      conflictIds.add(b.id);
      const bench = catalog.resourceById.get(benchId);
      if (bench) conflicts.push({ bench, a, b });
    }
  }

  const tableEntries = entries.filter((e) => !focusProgram || e.programId === focusProgram.id);
  const programsInView = catalog.programs.filter((p) => entries.some((e) => e.programId === p.id));
  const link = (patch: Record<string, string | undefined>) =>
    href("/calendar/plan", { lab: lab?.code, program: focusProgram?.code, from: fromMonth, ...patch });

  const savedId = first(sp.saved);
  const saved = savedId ? await getStore().getPlanEntry(savedId) : null;
  const savedOverlaps = saved ? await findPlanOverlaps(saved) : [];

  const months = Array.from({ length: MONTHS_SHOWN }, (_, i) => addMonths(fromMonth, i));
  const todayPct = today >= windowStart && today <= windowEnd ? ((daysBetween(windowStart, today) + 0.5) / totalDays) * 100 : null;

  return (
    <div className="space-y-5">
      <CalendarTabs current="plan" lab={lab?.code} />

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Strategic plan</h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-600">
            Which program effort is expected on which bench, month by month, as agreed in the monthly program
            meetings. It reserves nothing: day-to-day use is still booked on the Schedule.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href={link({ from: addMonths(fromMonth, -3) })} className="btn btn-secondary" aria-label="Three months earlier">
            ←
          </Link>
          <Link href={link({ from: monthOf(today) })} className="btn btn-secondary">
            This month
          </Link>
          <Link href={link({ from: addMonths(fromMonth, 3) })} className="btn btn-secondary" aria-label="Three months later">
            →
          </Link>
          {admin ? (
            <Link href={href("/calendar/plan/new", { lab: lab?.code })} className="btn btn-primary">
              Add plan entry
            </Link>
          ) : (
            isEnabled("admin") && (
              <Link href={href("/admin/sign-in", { next: "/calendar/plan" })} className="btn btn-secondary">
                Sign in to edit
              </Link>
            )
          )}
        </div>
      </div>

      {saved && (
        <div
          role="status"
          className={`rounded-lg border p-3 text-sm ${
            savedOverlaps.length
              ? "border-amber-300 bg-amber-50 text-amber-950"
              : "border-emerald-200 bg-emerald-50 text-emerald-900"
          }`}
        >
          Saved “{saved.effort}”.
          {savedOverlaps.length > 0 &&
            ` It overlaps ${savedOverlaps.map((o) => `“${o.effort}” (${catalog.programById.get(o.programId)?.name})`).join(", ")} on ${catalog.resourceById.get(saved.resourceId)?.name}. Plans may overlap; settle it at the next program meeting.`}
        </div>
      )}
      {first(sp.removed) && (
        <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
          Plan entry removed.
        </div>
      )}

      <form action="/calendar/plan" className="flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="lab" className="label">
            Lab
          </label>
          <select id="lab" name="lab" defaultValue={lab?.code ?? ""} className="input w-44">
            <option value="">All labs</option>
            {catalog.labs.map((l) => (
              <option key={l.id} value={l.code}>
                {l.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="program" className="label">
            Highlight program
          </label>
          <select id="program" name="program" defaultValue={focusProgram?.code ?? ""} className="input w-44">
            <option value="">All programs</option>
            {catalog.programs.map((p) => (
              <option key={p.id} value={p.code}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="from" className="label">
            From month
          </label>
          <input id="from" name="from" type="month" defaultValue={fromMonth} className="input w-40" />
        </div>
        <button className="btn btn-secondary">Show</button>
        <ul className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
          {programsInView.map((p) => (
            <li key={p.id} className="flex items-center gap-1.5">
              <span className={`h-2.5 w-4 rounded-sm ${colors.get(p.id)?.swatch}`} /> {p.name}
            </li>
          ))}
          <li className="flex items-center gap-1.5">
            <span className="h-2.5 w-4 rounded-sm border border-dashed border-slate-500 bg-slate-50" /> Tentative
          </li>
          <li className="flex items-center gap-1.5">
            <span className="h-2.5 w-4 rounded-sm bg-slate-300 ring-2 ring-rose-500" /> Overlaps another effort
          </li>
        </ul>
      </form>

      {conflicts.length > 0 && (
        <section className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-950">
          <h2 className="font-semibold">Planning conflicts in this view</h2>
          <ul className="mt-1 list-disc space-y-0.5 pl-5">
            {conflicts.map(({ bench, a, b }) => {
              const both = overlapRange(a, b);
              const labName = catalog.labById.get(bench.labId)?.name;
              return (
                <li key={`${a.id}-${b.id}`}>
                  {labName} · {bench.name}: {catalog.programById.get(a.programId)?.name} “{a.effort}” and{" "}
                  {catalog.programById.get(b.programId)?.name} “{b.effort}” overlap{" "}
                  {formatPlanRange(both.startDate, both.endDate)}.
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {shownLabs.length === 0 ? (
        <p className="card p-6 text-sm text-slate-600">
          Nothing planned in these months.
          {admin && (
            <>
              {" "}
              <Link href={href("/calendar/plan/new", { lab: lab?.code })} className="link">
                Add the first entry
              </Link>
              .
            </>
          )}
        </p>
      ) : (
        shownLabs.map((l) => (
          <LabPlan
            key={l.id}
            lab={l}
            benches={catalog.benches.filter((b) => b.labId === l.id && (lab ? true : byBench.has(b.id)))}
            byBench={byBench}
            months={months}
            windowStart={windowStart}
            windowEnd={windowEnd}
            totalDays={totalDays}
            todayPct={todayPct}
            conflictIds={conflictIds}
            focusProgramId={focusProgram?.id}
            colors={colors}
            programName={(id) => catalog.programById.get(id)?.name ?? "Program"}
            programCode={(id) => catalog.programById.get(id)?.code ?? ""}
            canEdit={!!admin}
          />
        ))
      )}

      <section className="space-y-2">
        <h2 className="text-base font-semibold">
          Entries{focusProgram ? ` for ${focusProgram.name}` : ""} ({tableEntries.length})
        </h2>
        {tableEntries.length > 0 && (
          <div className="card overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-slate-500">
                <tr className="border-b border-slate-100">
                  <th className="px-4 py-2 font-medium">Effort</th>
                  <th className="px-4 py-2 font-medium">Program</th>
                  <th className="px-4 py-2 font-medium">Lab and bench</th>
                  <th className="px-4 py-2 font-medium">Dates</th>
                  <th className="px-4 py-2 font-medium">Notes</th>
                  {admin && <th className="px-4 py-2" />}
                </tr>
              </thead>
              <tbody>
                {tableEntries.map((e) => (
                  <tr key={e.id} id={`e-${e.id}`} className="border-b border-slate-100 align-top last:border-0">
                    <td className="px-4 py-2 font-medium">
                      {e.effort}
                      {e.status === "tentative" && <span className="badge ml-2 bg-slate-100 text-slate-700">Tentative</span>}
                      {conflictIds.has(e.id) && <span className="badge ml-2 bg-rose-100 text-rose-800">Overlap</span>}
                    </td>
                    <td className="px-4 py-2">
                      <span className="flex items-center gap-1.5">
                        <span className={`h-2.5 w-2.5 rounded-sm ${colors.get(e.programId)?.swatch}`} />
                        {catalog.programById.get(e.programId)?.name}
                      </span>
                    </td>
                    <td className="px-4 py-2">
                      {catalog.labById.get(e.labId)?.name} · {catalog.resourceById.get(e.resourceId)?.name}
                    </td>
                    <td className="px-4 py-2 whitespace-nowrap">
                      {formatPlanRange(e.startDate, e.endDate)}
                    </td>
                    <td className="px-4 py-2 text-slate-600">
                      {e.notes}
                      <span className="block text-xs text-slate-400">Updated by {e.updatedBy}</span>
                    </td>
                    {admin && (
                      <td className="px-4 py-2 text-right">
                        <Link href={`/calendar/plan/${e.id}/edit`} className="link">
                          Edit
                        </Link>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function LabPlan({
  lab,
  benches,
  byBench,
  months,
  windowStart,
  windowEnd,
  totalDays,
  todayPct,
  conflictIds,
  focusProgramId,
  colors,
  programName,
  programCode,
  canEdit,
}: {
  lab: Lab;
  benches: Resource[];
  byBench: Map<string, PlanEntry[]>;
  months: string[];
  windowStart: string;
  windowEnd: string;
  totalDays: number;
  todayPct: number | null;
  conflictIds: Set<string>;
  focusProgramId?: string;
  colors: ReturnType<typeof programColors>;
  programName: (id: string) => string;
  programCode: (id: string) => string;
  canEdit: boolean;
}) {
  const LANE_REM = 1.75;
  return (
    <section className="card overflow-hidden">
      <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 px-4 py-2.5">
        <h2 className="text-base font-semibold">
          <Link href={`/labs/${encodeURIComponent(lab.code)}`} className="hover:underline">
            {lab.name}
          </Link>
        </h2>
        <p className="text-xs text-slate-500">
          {benches.length} {benches.length === 1 ? "bench" : "benches"}
        </p>
      </header>
      <div className="overflow-x-auto">
        <div className="min-w-[880px]">
          <div className="flex border-b border-slate-200 bg-slate-50 text-[11px] text-slate-500">
            <div className="sticky left-0 z-20 w-44 shrink-0 border-r border-slate-200 bg-slate-50 px-3 py-1">Bench</div>
            <div className="flex flex-1">
              {months.map((m) => (
                <div
                  key={m}
                  className="border-l border-slate-200 px-1.5 py-1 first:border-l-0"
                  style={{ flex: `${daysBetween(firstDay(m), lastDay(m)) + 1} 0 0` }}
                >
                  {formatMonth(m)}
                </div>
              ))}
            </div>
          </div>
          {benches.map((bench) => {
            const list = byBench.get(bench.id) ?? [];
            const { lane, laneCount } = assignLanes(list);
            return (
              <div key={bench.id} className="flex border-b border-slate-100 last:border-b-0">
                <div className="sticky left-0 z-20 flex w-44 shrink-0 items-start gap-1.5 border-r border-slate-200 bg-white px-3 py-1.5">
                  <StatusDot status={bench.operationalStatus} className="mt-1" />
                  <Link href={`/benches/${bench.id}`} className="truncate text-sm font-medium text-slate-900 hover:underline">
                    {bench.name}
                  </Link>
                </div>
                <div className="relative flex-1" style={{ height: `${laneCount * LANE_REM + 0.5}rem` }}>
                  <div className="absolute inset-0 flex">
                    {months.map((m) => (
                      <div
                        key={m}
                        className="border-l border-slate-100 first:border-l-0"
                        style={{ flex: `${daysBetween(firstDay(m), lastDay(m)) + 1} 0 0` }}
                      />
                    ))}
                  </div>
                  {list.map((e) => {
                    const start = e.startDate < windowStart ? windowStart : e.startDate;
                    const end = e.endDate > windowEnd ? windowEnd : e.endDate;
                    const left = (daysBetween(windowStart, start) / totalDays) * 100;
                    const width = ((daysBetween(start, end) + 1) / totalDays) * 100;
                    const color = colors.get(e.programId);
                    const style = e.status === "tentative" ? `border-2 border-dashed ${color?.outline}` : color?.solid;
                    const dim = focusProgramId && e.programId !== focusProgramId ? "opacity-30" : "";
                    const ring = conflictIds.has(e.id) ? "ring-2 ring-rose-500 ring-offset-1" : "";
                    const label = `${e.startDate < windowStart ? "‹ " : ""}${programCode(e.programId)}: ${e.effort}${e.endDate > windowEnd ? " ›" : ""}`;
                    const tooltip = `${e.effort}\n${programName(e.programId)}${e.status === "tentative" ? " (tentative)" : ""}\n${formatPlanRange(e.startDate, e.endDate)}${e.notes ? `\n${e.notes}` : ""}`;
                    return (
                      <Link
                        key={e.id}
                        href={canEdit ? `/calendar/plan/${e.id}/edit` : `#e-${e.id}`}
                        className={`absolute z-10 overflow-hidden rounded px-1.5 text-[11px] leading-5 font-medium whitespace-nowrap ${style} ${dim} ${ring}`}
                        style={{
                          left: `${left}%`,
                          width: `${width}%`,
                          top: `${(lane.get(e.id) ?? 0) * LANE_REM + 0.25}rem`,
                          height: `${LANE_REM - 0.35}rem`,
                        }}
                        title={tooltip}
                      >
                        {label}
                      </Link>
                    );
                  })}
                  {todayPct !== null && (
                    <div className="pointer-events-none absolute inset-y-0 z-10 w-px bg-rose-500" style={{ left: `${todayPct}%` }} />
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
