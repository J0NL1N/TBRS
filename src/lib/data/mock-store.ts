// In-memory data store. Seeded from data/inventory.json plus the sample
// bookings and plan, so the app runs with no database. Everything resets on
// restart. Methods never await between a check and the write that depends on
// it, so on Node's single thread each write is atomic: the mock equivalent of
// the Postgres transactions and exclusion constraint.
import { randomUUID } from "node:crypto";
import rawInventory from "../../../data/inventory.json";
import samplePlan from "../../../data/sample-plan.json";
import sampleBookings from "../../../data/sample-bookings.json";
import { buildInventory, isoDateFromToday, SAMPLE_ADMIN, stableId } from "../../../data/build-inventory.mjs";
import { addDays, localDate, localToUtc, MINUTE, toIso } from "../time";
import type {
  AllocationView,
  Booking,
  Lab,
  PlanEntry,
  PlanStatus,
  Program,
  RequestLogEntry,
  Resource,
} from "../types";
import type { DataStore } from "./store";

type AuditEvent = {
  occurredAt: string;
  actor: string;
  entityType: string;
  entityId: string;
  action: string;
  after?: unknown;
};

type State = {
  labs: Lab[];
  programs: Program[];
  resources: Resource[];
  bookings: Booking[];
  plan: (PlanEntry & { removedAt: string | null })[];
  requests: (RequestLogEntry & { createdAt: string })[];
  audit: AuditEvent[];
};

function seed(): State {
  const inventory = buildInventory(rawInventory, { includeSamples: true }) as unknown as {
    labs: Lab[];
    programs: Program[];
    resources: Resource[];
  };
  const state: State = {
    labs: inventory.labs,
    programs: inventory.programs,
    resources: inventory.resources,
    bookings: [],
    plan: [],
    requests: [],
    audit: [],
  };

  const now = Date.now();
  const nowIso = toIso(now);
  for (const sample of sampleBookings as {
    state?: string;
    lab: string;
    bench: string;
    equipment?: string[];
    dayOffset: number;
    start: string;
    durationMinutes: number;
    name: string;
    email: string;
    program: string;
    purpose: string;
  }[]) {
    const lab = state.labs.find((l) => l.code === sample.lab);
    const program = state.programs.find((p) => p.code === sample.program);
    if (!lab || !program) continue;
    const inLab = (name: string) => state.resources.find((r) => r.labId === lab.id && r.name === name);
    const resources = [sample.bench, ...(sample.equipment ?? [])].map(inLab);
    if (resources.some((r) => !r)) continue;
    const start = localToUtc(addDays(localDate(now, lab.timezone), sample.dayOffset), sample.start, lab.timezone);
    if (!start.ok) continue;
    const pending = sample.state === "pending";
    state.bookings.push({
      id: stableId(`sample:${sample.lab}:${sample.bench}:${sample.dayOffset}:${sample.start}${pending ? ":pending" : ""}`),
      labId: lab.id,
      requesterName: sample.name,
      requesterEmail: sample.email,
      programId: program.id,
      startsAt: toIso(start.ms),
      endsAt: toIso(start.ms + sample.durationMinutes * MINUTE),
      state: pending ? "pending" : "confirmed",
      purpose: sample.purpose,
      createdAt: nowIso,
      cancelledAt: null,
      decidedAt: null,
      decidedBy: null,
      decisionNote: null,
      displacedById: null,
      resourceIds: resources.map((r) => r!.id),
    });
  }

  for (const sample of samplePlan as {
    lab: string;
    bench: string;
    program: string;
    effort: string;
    startDay: number;
    endDay: number;
    status: string;
    notes: string | null;
  }[]) {
    const lab = state.labs.find((l) => l.code === sample.lab);
    const program = state.programs.find((p) => p.code === sample.program);
    const bench = state.resources.find((r) => r.labId === lab?.id && r.name === sample.bench);
    if (!lab || !program || !bench) continue;
    state.plan.push({
      id: stableId(`sample-plan:${sample.lab}:${sample.bench}:${sample.effort}`),
      labId: lab.id,
      resourceId: bench.id,
      programId: program.id,
      effort: sample.effort,
      startDate: isoDateFromToday(sample.startDay),
      endDate: isoDateFromToday(sample.endDay),
      status: sample.status as PlanStatus,
      notes: sample.notes,
      createdBy: SAMPLE_ADMIN,
      updatedBy: SAMPLE_ADMIN,
      createdAt: nowIso,
      updatedAt: nowIso,
      removedAt: null,
    });
  }
  return state;
}

const byPriority = (a: Program, b: Program) => a.priority - b.priority || a.name.localeCompare(b.name);

