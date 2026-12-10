// Domain types shared by the data stores, services, pages and API.
// Timestamps are ISO 8601 strings in UTC. Plan dates are "YYYY-MM-DD".

export type LabSettings = {
  minDurationMinutes: number;
  maxDurationMinutes: number;
  maxAdvanceDays: number;
  maxActiveBookingsPerEmail: number;
};

export const DEFAULT_LAB_SETTINGS: LabSettings = {
  minDurationMinutes: 30,
  maxDurationMinutes: 1440,
  maxAdvanceDays: 30,
  maxActiveBookingsPerEmail: 5,
};

export type Lab = {
  id: string;
  code: string;
  name: string;
  timezone: string;
  slotMinutes: number;
  settings: LabSettings;
  sortOrder: number;
};

export type Program = {
  id: string;
  code: string;
  name: string;
  /** 1 is the highest. Used when adjudicating conflicts. */
  priority: number;
  active: boolean;
};

export type ResourceKind = "bench" | "equipment";

export type OperationalStatus = "fmc" | "pmc" | "nmc";

export const OPERATIONAL_STATUSES: { value: OperationalStatus; label: string; short: string }[] = [
  { value: "fmc", label: "Full Mission Capable", short: "FMC" },
  { value: "pmc", label: "Partial Mission Capable", short: "PMC" },
  { value: "nmc", label: "Not Mission Capable", short: "NMC" },
];

export function isOperationalStatus(value: unknown): value is OperationalStatus {
  return value === "fmc" || value === "pmc" || value === "nmc";
}

export type Resource = {
  id: string;
  labId: string;
  kind: ResourceKind;
  code: string;
  name: string;
  description: string | null;
  /** Whether it can be booked at all. */
  status: "active" | "inactive" | "retired";
  specs: { configuration?: string; baselines?: string[] } & Record<string, unknown>;
  sortOrder: number;
  operationalStatus: OperationalStatus;
  operationalNote: string | null;
  operationalUpdatedAt: string | null;
  operationalUpdatedBy: string | null;
};

/**
 * pending:   conflicts with an existing booking; waiting for an admin decision
 * confirmed: holds its bench (and equipment)
 * cancelled: withdrawn or cancelled by the requester
 * declined:  a pending request an admin turned down
 * displaced: a confirmed booking an admin replaced with a higher-priority request
 */
export type BookingState = "pending" | "confirmed" | "cancelled" | "declined" | "displaced";

export type Booking = {
  id: string;
  labId: string;
  requesterName: string;
  requesterEmail: string;
  programId: string;
  startsAt: string;
  endsAt: string;
  state: BookingState;
  purpose: string;
  createdAt: string;
  cancelledAt: string | null;
  decidedAt: string | null;
  decidedBy: string | null;
  decisionNote: string | null;
  /** For a displaced booking: the request that took its place. */
  displacedById: string | null;
  /** Bench first, then any equipment. */
  resourceIds: string[];
};

/** One resource held, or requested, by a booking for a period. */
export type AllocationView = {
  bookingId: string;
  resourceId: string;
  labId: string;
  /** active: a confirmed booking holds it. pending: a request waiting for adjudication. */
  state: "active" | "pending";
  startsAt: string;
  endsAt: string;
  requesterName: string;
  requesterEmail: string;
  programCode: string;
  programName: string;
  programPriority: number;
  purpose: string;
};

export type DenialReason =
  | "no_capacity"
  | "policy_limit"
  | "invalid_request"
  | "unauthorized"
  | "maintenance_conflict";

export type NewBooking = {
  labId: string;
  requesterName: string;
  requesterEmail: string;
  programId: string;
  startsAt: string;
  endsAt: string;
  purpose: string;
  resourceIds: string[];
  /** Store as a pending request instead of a confirmed booking. */
  pending: boolean;
};

export type CreateBookingResult =
  | { ok: true; booking: Booking }
  | { ok: false; reason: "conflict" | "limit" };

export type Decision = {
  actor: string;
  note: string;
};

export type ApproveResult =
  | { ok: true; booking: Booking; displacedIds: string[] }
  | { ok: false; reason: "not_pending" | "conflict" };

/** A row in the request log. Every request is recorded, including denied ones. */
export type RequestLogEntry = {
  labId: string | null;
  requesterName: string | null;
  requesterEmail: string | null;
  programId: string | null;
  resourceId: string | null;
  startsAt: string | null;
  endsAt: string | null;
  requirements: Record<string, unknown>;
  outcome: "confirmed" | "denied" | "pending";
  denialReason: DenialReason | null;
  denialDetail: string | null;
  bookingId: string | null;
};

export type PlanStatus = "planned" | "tentative";

export type PlanEntryInput = {
  labId: string;
  resourceId: string;
  programId: string;
  effort: string;
  /** Inclusive, "YYYY-MM-DD". */
  startDate: string;
  /** Inclusive, "YYYY-MM-DD". */
  endDate: string;
  status: PlanStatus;
  notes: string | null;
};

export type PlanEntry = PlanEntryInput & {
  id: string;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
};
