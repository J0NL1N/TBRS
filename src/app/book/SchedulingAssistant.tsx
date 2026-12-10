"use client";

// Scheduling assistant: one row per bench (the chosen one first), hours
// across, with the proposed time drawn as a band through every row. Busy
// time on the chosen bench or equipment that overlaps the band turns red.
// Select a row's timeline to move the proposal to that bench and time.
import type { MouseEvent } from "react";
import { StatusDot } from "@/components/Status";
import { formatPlanRange } from "@/lib/plan-layout";
import { entrySpan, type LabSchedule, type ScheduleCheck, type ScheduleEntry, type ScheduleResource } from "@/lib/schedule";
import { formatDateString, formatDateTime, formatRange, formatTime, HOUR, localDate, localTime, zonedParts } from "@/lib/time";

export type Pick = { benchId?: string; date?: string; startTime?: string };

export function SchedulingAssistant({
  schedule,
  loading,
  error,
  benchId,
  equipmentIds,
  proposal,
  check,
  adjudication,
  onPick,
  onShiftDay,
  onRetry,
}: {
  schedule: LabSchedule | null;
  loading: boolean;
  error: boolean;
  benchId: string;
  equipmentIds: string[];
  proposal: { start: number; end: number } | null;
  check: ScheduleCheck | null;
  adjudication: boolean;
  onPick: (pick: Pick) => void;
  onShiftDay: (days: number) => void;
  onRetry: () => void;
}) {
  if (!schedule) {
    return (
      <div className="rounded-md border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
        {error ? (
          <>
            Could not load the schedule.{" "}
            <button type="button" className="link" onClick={onRetry}>
              Try again
            </button>
          </>
        ) : (
          "Loading the schedule…"
        )}
      </div>
    );
  }

  const tz = schedule.lab.timezone;
  const from = Date.parse(schedule.from);
  const dayEnd = Date.parse(schedule.dayEnd);
  const now = Date.parse(schedule.now);
  const span = dayEnd - from;
  const slotMs = schedule.lab.slotMinutes * 60_000;
  const pct = (ms: number) => ((Math.min(Math.max(ms, from), dayEnd) - from) / span) * 100;

  const hours: { start: number; label: string }[] = [];
  for (let t = from; t < dayEnd; t += HOUR) {
    const h = zonedParts(t, tz).hour;
    hours.push({ start: t, label: `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? "a" : "p"}` });
  }

  const bench = schedule.resources.find((r) => r.id === benchId);
  const chosenEquipment = schedule.resources.filter((r) => equipmentIds.includes(r.id));
  const otherBenches = schedule.resources.filter((r) => r.kind === "bench" && r.id !== benchId);
  const rows: { resource: ScheduleResource; role: "bench" | "equipment" | "other" }[] = [
    ...(bench ? [{ resource: bench, role: "bench" as const }] : []),
    ...chosenEquipment.map((resource) => ({ resource, role: "equipment" as const })),
    ...otherBenches.map((resource) => ({ resource, role: "other" as const })),
  ];
  const conflictIds = new Set(check?.conflicts.map((c) => c.bookingId) ?? []);
  const hasConflict = (check?.conflicts.length ?? 0) > 0;
  const planHere = schedule.plan.filter((p) => p.resourceId === benchId);
  const spillsOver = !!proposal && proposal.end > dayEnd;

  function pickFromTrack(event: MouseEvent<HTMLDivElement>, resource: ScheduleResource) {
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = Math.min(Math.max((event.clientX - rect.left) / rect.width, 0), 0.9999);
    const slotStart = from + Math.floor((ratio * span) / slotMs) * slotMs;
    if (slotStart + slotMs <= now) return;
    onPick({
      benchId: resource.kind === "bench" && resource.status === "active" ? resource.id : undefined,
      date: localDate(slotStart, tz),
      startTime: localTime(slotStart, tz),
    });
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button type="button" className="btn btn-secondary px-2" onClick={() => onShiftDay(-1)} aria-label="Previous day">
            ←
          </button>
          <p className="min-w-44 text-center text-sm font-medium">
            {formatDateString(schedule.date, true)}
            {loading && <span className="ml-2 text-xs font-normal text-slate-500">updating…</span>}
          </p>
          <button type="button" className="btn btn-secondary px-2" onClick={() => onShiftDay(1)} aria-label="Next day">
            →
          </button>
        </div>
        <ul className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-600">
          <Key className="bg-indigo-400" label="Booked" />
          <Key className="bg-emerald-500" label="Yours" />
          <Key className="bg-rose-500" label="Conflict" />
          {adjudication && <Key className="h-1 bg-amber-500" label="Requested, awaiting decision" />}
          <Key className="border-2 border-indigo-600 bg-indigo-500/10" label="Your proposed time" />
          <Key className="bg-slate-200" label="Past" />
        </ul>
      </div>

      <div className="overflow-x-auto rounded-md border border-slate-200">
        <div className="min-w-[760px]" aria-hidden>
          <div className="flex border-b border-slate-200 bg-slate-50 text-[10px] text-slate-500">
            <div className="w-44 shrink-0 border-r border-slate-200 px-2 py-1">{schedule.lab.zone}</div>
            <div className="flex flex-1">
              {hours.map((h) => (
                <div key={h.start} className="flex-1 border-l border-slate-200 px-0.5 py-1 first:border-l-0">
                  {h.label}
                </div>
              ))}
            </div>
          </div>

          {rows.map(({ resource, role }) => {
            const entries = schedule.entries.filter((e) => e.resourceId === resource.id);
            const chosen = role !== "other";
            return (
              <div
                key={resource.id}
                className={`flex border-b border-slate-100 last:border-b-0 ${role === "bench" ? "bg-indigo-50/60" : ""}`}
              >
                <div className="flex w-44 shrink-0 items-center gap-1.5 border-r border-slate-200 px-2 py-1">
                  <StatusDot status={resource.operationalStatus} />
                  <span className={`truncate text-xs ${chosen ? "font-semibold text-slate-900" : "text-slate-700"}`}>
                    {resource.name}
                  </span>
                  {role === "equipment" && <span className="text-[10px] text-slate-500">equip.</span>}
                </div>
                <div
                  className={`relative h-8 flex-1 ${resource.status === "active" ? "cursor-pointer" : "cursor-not-allowed"}`}
                  onClick={(e) => pickFromTrack(e, resource)}
                >
                  <div className="flex h-full">
                    {hours.map((h) => (
                      <div key={h.start} className="flex-1 border-l border-slate-100 first:border-l-0" />
                    ))}
                  </div>
                  {now > from && (
                    <div className="absolute inset-y-0 left-0 bg-slate-200/70" style={{ width: `${pct(now)}%` }} />
                  )}
                  {entries.map((e) => (
                    <Block key={`${e.bookingId}-${e.state}`} entry={e} pct={pct} tz={tz} conflict={chosen && conflictIds.has(e.bookingId)} from={from} dayEnd={dayEnd} />
                  ))}
                  {proposal && proposal.start < dayEnd && proposal.end > from && (
                    <div
                      className={`pointer-events-none absolute inset-y-0 z-20 border-x-2 ${
                        chosen && hasConflict
                          ? "border-rose-600 bg-rose-500/15"
                          : chosen
                            ? "border-indigo-600 bg-indigo-500/10"
                            : "border-indigo-300 bg-indigo-500/5"
                      }`}
                      style={{ left: `${pct(proposal.start)}%`, width: `${pct(proposal.end) - pct(proposal.start)}%` }}
                    />
                  )}
                  {now > from && now < dayEnd && (
                    <div className="pointer-events-none absolute inset-y-0 z-20 w-px bg-rose-500" style={{ left: `${pct(now)}%` }} />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <p className="text-xs text-slate-500">
        Select a spot on a bench&apos;s timeline to move your booking there. Hover over a block to see who booked it and why.
        {spillsOver && " Your booking runs past midnight; the next day is checked too."}
      </p>

      <Verdict
        schedule={schedule}
        bench={bench}
        equipment={chosenEquipment}
        proposal={proposal}
        check={check}
        adjudication={adjudication}
        onPick={onPick}
      />

      {planHere.length > 0 && (
        <p className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
          <span className="font-semibold">Strategic plan:</span>{" "}
          {planHere
            .map(
              (p) =>
                `${bench?.name ?? "This bench"} is ${p.status === "tentative" ? "tentatively " : ""}planned for ${p.programName}, “${p.effort}”, ${formatPlanRange(p.startDate, p.endDate)}`,
            )
            .join("; ")}
          .
        </p>
      )}
    </div>
  );
}

function Key({ className, label }: { className: string; label: string }) {
  return (
    <li className="flex items-center gap-1">
      <span className={`inline-block h-2.5 w-3.5 rounded-sm ${className}`} /> {label}
    </li>
  );
}

function Block({
  entry,
  pct,
  tz,
  conflict,
  from,
  dayEnd,
}: {
  entry: ScheduleEntry;
  pct: (ms: number) => number;
  tz: string;
  conflict: boolean;
  from: number;
  dayEnd: number;
}) {
  const { start, end } = entrySpan(entry);
  if (end <= from || start >= dayEnd) return null;
  const left = pct(start);
  const width = pct(end) - left;
  const range = formatRange(entry.startsAt, entry.endsAt, tz);
  if (entry.state === "pending") {
    return (
      <div
        className="absolute bottom-0.5 z-10 h-1.5 rounded-full bg-amber-500"
        style={{ left: `${left}%`, width: `${width}%` }}
        title={`Requested by ${entry.requesterName} · ${entry.programName}\n${range}\nAwaiting an admin decision`}
      />
    );
  }
  const color = conflict ? "bg-rose-500" : entry.mine ? "bg-emerald-500" : "bg-indigo-400";
  return (
    <div
      className={`absolute top-1 bottom-2.5 z-10 overflow-hidden rounded-sm px-1 text-[10px] leading-[18px] whitespace-nowrap text-white ${color}`}
      style={{ left: `${left}%`, width: `${width}%` }}
      title={`${entry.requesterName} · ${entry.programName}\n${range}\n${entry.purpose}`}
    >
      {entry.requesterName}
    </div>
  );
}

function Verdict({
  schedule,
  bench,
  equipment,
  proposal,
  check,
  adjudication,
  onPick,
}: {
  schedule: LabSchedule;
  bench: ScheduleResource | undefined;
  equipment: ScheduleResource[];
  proposal: { start: number; end: number } | null;
  check: ScheduleCheck | null;
  adjudication: boolean;
  onPick: (pick: Pick) => void;
}) {
  const tz = schedule.lab.timezone;
  if (!proposal || !check || !bench) {
    return <p className="text-sm text-slate-600">Choose a bench, date and start time to check them.</p>;
  }
  const what = [bench.name, ...equipment.map((e) => e.name)].join(" and ");
  const when = formatRange(proposal.start, proposal.end, tz);
  const competing =
    check.competing.length > 0 ? (
      <p className="mt-1 text-amber-900">
        {check.competing.length === 1
          ? "Another request for this time is already waiting for an admin decision."
          : `${check.competing.length} other requests for this time are waiting for an admin decision.`}
      </p>
    ) : null;

  if (check.conflicts.length === 0) {
    return (
      <div role="status" className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
        <p>
          <span aria-hidden>✓ </span>
          <span className="font-medium">{what}</span> {equipment.length ? "are" : "is"} free for {when}.
        </p>
        {competing}
      </div>
    );
  }

  return (
    <div role="status" className="space-y-2 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-900">
      <div>
        <p className="font-medium">
          <span aria-hidden>✕ </span>
          {when} conflicts with {check.conflicts.length === 1 ? "a booking" : `${check.conflicts.length} bookings`}:
        </p>
        <ul className="mt-1 list-disc space-y-0.5 pl-5">
          {check.conflicts.map((c) => (
            <li key={`${c.bookingId}-${c.resourceId}`}>
              {schedule.resources.find((r) => r.id === c.resourceId)?.name}: {c.requesterName}
              {c.mine ? " (you)" : ""}, {c.programName}, {formatRange(c.startsAt, c.endsAt, tz)}
            </li>
          ))}
        </ul>
        {competing}
        <p className="mt-1">
          {adjudication
            ? "You can still submit this request. A lab admin will decide, using program priority, and you will see the decision under My bookings. Or pick a free option:"
            : "Pick a free option instead:"}
        </p>
      </div>
      {(check.freeBenches.length > 0 || check.laterStarts.length > 0) && (
        <div className="flex flex-wrap gap-2">
          {check.freeBenches.slice(0, 4).map((b) => (
            <button key={b.id} type="button" className="btn btn-secondary" onClick={() => onPick({ benchId: b.id })}>
              {b.name}, same time{b.operationalStatus !== "fmc" ? ` (${b.operationalStatus.toUpperCase()})` : ""}
            </button>
          ))}
          {check.laterStarts.map((t) => (
            <button
              key={t}
              type="button"
              className="btn btn-secondary"
              onClick={() => onPick({ date: localDate(t, tz), startTime: localTime(t, tz) })}
            >
              {bench.name} at {localDate(t, tz) === schedule.date ? formatTime(t, tz) : formatDateTime(t, tz)}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
