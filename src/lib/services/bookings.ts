// Booking business rules. Pages (server actions) and API routes both call
// these functions, so the UI and the API cannot diverge. This is the only
// code that asks the data store to write bookings.
import { isEnabled } from "../config";
import { getStore } from "../data/store";
import { isFree, nextFreeStarts, type Interval } from "../intervals";
import { DAY, formatDuration, formatRange, MINUTE, toIso, zonedParts } from "../time";
import type { AllocationView, Booking, DenialReason, Lab, Program, RequestLogEntry, Resource } from "../types";
import { loadCatalog } from "./catalog";

/** A purpose must say enough for an admin to weigh it in a conflict. */
export const PURPOSE_MIN_LENGTH = 20;
export const PURPOSE_MAX_LENGTH = 1000;

export type BookingRequestInput = {
  benchId: string;
  equipmentIds?: string[];
  startsAt: string;
  endsAt: string;
  requesterName: string;
  requesterEmail: string;
  programId: string;
  purpose: string;
  /**
   * What to do if the time conflicts with an existing booking. "deny" (the
   * default) refuses with alternatives; "submit" stores a pending request
   * for a lab admin to adjudicate (only when the admin increment is on).
   */
  onConflict?: "deny" | "submit";
};

export type BookingField =
  | "benchId"
  | "equipmentIds"
  | "startsAt"
  | "requesterName"
  | "requesterEmail"
  | "programId"
  | "purpose";

export type Alternative = {
  kind: "later" | "otherBench";
  benchId: string;
  benchName: string;
  startsAt: string;
  endsAt: string;
};

export type BookingOutcome =
  | { ok: true; booking: Booking }
  | {
      ok: false;
      reason: DenialReason;
      /** Plain-language explanation, safe to show to the requester. */
      message: string;
      fieldErrors: Partial<Record<BookingField, string>>;
      alternatives: Alternative[];
      /** True when the same request can be resent with onConflict "submit". */
      canSubmitForAdjudication: boolean;
    };

/** A confirmed booking that stands in a request's way. */
export type ConflictInfo = {
  bookingId: string;
  requesterName: string;
  programName: string;
  programPriority: number;
  startsAt: string;
  endsAt: string;
  purpose: string;
  resourceNames: string[];
};

