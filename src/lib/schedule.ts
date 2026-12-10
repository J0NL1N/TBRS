// The shape of GET /api/v1/labs/{code}/schedule, and the checks the
// scheduling assistant runs on it in the browser while someone fills in the
// booking form. The server repeats every check when the form is submitted,
// so these only guide; they never decide.
import { isFree, nextFreeStarts, overlaps, type Interval } from "./intervals";
import { MINUTE } from "./time";
import type { OperationalStatus, PlanStatus } from "./types";

export type ScheduleResource = {
  id: string;
  kind: "bench" | "equipment";
  name: string;
  description: string | null;
  status: "active" | "inactive" | "retired";
  operationalStatus: OperationalStatus;
  operationalNote: string | null;
};

export type ScheduleEntry = {
  bookingId: string;
  resourceId: string;
  /** active: a confirmed booking. pending: a request waiting for an admin decision. */
  state: "active" | "pending";
  startsAt: string;
  endsAt: string;
  requesterName: string;
  programName: string;
  purpose: string;
  /** Made with the viewer's remembered email. */
  mine: boolean;
};

export type SchedulePlanEntry = {
  id: string;
  resourceId: string;
  effort: string;
  programName: string;
  startDate: string;
  endDate: string;
  status: PlanStatus;
};

export type LabSchedule = {
  lab: { code: string; name: string; timezone: string; slotMinutes: number; zone: string };
  /** The lab-local day shown, "YYYY-MM-DD". */
  date: string;
  /** Start of that day, lab time. */
  from: string;
  /** End of that day. */
  dayEnd: string;
  /** End of the data: 48 hours of it, so bookings that run past midnight are checked too. */
  to: string;
  now: string;
  resources: ScheduleResource[];
  entries: ScheduleEntry[];
  plan: SchedulePlanEntry[];
};

export type ScheduleCheck = {
  /** Confirmed bookings on the chosen bench or equipment that overlap the proposal. */
  conflicts: ScheduleEntry[];
  /** Other requests, waiting for a decision, that want the same thing at the same time. */
  competing: ScheduleEntry[];
  /** Other active benches in the lab free for the whole proposal, if the equipment is free. */
  freeBenches: ScheduleResource[];
  /** Later start times, within the loaded data, when the bench and equipment are free. */
  laterStarts: number[];
};

export const entrySpan = (e: { startsAt: string; endsAt: string }): Interval => ({
  start: Date.parse(e.startsAt),
  end: Date.parse(e.endsAt),
});

export function checkProposal(
  schedule: LabSchedule,
  proposal: { benchId: string; equipmentIds: string[]; start: number; end: number },
): ScheduleCheck {
  const window = { start: proposal.start, end: proposal.end };
  const wanted = new Set([proposal.benchId, ...proposal.equipmentIds]);
  const active = schedule.entries.filter((e) => e.state === "active");
  const busyOf = (id: string) => active.filter((e) => e.resourceId === id).map(entrySpan);

  const conflicts = active.filter((e) => wanted.has(e.resourceId) && overlaps(entrySpan(e), window));
  const competing = schedule.entries.filter(
    (e) => e.state === "pending" && wanted.has(e.resourceId) && overlaps(entrySpan(e), window),
  );
  const equipmentBusy = proposal.equipmentIds.flatMap(busyOf);
  const freeBenches = isFree(equipmentBusy, window)
    ? schedule.resources.filter(
        (r) => r.kind === "bench" && r.id !== proposal.benchId && r.status === "active" && isFree(busyOf(r.id), window),
      )
    : [];

  let laterStarts: number[] = [];
  if (conflicts.length > 0) {
    const step = schedule.lab.slotMinutes * MINUTE;
    const now = Date.parse(schedule.now);
    // Start the search no earlier than the next slot from now.
    const earliest = now > window.start ? window.start + Math.ceil((now - window.start) / step) * step : window.start;
    laterStarts = nextFreeStarts([...busyOf(proposal.benchId), ...equipmentBusy], {
      from: earliest,
      duration: window.end - window.start,
      step,
      until: Date.parse(schedule.to),
      limit: 3,
    });
  }
  return { conflicts, competing, freeBenches, laterStarts };
}
