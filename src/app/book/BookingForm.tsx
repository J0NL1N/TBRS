"use client";

import { useActionState, useEffect, useState } from "react";
import { statusWarning } from "@/components/Status";
import { checkProposal, type LabSchedule } from "@/lib/schedule";
import {
  addDays,
  durationChoices,
  formatClock,
  formatDuration,
  formatRange,
  localToUtc,
  MINUTE,
  slotTimes,
} from "@/lib/time";
import type { OperationalStatus } from "@/lib/types";
import { submitBooking } from "./actions";
import { SchedulingAssistant, type Pick } from "./SchedulingAssistant";

type LabOption = {
  id: string;
  code: string;
  name: string;
  timezone: string;
  zone: string;
  slotMinutes: number;
  minDurationMinutes: number;
  maxDurationMinutes: number;
  maxAdvanceDays: number;
};
type ResourceOption = {
  id: string;
  labId: string;
  name: string;
  description: string | null;
  operationalStatus: OperationalStatus;
  operationalNote: string | null;
};

export function BookingForm({
  labs,
  benches,
  equipment,
  programs,
  initial,
  adjudication,
  purposeMin,
  purposeMax,
}: {
  labs: LabOption[];
  benches: ResourceOption[];
  equipment: ResourceOption[];
  /** Active programs, highest priority first. */
  programs: { id: string; name: string }[];
  initial: { benchId: string; date: string; startTime: string; durationMinutes: number; name: string; email: string };
  /** Conflicting requests can be submitted for an admin decision (stage 6). */
  adjudication: boolean;
  purposeMin: number;
  purposeMax: number;
}) {
  const [state, formAction, submitting] = useActionState(submitBooking, null);

  const [benchId, setBenchId] = useState(initial.benchId);
  const [date, setDate] = useState(initial.date);
  const [startTime, setStartTime] = useState(initial.startTime);
  const [duration, setDuration] = useState(initial.durationMinutes);
  const [equipmentIds, setEquipmentIds] = useState<string[]>([]);
  const [name, setName] = useState(initial.name);
  const [email, setEmail] = useState(initial.email);
  const [programId, setProgramId] = useState("");
  const [purpose, setPurpose] = useState("");
  const [retry, setRetry] = useState(0);

  const bench = benches.find((b) => b.id === benchId) ?? benches[0];
  const lab = labs.find((l) => l.id === bench.labId) ?? labs[0];
  const labBenches = benches.filter((b) => b.labId === lab.id);
  const labEquipment = equipment.filter((e) => e.labId === lab.id);
  const durations = durationChoices(lab.slotMinutes, lab.minDurationMinutes, lab.maxDurationMinutes);
  const times = slotTimes(lab.slotMinutes);

  const start = localToUtc(date, startTime, lab.timezone);
  const proposal = start.ok ? { start: start.ms, end: start.ms + duration * MINUTE } : null;
  const summary = proposal ? formatRange(proposal.start, proposal.end, lab.timezone) : "Pick a date and start time";

  // Refetch after every submission too, since the answer may be "taken".
  const { schedule, loading, error } = useLabSchedule(lab.code, date, `${retry}|${state ? JSON.stringify(state) : ""}`);
  const current = schedule && schedule.lab.code === lab.code && schedule.date === date ? schedule : null;
  // While the next day loads, keep showing the last one for the same lab.
  const shown = current ?? (loading && schedule?.lab.code === lab.code ? schedule : null);
  const check = current && proposal ? checkProposal(current, { benchId: bench.id, equipmentIds, start: proposal.start, end: proposal.end }) : null;
  const conflict = !!check && check.conflicts.length > 0;
  const submitForAdjudication = adjudication && conflict;

  const errors = state?.fieldErrors ?? {};
  const warning = statusWarning(bench.operationalStatus, bench.operationalNote);
  const purposeLength = purpose.trim().length;

  function changeLab(labId: string) {
    const options = benches.filter((b) => b.labId === labId);
    const preferred = options.find((b) => b.operationalStatus === "fmc") ?? options[0];
    if (preferred) setBenchId(preferred.id);
    setEquipmentIds([]);
  }

  function toggleEquipment(id: string) {
    setEquipmentIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  }

  function pick(p: Pick) {
    if (p.benchId) setBenchId(p.benchId);
    if (p.date) setDate(p.date);
    if (p.startTime) setStartTime(p.startTime);
  }

  return (
    <form action={formAction} className="space-y-6">
      <p className="text-xs text-slate-500">
        Fields marked <Required /> are required.
      </p>

      {state && (
        <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
          <p className="font-medium">{state.canSubmitForAdjudication ? "That time is already booked" : "Not booked"}</p>
          <p className="mt-1">{state.message}</p>
          {state.canSubmitForAdjudication && (
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <button type="submit" name="onConflict" value="submit" disabled={submitting} className="btn btn-adjudicate">
                Submit for adjudication anyway
              </button>
              <span className="text-xs text-rose-800">A lab admin decides, using program priority.</span>
            </div>
          )}
          {state.alternatives.length > 0 && (
            <div className="mt-3">
              <p className="text-rose-800">Free instead:</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {state.alternatives.map((alt) => (
                  <button
                    key={`${alt.benchId}-${alt.date}-${alt.startTime}`}
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => pick(alt)}
                  >
                    {alt.label}
                  </button>
                ))}
              </div>
              <p className="mt-2 text-xs text-rose-800">Choosing one fills in the form. Press Book to confirm it.</p>
            </div>
          )}
        </div>
      )}

      <fieldset className="card space-y-4 p-4">
        <legend className="px-1 text-sm font-semibold">Bench and time</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="labId" className="label">
              Lab <Required />
            </label>
            <select id="labId" required className="input" value={lab.id} onChange={(e) => changeLab(e.target.value)}>
              {labs.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="benchId" className="label">
              Bench <Required />
            </label>
            <select
              id="benchId"
              name="benchId"
              required
              className="input"
              value={bench.id}
              onChange={(e) => setBenchId(e.target.value)}
            >
              {labBenches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                  {b.description ? ` (${b.description})` : ""}
                  {b.operationalStatus !== "fmc" ? ` · ${b.operationalStatus.toUpperCase()}` : ""}
                </option>
              ))}
            </select>
            <FieldError message={errors.benchId} />
          </div>
        </div>
        {warning && (
          <p
            className={`rounded-md border px-3 py-2 text-sm ${
              bench.operationalStatus === "nmc"
                ? "border-rose-200 bg-rose-50 text-rose-900"
                : "border-amber-200 bg-amber-50 text-amber-900"
            }`}
          >
            {warning}
          </p>
        )}

        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="date" className="label">
              Date <Required />
            </label>
            <input
              id="date"
              name="date"
              type="date"
              required
              className="input"
              value={date}
              onChange={(e) => e.target.value && setDate(e.target.value)}
            />
          </div>
          <div>
            <label htmlFor="startTime" className="label">
              Start ({lab.zone}) <Required />
            </label>
            <select
              id="startTime"
              name="startTime"
              required
              className="input"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
            >
              {!times.includes(startTime) && <option value={startTime}>{formatClock(startTime)}</option>}
              {times.map((t) => (
                <option key={t} value={t}>
                  {formatClock(t)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="durationMinutes" className="label">
              Duration <Required />
            </label>
            <select
              id="durationMinutes"
              name="durationMinutes"
              required
              className="input"
              value={duration}
              onChange={(e) => setDuration(Number(e.target.value))}
            >
              {!durations.includes(duration) && <option value={duration}>{formatDuration(duration)}</option>}
              {durations.map((m) => (
                <option key={m} value={m}>
                  {formatDuration(m)}
                </option>
              ))}
            </select>
          </div>
        </div>
        <FieldError message={errors.startsAt} />
        <p className="text-sm text-slate-600">
          <span className="font-medium text-slate-900">{summary}</span>
          <span className="block text-xs text-slate-500">
            {lab.name} books in {lab.slotMinutes}-minute slots, up to {formatDuration(lab.maxDurationMinutes)} at a
            time and {lab.maxAdvanceDays} days ahead.
          </span>
        </p>

        {labEquipment.length > 0 && (
          <div>
            <p className="label">Equipment (optional)</p>
            <div className="space-y-1.5">
              {labEquipment.map((e) => (
                <label key={e.id} className="flex items-start gap-2 text-sm">
                  <input
                    type="checkbox"
                    name="equipmentIds"
                    value={e.id}
                    checked={equipmentIds.includes(e.id)}
                    onChange={() => toggleEquipment(e.id)}
                    className="mt-0.5"
                  />
                  <span>
                    {e.name}
                    {e.description && <span className="block text-xs text-slate-500">{e.description}</span>}
                  </span>
                </label>
              ))}
            </div>
            <p className="mt-1.5 text-xs text-slate-500">The bench and equipment are reserved together or not at all.</p>
            <FieldError message={errors.equipmentIds} />
          </div>
        )}
      </fieldset>

      <section className="card space-y-3 p-4" aria-labelledby="assistant-heading">
        <div>
          <h2 id="assistant-heading" className="text-sm font-semibold">
            Scheduling assistant · {lab.name}
          </h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Every bench in the lab for the chosen day, in lab time. Conflicts with your booking show in red.
          </p>
        </div>
        <SchedulingAssistant
          schedule={shown}
          loading={loading}
          error={error}
          benchId={bench.id}
          equipmentIds={equipmentIds}
          proposal={proposal}
          check={check}
          adjudication={adjudication}
          onPick={pick}
          onShiftDay={(days) => setDate((d) => addDays(d, days))}
          onRetry={() => setRetry((n) => n + 1)}
        />
      </section>

      <fieldset className="card space-y-4 p-4">
        <legend className="px-1 text-sm font-semibold">Who and why</legend>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="requesterName" className="label">
              Name <Required />
            </label>
            <input
              id="requesterName"
              name="requesterName"
              required
              maxLength={100}
              autoComplete="name"
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
            <FieldError message={errors.requesterName} />
          </div>
          <div>
            <label htmlFor="requesterEmail" className="label">
              Email <Required />
            </label>
            <input
              id="requesterEmail"
              name="requesterEmail"
              type="email"
              required
              autoComplete="email"
              className="input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <FieldError message={errors.requesterEmail} />
          </div>
        </div>
        <div>
          <label htmlFor="programId" className="label">
            Program <Required />
          </label>
          <select
            id="programId"
            name="programId"
            required
            className="input sm:w-1/2"
            value={programId}
            onChange={(e) => setProgramId(e.target.value)}
            aria-describedby="program-hint"
          >
            <option value="">Choose a program</option>
            {programs.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
          <p id="program-hint" className="mt-1 text-xs text-slate-500">
            Listed in priority order. When two requests conflict, a lab admin uses program priority to decide.
          </p>
          <FieldError message={errors.programId} />
        </div>
        <div>
          <label htmlFor="purpose" className="label">
            Purpose and test details <Required />
          </label>
          <textarea
            id="purpose"
            name="purpose"
            required
            minLength={purposeMin}
            maxLength={purposeMax}
            rows={4}
            placeholder="What will you run, on which software version or configuration, and anything the lab should know (support needed, setup, hazards)."
            className="input"
            value={purpose}
            onChange={(e) => setPurpose(e.target.value)}
            aria-describedby="purpose-count"
          />
          <p
            id="purpose-count"
            className={`mt-1 text-xs ${purposeLength > 0 && purposeLength < purposeMin ? "text-amber-800" : "text-slate-500"}`}
          >
            {purposeLength < purposeMin
              ? `At least ${purposeMin} characters (${purposeLength} so far). Admins read this when deciding conflicts.`
              : `${purposeLength} of ${purposeMax} characters.`}
          </p>
          <FieldError message={errors.purpose} />
        </div>
      </fieldset>

      <div className="card flex flex-wrap items-center gap-3 p-4">
        {submitForAdjudication ? (
          <button type="submit" name="onConflict" value="submit" disabled={submitting} className="btn btn-adjudicate px-5 py-2">
            {submitting ? "Submitting…" : "Submit for adjudication"}
          </button>
        ) : (
          <button type="submit" disabled={submitting} className="btn btn-primary px-5 py-2">
            {submitting ? "Booking…" : "Book"}
          </button>
        )}
        <p className="text-sm text-slate-600">
          {bench.name}, {lab.name}
          {submitForAdjudication && (
            <span className="block text-xs text-amber-900">
              This time is taken, so this becomes a request. It holds nothing until a lab admin approves it.
            </span>
          )}
          {conflict && !adjudication && (
            <span className="block text-xs text-rose-800">This time is taken. Choose a free option above.</span>
          )}
        </p>
      </div>
    </form>
  );
}

function Required() {
  return (
    <span className="text-rose-600" aria-hidden>
      *
    </span>
  );
}

function FieldError({ message }: { message?: string }) {
  if (!message) return null;
  return <p className="mt-1 text-xs text-rose-700">{message}</p>;
}

/** Loads a lab's schedule for a day; keeps showing the last one while the next loads. */
function useLabSchedule(code: string, date: string, refresh: string) {
  const key = `${code}|${date}|${refresh}`;
  const [result, setResult] = useState<{ key: string; data: LabSchedule | null; error: boolean }>({
    key: "",
    data: null,
    error: false,
  });

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/v1/labs/${encodeURIComponent(code)}/schedule?date=${encodeURIComponent(date)}`, {
      signal: controller.signal,
      cache: "no-store",
    })
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(`HTTP ${response.status}`))))
      .then((data: LabSchedule) => setResult({ key, data, error: false }))
      .catch(() => {
        if (!controller.signal.aborted) setResult((prev) => ({ key, data: prev.data, error: true }));
      });
    return () => controller.abort();
  }, [code, date, key]);

  return { schedule: result.data, loading: result.key !== key, error: result.key === key && result.error };
}
