// Strategic plan rules: which program effort is expected on which bench, by
// date, entered by hand after the monthly program meetings. A plan entry
// reserves nothing; bookings stay the source of truth for daily use.
// Overlapping entries on one bench are allowed and flagged, not refused.
import { getStore } from "../data/store";
import { daysBetween } from "../plan-layout";
import { isDateString } from "../time";
import type { PlanEntry, PlanStatus } from "../types";
import { loadCatalog } from "./catalog";

export const EFFORT_MAX = 120;
export const PLAN_NOTES_MAX = 500;
export const PLAN_MAX_SPAN_DAYS = 3 * 366;

export type PlanField = "resourceId" | "programId" | "effort" | "startDate" | "endDate" | "status" | "notes";

export type PlanFormInput = Partial<Record<PlanField, unknown>>;

export type PlanSaveOutcome =
  | { ok: true; entry: PlanEntry; overlaps: PlanEntry[] }
  | { ok: false; message: string; fieldErrors: Partial<Record<PlanField, string>> };

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

export async function savePlanEntry(id: string | null, raw: PlanFormInput, actor: string): Promise<PlanSaveOutcome> {
  const store = getStore();
  const catalog = await loadCatalog();
  const existing = id ? await store.getPlanEntry(id) : null;
  if (id && !existing) return { ok: false, message: "That plan entry no longer exists.", fieldErrors: {} };

  const fieldErrors: Partial<Record<PlanField, string>> = {};
  const bench = catalog.resourceById.get(text(raw.resourceId));
  if (!bench || bench.kind !== "bench") fieldErrors.resourceId = "Choose a bench.";
  const program = catalog.programById.get(text(raw.programId));
  // An entry may keep a program that has since been deactivated.
  if (!program || (!program.active && program.id !== existing?.programId)) fieldErrors.programId = "Choose a program.";
  const effort = text(raw.effort);
  if (!effort) fieldErrors.effort = "Name the effort, such as “Software version 6.0 integration”.";
  else if (effort.length > EFFORT_MAX) fieldErrors.effort = `Use ${EFFORT_MAX} characters or fewer.`;
  const startDate = text(raw.startDate);
  const endDate = text(raw.endDate);
  if (!isDateString(startDate)) fieldErrors.startDate = "Choose a start date.";
  if (!isDateString(endDate)) fieldErrors.endDate = "Choose an end date.";
  else if (isDateString(startDate) && endDate < startDate) fieldErrors.endDate = "The end date must be on or after the start date.";
  else if (isDateString(startDate) && daysBetween(startDate, endDate) > PLAN_MAX_SPAN_DAYS) {
    fieldErrors.endDate = "A plan entry can span up to three years.";
  }
  const status = text(raw.status) as PlanStatus;
  if (status !== "planned" && status !== "tentative") fieldErrors.status = "Choose planned or tentative.";
  const notes = text(raw.notes);
  if (notes.length > PLAN_NOTES_MAX) fieldErrors.notes = `Use ${PLAN_NOTES_MAX} characters or fewer.`;

  if (Object.keys(fieldErrors).length > 0 || !bench || !program) {
    return { ok: false, message: "Some details are missing or not valid.", fieldErrors };
  }
  const input = {
    labId: bench.labId,
    resourceId: bench.id,
    programId: program.id,
    effort,
    startDate,
    endDate,
    status,
    notes: notes || null,
  };
  const entry = id ? await store.updatePlanEntry(id, input, actor) : await store.createPlanEntry(input, actor);
  if (!entry) return { ok: false, message: "That plan entry no longer exists.", fieldErrors: {} };
  return { ok: true, entry, overlaps: await findPlanOverlaps(entry) };
}

/** Other entries on the same bench whose dates overlap this one. */
export async function findPlanOverlaps(entry: PlanEntry): Promise<PlanEntry[]> {
  const others = await getStore().listPlanEntries({
    from: entry.startDate,
    to: entry.endDate,
    resourceId: entry.resourceId,
  });
  return others.filter((o) => o.id !== entry.id);
}

export async function removePlanEntry(id: string, actor: string): Promise<boolean> {
  return getStore().removePlanEntry(id, actor);
}
