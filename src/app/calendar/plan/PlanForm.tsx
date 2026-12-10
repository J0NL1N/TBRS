"use client";

import { useActionState, useState } from "react";
import type { PlanEntry } from "@/lib/types";
import { savePlan } from "./actions";

type Option = { id: string; name: string };

export function PlanForm({
  labs,
  benches,
  programs,
  entry,
  initialLabId,
  limits,
}: {
  labs: Option[];
  benches: (Option & { labId: string; description: string | null })[];
  programs: Option[];
  entry: PlanEntry | null;
  initialLabId: string;
  limits: { effort: number; notes: number };
}) {
  const [state, formAction, saving] = useActionState(savePlan, null);
  const [labId, setLabId] = useState(entry?.labId ?? initialLabId);
  const [benchId, setBenchId] = useState(entry?.resourceId ?? benches.find((b) => b.labId === labId)?.id ?? "");
  const [startDate, setStartDate] = useState(entry?.startDate ?? "");
  const labBenches = benches.filter((b) => b.labId === labId);
  const errors = state?.fieldErrors ?? {};

  return (
    <form action={formAction} className="space-y-5">
      {entry && <input type="hidden" name="entryId" value={entry.id} />}
      <p className="text-xs text-slate-500">
        Fields marked <Required /> are required.
      </p>
      {state && (
        <p role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900">
          {state.message}
        </p>
      )}

      <fieldset className="card space-y-4 p-4">
        <legend className="px-1 text-sm font-semibold">What and where</legend>
        <div>
          <label htmlFor="effort" className="label">
            Effort <Required />
          </label>
          <input
            id="effort"
            name="effort"
            required
            maxLength={limits.effort}
            defaultValue={entry?.effort ?? ""}
            placeholder="Such as: Software version 6.0 integration"
            className="input"
          />
          <FieldError message={errors.effort} />
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="programId" className="label">
              Program <Required />
            </label>
            <select id="programId" name="programId" required defaultValue={entry?.programId ?? ""} className="input">
              <option value="">Choose a program</option>
              {programs.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <FieldError message={errors.programId} />
          </div>
          <div>
            <label htmlFor="labId" className="label">
              Lab <Required />
            </label>
            <select
              id="labId"
              required
              value={labId}
              onChange={(e) => {
                setLabId(e.target.value);
                setBenchId(benches.find((b) => b.labId === e.target.value)?.id ?? "");
              }}
              className="input"
            >
              {labs.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="resourceId" className="label">
              Bench <Required />
            </label>
            <select
              id="resourceId"
              name="resourceId"
              required
              value={benchId}
              onChange={(e) => setBenchId(e.target.value)}
              className="input"
            >
              {labBenches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                  {b.description ? ` (${b.description})` : ""}
                </option>
              ))}
            </select>
            <FieldError message={errors.resourceId} />
          </div>
        </div>
      </fieldset>

      <fieldset className="card space-y-4 p-4">
        <legend className="px-1 text-sm font-semibold">When</legend>
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="startDate" className="label">
              From <Required />
            </label>
            <input
              id="startDate"
              name="startDate"
              type="date"
              required
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="input"
            />
            <FieldError message={errors.startDate} />
          </div>
          <div>
            <label htmlFor="endDate" className="label">
              To (inclusive) <Required />
            </label>
            <input
              id="endDate"
              name="endDate"
              type="date"
              required
              min={startDate || undefined}
              defaultValue={entry?.endDate ?? ""}
              className="input"
            />
            <FieldError message={errors.endDate} />
          </div>
          <fieldset>
            <legend className="label">
              Status <Required />
            </legend>
            <div className="flex gap-4 pt-1.5 text-sm">
              {(["planned", "tentative"] as const).map((s) => (
                <label key={s} className="flex items-center gap-1.5">
                  <input type="radio" name="status" value={s} defaultChecked={(entry?.status ?? "planned") === s} required />
                  {s === "planned" ? "Planned" : "Tentative"}
                </label>
              ))}
            </div>
            <FieldError message={errors.status} />
          </fieldset>
        </div>
        <div>
          <label htmlFor="notes" className="label">
            Notes (optional)
          </label>
          <textarea
            id="notes"
            name="notes"
            rows={3}
            maxLength={limits.notes}
            defaultValue={entry?.notes ?? ""}
            placeholder="Decisions from the program meeting, dependencies, who to contact."
            className="input"
          />
          <FieldError message={errors.notes} />
        </div>
      </fieldset>

      <button className="btn btn-primary px-5 py-2" disabled={saving}>
        {saving ? "Saving…" : entry ? "Save changes" : "Add to the plan"}
      </button>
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
