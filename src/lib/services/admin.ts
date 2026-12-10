// Lab admin rules: adjudicating conflict requests, bench operational status
// and program priority. Callers must check admin access first.
import { getStore } from "../data/store";
import { overlaps } from "../intervals";
import { MINUTE } from "../time";
import { isOperationalStatus, type Booking, type Program, type Resource } from "../types";
import { findConflicts, toDetail, type BookingDetail, type ConflictInfo } from "./bookings";
import { loadCatalog } from "./catalog";

export const DECISION_NOTE_MAX = 500;

export type QueueItem = {
  detail: BookingDetail;
  conflicts: ConflictInfo[];
  /** Other pending requests for an overlapping time on the same bench or equipment. */
  competingRequests: number;
  /** The start time has passed, so it can only be declined. */
  expired: boolean;
  /** Benches in the same lab free for the whole period (equipment permitting). */
  reassignOptions: Resource[];
  /** How the request's program ranks against the bookings it conflicts with. */
  priority: "request" | "existing" | "equal" | null;
};

export async function loadConflictQueue(): Promise<QueueItem[]> {
  const store = getStore();
  const catalog = await loadCatalog();
  const pending = await store.listPendingBookings();
  const now = Date.now();
  const items: QueueItem[] = [];

  for (const booking of pending) {
    const detail = await toDetail(booking);
    if (!detail) continue;
    const conflicts = await findConflicts(booking);
    const window = { start: Date.parse(booking.startsAt), end: Date.parse(booking.endsAt) };
    const labAllocations = await store.listAllocations({
      from: booking.startsAt,
      to: booking.endsAt,
      labId: booking.labId,
      includePending: true,
    });
    const busy = (resourceId: string) =>
      labAllocations.some(
        (a) =>
          a.state === "active" &&
          a.resourceId === resourceId &&
          a.bookingId !== booking.id &&
          overlaps({ start: Date.parse(a.startsAt), end: Date.parse(a.endsAt) }, window),
      );
    const competing = new Set(
      labAllocations
        .filter((a) => a.state === "pending" && a.bookingId !== booking.id && booking.resourceIds.includes(a.resourceId))
        .map((a) => a.bookingId),
    );
    const equipmentFree = detail.equipment.every((e) => !busy(e.id));
    const reassignOptions = equipmentFree
      ? catalog.benches.filter(
          (b) => b.labId === booking.labId && b.id !== detail.bench?.id && b.status === "active" && !busy(b.id),
        )
      : [];

    const requestPriority = detail.program?.priority ?? Number.MAX_SAFE_INTEGER;
    const best = Math.min(...conflicts.map((c) => c.programPriority));
    const priority =
      conflicts.length === 0 ? null : requestPriority < best ? "request" : requestPriority > best ? "existing" : "equal";

    items.push({
      detail,
      conflicts,
      competingRequests: competing.size,
      expired: window.start < now - (detail.lab.slotMinutes * MINUTE),
      reassignOptions,
      priority,
    });
  }
  // Soonest first: those need a decision before the others.
  return items.sort((a, b) => a.detail.booking.startsAt.localeCompare(b.detail.booking.startsAt));
}

export type DecisionInput = {
  decision: string;
  note: string;
  actor: string;
  benchId?: string;
};

export type DecisionOutcome =
  | { ok: true; booking: Booking; displaced: BookingDetail[]; kind: "approved" | "reassigned" | "declined" }
  | { ok: false; code: "not_found" | "not_pending" | "invalid" | "expired" | "conflict"; message: string };