export function createMockStore(): DataStore {
  const state = seed();

  const overlapsWindow = (b: Booking, from: string, to: string) => b.startsAt < to && from < b.endsAt;
  const holds = (b: Booking) => b.state === "confirmed";
  const sharesResource = (a: Booking, ids: string[]) => a.resourceIds.some((id) => ids.includes(id));
  const audit = (actor: string, entityType: string, entityId: string, action: string, after?: unknown) =>
    state.audit.push({ occurredAt: toIso(Date.now()), actor, entityType, entityId, action, after });
  const activeCount = (email: string, now: string) =>
    state.bookings.filter(
      (b) => b.requesterEmail === email && (b.state === "confirmed" || b.state === "pending") && b.endsAt > now,
    ).length;
  const copy = <T,>(value: T): T => structuredClone(value);

  return {
    kind: "mock",

    async listLabs() {
      return copy(state.labs);
    },

    async listPrograms() {
      return copy([...state.programs].sort(byPriority));
    },

    async listResources(filter = {}) {
      return copy(
        state.resources.filter(
          (r) =>
            r.status !== "retired" &&
            (!filter.labId || r.labId === filter.labId) &&
            (!filter.kind || r.kind === filter.kind),
        ),
      );
    },

    async listAllocations({ from, to, labId, resourceIds, includePending }) {
      const out: AllocationView[] = [];
      for (const b of state.bookings) {
        const allocationState = b.state === "confirmed" ? "active" : b.state === "pending" ? "pending" : null;
        if (!allocationState || (allocationState === "pending" && !includePending)) continue;
        if (!overlapsWindow(b, from, to)) continue;
        if (labId && b.labId !== labId) continue;
        const program = state.programs.find((p) => p.id === b.programId);
        for (const resourceId of b.resourceIds) {
          if (resourceIds && !resourceIds.includes(resourceId)) continue;
          out.push({
            bookingId: b.id,
            resourceId,
            labId: b.labId,
            state: allocationState,
            startsAt: b.startsAt,
            endsAt: b.endsAt,
            requesterName: b.requesterName,
            requesterEmail: b.requesterEmail,
            programCode: program?.code ?? "",
            programName: program?.name ?? "",
            programPriority: program?.priority ?? 0,
            purpose: b.purpose,
          });
        }
      }
      return out.sort((a, b) => a.startsAt.localeCompare(b.startsAt));
    },

    async getBooking(id) {
      const b = state.bookings.find((x) => x.id === id);
      return b ? copy(b) : null;
    },

    async listBookingsByEmail(email) {
      return copy(
        state.bookings
          .filter((b) => b.requesterEmail === email)
          .sort((a, b) => a.startsAt.localeCompare(b.startsAt)),
      );
    },

    async listPendingBookings() {
      return copy(
        state.bookings.filter((b) => b.state === "pending").sort((a, b) => a.createdAt.localeCompare(b.createdAt)),
      );
    },

    async countPendingBookings() {
      return state.bookings.filter((b) => b.state === "pending").length;
    },

    async listRecentDecisions(limit) {
      return copy(
        state.bookings
          .filter((b) => b.decidedAt)
          .sort((a, b) => b.decidedAt!.localeCompare(a.decidedAt!))
          .slice(0, limit),
      );
    },

    async createBooking(input, limits) {
      const now = toIso(Date.now());
      if (activeCount(input.requesterEmail, now) >= limits.maxActivePerEmail) return { ok: false, reason: "limit" };
      if (!input.pending) {
        const clash = state.bookings.some(
          (b) => holds(b) && overlapsWindow(b, input.startsAt, input.endsAt) && sharesResource(b, input.resourceIds),
        );
        if (clash) return { ok: false, reason: "conflict" };
      }
      const booking: Booking = {
        id: randomUUID(),
        labId: input.labId,
        requesterName: input.requesterName,
        requesterEmail: input.requesterEmail,
        programId: input.programId,
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        state: input.pending ? "pending" : "confirmed",
        purpose: input.purpose,
        createdAt: now,
        cancelledAt: null,
        decidedAt: null,
        decidedBy: null,
        decisionNote: null,
        displacedById: null,
        resourceIds: [...input.resourceIds],
      };
      state.bookings.push(booking);
      audit(input.requesterEmail, "booking", booking.id, input.pending ? "requested" : "created");
      return { ok: true, booking: copy(booking) };
    },

    async cancelBooking(id, actor) {
      const booking = state.bookings.find((b) => b.id === id);
      if (!booking || (booking.state !== "confirmed" && booking.state !== "pending")) return null;
      const action = booking.state === "pending" ? "withdrawn" : "cancelled";
      booking.state = "cancelled";
      booking.cancelledAt = toIso(Date.now());
      audit(actor, "booking", id, action);
      return copy(booking);
    },

    async approveRequest(id, decision) {
      const request = state.bookings.find((b) => b.id === id);
      if (!request || request.state !== "pending") return { ok: false, reason: "not_pending" };
      const now = toIso(Date.now());
      const resourceIds =
        decision.mode === "reassign" ? [decision.benchId, ...request.resourceIds.slice(1)] : request.resourceIds;
      const overlapping = state.bookings.filter(
        (b) => b.id !== id && holds(b) && overlapsWindow(b, request.startsAt, request.endsAt) && sharesResource(b, resourceIds),
      );
      if (decision.mode === "reassign" && overlapping.length > 0) return { ok: false, reason: "conflict" };
      for (const b of overlapping) {
        b.state = "displaced";
        b.decidedAt = now;
        b.decidedBy = decision.actor;
        b.decisionNote = decision.note;
        b.displacedById = id;
        audit(decision.actor, "booking", b.id, "displaced", { by: id, note: decision.note });
      }
      request.resourceIds = resourceIds;
      request.state = "confirmed";
      request.decidedAt = now;
      request.decidedBy = decision.actor;
      request.decisionNote = decision.note;
      audit(decision.actor, "booking", id, decision.mode === "reassign" ? "approved_reassigned" : "approved", {
        note: decision.note,
        displaced: overlapping.map((b) => b.id),
      });
      return { ok: true, booking: copy(request), displacedIds: overlapping.map((b) => b.id) };
    },

    async declineRequest(id, decision) {
      const request = state.bookings.find((b) => b.id === id);
      if (!request || request.state !== "pending") return null;
      request.state = "declined";
      request.decidedAt = toIso(Date.now());
      request.decidedBy = decision.actor;
      request.decisionNote = decision.note;
      audit(decision.actor, "booking", id, "declined", { note: decision.note });
      return copy(request);
    },

    async setOperationalStatus(resourceId, status, note, actor) {
      const resource = state.resources.find((r) => r.id === resourceId);
      if (!resource) return null;
      resource.operationalStatus = status;
      resource.operationalNote = note;
      resource.operationalUpdatedAt = toIso(Date.now());
      resource.operationalUpdatedBy = actor;
      audit(actor, "resource", resourceId, "operational_status", { status, note });
      return copy(resource);
    },

    async createProgram(input, actor) {
      if (state.programs.some((p) => p.code.toLowerCase() === input.code.toLowerCase())) return "duplicate";
      const program: Program = {
        id: randomUUID(),
        code: input.code,
        name: input.name,
        priority: Math.max(0, ...state.programs.map((p) => p.priority)) + 1,
        active: true,
      };
      state.programs.push(program);
      audit(actor, "program", program.id, "created", input);
      return copy(program);
    },

    async updateProgram(id, patch, actor) {
      const program = state.programs.find((p) => p.id === id);
      if (!program) return null;
      if (patch.name !== undefined) program.name = patch.name;
      if (patch.active !== undefined) program.active = patch.active;
      audit(actor, "program", id, "updated", patch);
      return copy(program);
    },

    async setProgramOrder(orderedIds, actor) {
      const rest = state.programs.filter((p) => !orderedIds.includes(p.id)).sort(byPriority);
      const ordered = [...orderedIds.map((id) => state.programs.find((p) => p.id === id)!).filter(Boolean), ...rest];
      ordered.forEach((p, i) => (p.priority = i + 1));
      audit(actor, "program", ordered[0]?.id ?? "", "reordered", { order: ordered.map((p) => p.code) });
    },

    async listPlanEntries({ from, to, labId, resourceId }) {
      return copy(
        state.plan
          .filter(
            (e) =>
              !e.removedAt &&
              e.startDate <= to &&
              e.endDate >= from &&
              (!labId || e.labId === labId) &&
              (!resourceId || e.resourceId === resourceId),
          )
          .sort((a, b) => a.startDate.localeCompare(b.startDate) || a.effort.localeCompare(b.effort))
          .map(({ removedAt: _removed, ...entry }) => entry),
      );
    },

    async getPlanEntry(id) {
      const e = state.plan.find((x) => x.id === id && !x.removedAt);
      if (!e) return null;
      const { removedAt: _removed, ...entry } = e;
      return copy(entry);
    },

    async createPlanEntry(input, actor) {
      const now = toIso(Date.now());
      const entry = { ...input, id: randomUUID(), createdBy: actor, updatedBy: actor, createdAt: now, updatedAt: now };
      state.plan.push({ ...entry, removedAt: null });
      audit(actor, "plan_entry", entry.id, "created", input);
      return copy(entry);
    },

    async updatePlanEntry(id, input, actor) {
      const e = state.plan.find((x) => x.id === id && !x.removedAt);
      if (!e) return null;
      Object.assign(e, input, { updatedBy: actor, updatedAt: toIso(Date.now()) });
      audit(actor, "plan_entry", id, "updated", input);
      const { removedAt: _removed, ...entry } = e;
      return copy(entry);
    },

    async removePlanEntry(id, actor) {
      const e = state.plan.find((x) => x.id === id && !x.removedAt);
      if (!e) return false;
      e.removedAt = toIso(Date.now());
      audit(actor, "plan_entry", id, "removed");
      return true;
    },

    async recordRequest(entry) {
      state.requests.push({ ...entry, createdAt: toIso(Date.now()) });
    },

    async ping() {},
  };
}