export type BookingDetail = {
  booking: Booking;
  lab: Lab;
  bench: Resource | null;
  equipment: Resource[];
  program: Program | null;
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const ALTERNATIVE_SEARCH_DAYS = 7;

export function normalizeEmail(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

export function isValidEmail(email: string): boolean {
  return email.length <= 254 && EMAIL_RE.test(email);
}

const toInterval = (a: AllocationView): Interval => ({
  start: Date.parse(a.startsAt),
  end: Date.parse(a.endsAt),
});

export async function requestBooking(input: BookingRequestInput): Promise<BookingOutcome> {
  const store = getStore();
  const catalog = await loadCatalog();
  const now = Date.now();
  const adjudication = isEnabled("admin");

  const name = typeof input.requesterName === "string" ? input.requesterName.trim() : "";
  const email = normalizeEmail(input.requesterEmail);
  const purpose = typeof input.purpose === "string" ? input.purpose.trim() : "";
  const program = catalog.programById.get(input.programId);
  const bench = catalog.resourceById.get(input.benchId);
  const lab = bench ? catalog.labById.get(bench.labId) : undefined;
  const start = Date.parse(input.startsAt);
  const end = Date.parse(input.endsAt);
  const timesValid = Number.isFinite(start) && Number.isFinite(end) && end > start;

  const log: RequestLogEntry = {
    labId: lab?.id ?? null,
    requesterName: name || null,
    requesterEmail: email || null,
    programId: program?.id ?? null,
    resourceId: bench?.id ?? null,
    startsAt: timesValid ? toIso(start) : null,
    endsAt: timesValid ? toIso(end) : null,
    requirements: {
      benchId: input.benchId,
      equipmentIds: input.equipmentIds ?? [],
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      onConflict: input.onConflict ?? "deny",
    },
    outcome: "denied",
    denialReason: null,
    denialDetail: null,
    bookingId: null,
  };

  const deny = async (
    reason: DenialReason,
    message: string,
    extra: {
      fieldErrors?: Partial<Record<BookingField, string>>;
      alternatives?: Alternative[];
      canSubmitForAdjudication?: boolean;
    } = {},
  ): Promise<BookingOutcome> => {
    await record(log, { outcome: "denied", denialReason: reason, denialDetail: message });
    return {
      ok: false,
      reason,
      message,
      fieldErrors: extra.fieldErrors ?? {},
      alternatives: extra.alternatives ?? [],
      canSubmitForAdjudication: extra.canSubmitForAdjudication ?? false,
    };
  };

  // 1. Is the request well formed? Every field except equipment is required.
  const fieldErrors: Partial<Record<BookingField, string>> = {};
  if (!name) fieldErrors.requesterName = "Enter your name.";
  else if (name.length > 100) fieldErrors.requesterName = "Use 100 characters or fewer.";
  if (!isValidEmail(email)) fieldErrors.requesterEmail = "Enter a valid email address.";
  if (!program || !program.active) fieldErrors.programId = "Choose a program.";
  if (purpose.length < PURPOSE_MIN_LENGTH) {
    fieldErrors.purpose = `Describe the work in at least ${PURPOSE_MIN_LENGTH} characters: what you will run, and on which software version or configuration.`;
  } else if (purpose.length > PURPOSE_MAX_LENGTH) {
    fieldErrors.purpose = `Use ${PURPOSE_MAX_LENGTH} characters or fewer.`;
  }
  if (!bench || bench.kind !== "bench") fieldErrors.benchId = "Choose a bench.";
  else if (bench.status !== "active") fieldErrors.benchId = `${bench.name} is not bookable right now.`;
  if (!timesValid) fieldErrors.startsAt = "The end time must be after the start time.";

  const equipment: Resource[] = [];
  for (const id of new Set(input.equipmentIds ?? [])) {
    const item = catalog.resourceById.get(id);
    if (!item || item.kind !== "equipment" || item.status !== "active" || item.labId !== lab?.id) {
      fieldErrors.equipmentIds = "Equipment must be active and in the same lab as the bench.";
      break;
    }
    equipment.push(item);
  }

  if (Object.keys(fieldErrors).length > 0 || !bench || !lab || !program) {
    return deny("invalid_request", "Some details are missing or not valid.", { fieldErrors });
  }

  const slotMs = lab.slotMinutes * MINUTE;
  const startParts = zonedParts(start, lab.timezone);
  const endParts = zonedParts(end, lab.timezone);
  const onGrid =
    start % MINUTE === 0 &&
    end % MINUTE === 0 &&
    startParts.minute % lab.slotMinutes === 0 &&
    endParts.minute % lab.slotMinutes === 0 &&
    (end - start) % slotMs === 0;
  if (!onGrid) {
    const message = `Bookings in ${lab.name} start and end on ${lab.slotMinutes}-minute marks.`;
    return deny("invalid_request", message, { fieldErrors: { startsAt: message } });
  }
  if (start < now - slotMs) {
    const message = "That start time has already passed.";
    return deny("invalid_request", message, { fieldErrors: { startsAt: message } });
  }

  // 2. Does it respect the lab's booking limits?
  const { settings } = lab;
  const minutes = (end - start) / MINUTE;
  if (minutes < settings.minDurationMinutes) {
    return deny("policy_limit", `Bookings in ${lab.name} must be at least ${formatDuration(settings.minDurationMinutes)} long.`);
  }
  if (minutes > settings.maxDurationMinutes) {
    return deny("policy_limit", `Bookings in ${lab.name} can be at most ${formatDuration(settings.maxDurationMinutes)} long.`);
  }
  if (start > now + settings.maxAdvanceDays * DAY) {
    return deny("policy_limit", `Bookings in ${lab.name} can be made up to ${settings.maxAdvanceDays} days ahead.`);
  }
  const limitMessage = `This email already has ${settings.maxActiveBookingsPerEmail} upcoming bookings or requests, which is the limit. Cancel one to book another.`;

  // 3. Is everything free? This check only improves the message; the data
  //    store is what guarantees no overlap.
  const resources = [bench, ...equipment];
  const resourceIds = resources.map((r) => r.id);
  const wantsAdjudication = adjudication && input.onConflict === "submit";
  const describeConflict = async (): Promise<BookingOutcome> => {
    const clashes = await store.listAllocations({ from: toIso(start), to: toIso(end), resourceIds });
    const first = clashes[0];
    const blocked = first ? catalog.resourceById.get(first.resourceId) : bench;
    const when = first ? ` (${formatRange(first.startsAt, first.endsAt, lab.timezone)}, ${first.requesterName})` : "";
    const message = `${blocked?.name ?? bench.name} is already booked for part of that time${when}.`;
    const alternatives = await findAlternatives(lab, bench, equipment, start, end, now);
    return deny("no_capacity", message, { alternatives, canSubmitForAdjudication: adjudication });
  };

  const existing = await store.listAllocations({ from: toIso(start), to: toIso(end), resourceIds });
  if (existing.length > 0 && !wantsAdjudication) return describeConflict();

  // 4. Commit. A conflicting request the requester chose to submit is stored
  //    as pending. If someone else won the slot in the meantime, the store
  //    says so, and the same choice applies.
  const newBooking = {
    labId: lab.id,
    requesterName: name,
    requesterEmail: email,
    programId: program.id,
    startsAt: toIso(start),
    endsAt: toIso(end),
    purpose,
    resourceIds,
  };
  const limits = { maxActivePerEmail: settings.maxActiveBookingsPerEmail };
  let result = await store.createBooking({ ...newBooking, pending: existing.length > 0 }, limits);
  if (!result.ok && result.reason === "conflict") {
    if (!wantsAdjudication) return describeConflict();
    result = await store.createBooking({ ...newBooking, pending: true }, limits);
  }
  if (!result.ok) {
    return result.reason === "limit" ? deny("policy_limit", limitMessage) : describeConflict();
  }

  const pending = result.booking.state === "pending";
  await record(log, {
    outcome: pending ? "pending" : "confirmed",
    denialDetail: pending ? "Conflicts with an existing booking; submitted for adjudication." : null,
    bookingId: result.booking.id,
  });
  return { ok: true, booking: result.booking };
}

async function record(base: RequestLogEntry, patch: Partial<RequestLogEntry>): Promise<void> {
  try {
    await getStore().recordRequest({ ...base, ...patch });
  } catch (err) {
    // The request log must not turn a valid answer into a server error.
    console.error("Failed to write the request log", err);
  }
}

/** Nearest later times on the same bench, and other benches free at the same time. */
async function findAlternatives(
  lab: Lab,
  bench: Resource,
  equipment: Resource[],
  start: number,
  end: number,
  now: number,
): Promise<Alternative[]> {
  const store = getStore();
  const catalog = await loadCatalog();
  const duration = end - start;
  const latestStart = Math.min(start + ALTERNATIVE_SEARCH_DAYS * DAY, now + lab.settings.maxAdvanceDays * DAY);
  const allocations = await store.listAllocations({
    from: toIso(start),
    to: toIso(latestStart + duration),
    labId: lab.id,
  });
  const busyFor = (resourceId: string) => allocations.filter((a) => a.resourceId === resourceId).map(toInterval);
  const equipmentBusy = equipment.flatMap((e) => busyFor(e.id));
  const out: Alternative[] = [];

  const laterStarts = nextFreeStarts([...busyFor(bench.id), ...equipmentBusy], {
    from: start,
    duration,
    step: lab.slotMinutes * MINUTE,
    until: latestStart + duration,
    limit: 2,
  });
  for (const s of laterStarts) {
    out.push({ kind: "later", benchId: bench.id, benchName: bench.name, startsAt: toIso(s), endsAt: toIso(s + duration) });
  }

  if (isFree(equipmentBusy, { start, end })) {
    const others = catalog.benches.filter(
      (b) =>
        b.labId === lab.id &&
        b.id !== bench.id &&
        b.status === "active" &&
        b.operationalStatus !== "nmc" &&
        isFree(busyFor(b.id), { start, end }),
    );
    for (const other of others.slice(0, 3)) {
      out.push({ kind: "otherBench", benchId: other.id, benchName: other.name, startsAt: toIso(start), endsAt: toIso(end) });
    }
  }
  return out;
}

/** Confirmed bookings that overlap a booking or request on any of its resources. */
export async function findConflicts(booking: Booking): Promise<ConflictInfo[]> {
  const catalog = await loadCatalog();
  const allocations = await getStore().listAllocations({
    from: booking.startsAt,
    to: booking.endsAt,
    resourceIds: booking.resourceIds,
  });
  const byBooking = new Map<string, ConflictInfo>();
  for (const a of allocations) {
    if (a.bookingId === booking.id) continue;
    const resourceName = catalog.resourceById.get(a.resourceId)?.name ?? "Unknown";
    const existing = byBooking.get(a.bookingId);
    if (existing) {
      if (!existing.resourceNames.includes(resourceName)) existing.resourceNames.push(resourceName);
      continue;
    }
    byBooking.set(a.bookingId, {
      bookingId: a.bookingId,
      requesterName: a.requesterName,
      programName: a.programName,
      programPriority: a.programPriority,
      startsAt: a.startsAt,
      endsAt: a.endsAt,
      purpose: a.purpose,
      resourceNames: [resourceName],
    });
  }
  return [...byBooking.values()].sort((a, b) => a.startsAt.localeCompare(b.startsAt));
}

export type CancelOutcome =
  | { ok: true; booking: Booking; withdrawn: boolean }
  | { ok: false; code: "not_found" | "not_owner" | "not_active" | "already_ended"; message: string };

const INACTIVE_MESSAGES: Record<string, string> = {
  cancelled: "That booking is already cancelled.",
  declined: "That request was declined, so there is nothing to cancel.",
  displaced: "That booking was replaced by an admin decision, so there is nothing to cancel.",
};

/** Cancel a confirmed booking, or withdraw a pending request. Only the requester's email may. */
export async function cancelBooking(id: string, emailInput: string): Promise<CancelOutcome> {
  const store = getStore();
  const email = normalizeEmail(emailInput);
  const booking = await store.getBooking(id);
  if (!booking) return { ok: false, code: "not_found", message: "That booking does not exist." };
  if (booking.requesterEmail !== email) {
    return { ok: false, code: "not_owner", message: "That booking was made with a different email." };
  }
  if (booking.state !== "confirmed" && booking.state !== "pending") {
    return { ok: false, code: "not_active", message: INACTIVE_MESSAGES[booking.state] ?? "That booking is not active." };
  }
  if (Date.parse(booking.endsAt) <= Date.now()) {
    return { ok: false, code: "already_ended", message: "That booking has already ended." };
  }
  const withdrawn = booking.state === "pending";
  const cancelled = await store.cancelBooking(id, email);
  if (!cancelled) return { ok: false, code: "not_active", message: "That booking is no longer active." };
  return { ok: true, booking: cancelled, withdrawn };
}

export async function toDetail(booking: Booking): Promise<BookingDetail | null> {
  const catalog = await loadCatalog();
  const lab = catalog.labById.get(booking.labId);
  if (!lab) return null;
  const resources = booking.resourceIds
    .map((id) => catalog.resourceById.get(id))
    .filter((r): r is Resource => !!r);
  return {
    booking,
    lab,
    bench: resources.find((r) => r.kind === "bench") ?? null,
    equipment: resources.filter((r) => r.kind === "equipment"),
    program: catalog.programById.get(booking.programId) ?? null,
  };
}

export async function getBookingDetail(id: string): Promise<BookingDetail | null> {
  const booking = await getStore().getBooking(id);
  return booking ? toDetail(booking) : null;
}

export async function getBookingsForEmail(emailInput: string): Promise<BookingDetail[]> {
  const email = normalizeEmail(emailInput);
  if (!isValidEmail(email)) return [];
  const bookings = await getStore().listBookingsByEmail(email);
  const details = await Promise.all(bookings.map(toDetail));
  return details.filter((d): d is BookingDetail => !!d);
}