export async function decideRequest(id: string, input: DecisionInput): Promise<DecisionOutcome> {
  const store = getStore();
  const catalog = await loadCatalog();
  const note = typeof input.note === "string" ? input.note.trim() : "";
  if (note.length < 3) return { ok: false, code: "invalid", message: "Add a short reason for the decision." };
  if (note.length > DECISION_NOTE_MAX) {
    return { ok: false, code: "invalid", message: `Keep the reason under ${DECISION_NOTE_MAX} characters.` };
  }
  const request = await store.getBooking(id);
  if (!request) return { ok: false, code: "not_found", message: "That request does not exist." };
  if (request.state !== "pending") {
    return { ok: false, code: "not_pending", message: "That request has already been decided or withdrawn." };
  }
  const decision = { actor: input.actor, note };

  if (input.decision === "decline") {
    const declined = await store.declineRequest(id, decision);
    if (!declined) return { ok: false, code: "not_pending", message: "That request has already been decided or withdrawn." };
    return { ok: true, booking: declined, displaced: [], kind: "declined" };
  }
  if (input.decision !== "approve" && input.decision !== "reassign") {
    return { ok: false, code: "invalid", message: "Choose approve, reassign or decline." };
  }

  const lab = catalog.labById.get(request.labId);
  if (Date.parse(request.startsAt) < Date.now() - (lab?.slotMinutes ?? 30) * MINUTE) {
    return { ok: false, code: "expired", message: "This request's start time has passed. Decline it instead." };
  }

  let result;
  if (input.decision === "reassign") {
    const bench = catalog.resourceById.get(input.benchId ?? "");
    if (!bench || bench.kind !== "bench" || bench.labId !== request.labId || bench.status !== "active") {
      return { ok: false, code: "invalid", message: "Choose an active bench in the same lab." };
    }
    if (bench.id === request.resourceIds[0]) {
      return { ok: false, code: "invalid", message: "That is the bench already requested. Use Approve instead." };
    }
    result = await store.approveRequest(id, { ...decision, mode: "reassign", benchId: bench.id });
  } else {
    result = await store.approveRequest(id, { ...decision, mode: "displace" });
  }

  if (!result.ok) {
    return result.reason === "conflict"
      ? {
          ok: false,
          code: "conflict",
          message:
            input.decision === "reassign"
              ? "That bench, or the requested equipment, was booked in the meantime. Choose another option."
              : "Something was booked on the same bench in the meantime. Review the request again.",
        }
      : { ok: false, code: "not_pending", message: "That request has already been decided or withdrawn." };
  }
  const displaced = (
    await Promise.all(result.displacedIds.map(async (d) => toDetail((await store.getBooking(d))!)))
  ).filter((d): d is BookingDetail => !!d);
  return { ok: true, booking: result.booking, displaced, kind: input.decision === "reassign" ? "reassigned" : "approved" };
}

export async function loadRecentDecisions(limit = 15): Promise<BookingDetail[]> {
  const bookings = await getStore().listRecentDecisions(limit);
  const details = await Promise.all(bookings.map(toDetail));
  return details.filter((d): d is BookingDetail => !!d);
}

export async function pendingCount(): Promise<number> {
  try {
    return await getStore().countPendingBookings();
  } catch {
    return 0;
  }
}

export type StatusOutcome = { ok: true; resource: Resource } | { ok: false; message: string };

export async function updateOperationalStatus(
  resourceId: string,
  status: unknown,
  noteInput: unknown,
  actor: string,
): Promise<StatusOutcome> {
  if (!isOperationalStatus(status)) return { ok: false, message: "Choose FMC, PMC or NMC." };
  const note = typeof noteInput === "string" ? noteInput.trim() : "";
  if (note.length > 200) return { ok: false, message: "Keep the note under 200 characters." };
  if (status !== "fmc" && !note) {
    return { ok: false, message: "Say what is wrong when a bench is not fully mission capable." };
  }
  const resource = await getStore().setOperationalStatus(resourceId, status, note || null, actor);
  return resource ? { ok: true, resource } : { ok: false, message: "That bench does not exist." };
}

export type ProgramOutcome = { ok: true; program?: Program } | { ok: false; message: string };

export async function addProgram(codeInput: unknown, nameInput: unknown, actor: string): Promise<ProgramOutcome> {
  const code = typeof codeInput === "string" ? codeInput.trim().toUpperCase() : "";
  const name = typeof nameInput === "string" ? nameInput.trim() : "";
  if (!/^[A-Z0-9][A-Z0-9-]{0,29}$/.test(code)) {
    return { ok: false, message: "Use a short code of letters, digits and hyphens, such as SW6 or AARGM-ER." };
  }
  if (!name || name.length > 80) return { ok: false, message: "Enter a name of up to 80 characters." };
  const program = await getStore().createProgram({ code, name }, actor);
  if (program === "duplicate") return { ok: false, message: `A program with code ${code} already exists.` };
  return { ok: true, program };
}

export async function renameProgram(id: string, nameInput: unknown, actor: string): Promise<ProgramOutcome> {
  const name = typeof nameInput === "string" ? nameInput.trim() : "";
  if (!name || name.length > 80) return { ok: false, message: "Enter a name of up to 80 characters." };
  const program = await getStore().updateProgram(id, { name }, actor);
  return program ? { ok: true, program } : { ok: false, message: "That program does not exist." };
}

export async function setProgramActive(id: string, active: boolean, actor: string): Promise<ProgramOutcome> {
  const program = await getStore().updateProgram(id, { active }, actor);
  return program ? { ok: true, program } : { ok: false, message: "That program does not exist." };
}

/** Move a program one place up (higher priority) or down. */
export async function moveProgram(id: string, direction: "up" | "down", actor: string): Promise<ProgramOutcome> {
  const store = getStore();
  const programs = await store.listPrograms();
  const index = programs.findIndex((p) => p.id === id);
  if (index < 0) return { ok: false, message: "That program does not exist." };
  const target = direction === "up" ? index - 1 : index + 1;
  if (target < 0 || target >= programs.length) return { ok: true };
  const order = programs.map((p) => p.id);
  [order[index], order[target]] = [order[target], order[index]];
  await store.setProgramOrder(order, actor);
  return { ok: true };
}
