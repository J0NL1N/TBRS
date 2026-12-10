// The one interface the app uses to read and write data. There are two
// implementations: an in-memory mock (no setup) and Postgres. Pages and API
// routes never call a store's write methods directly; they go through
// src/lib/services, which holds the business rules.
import { dataSource, type DataSourceKind } from "../config";
import type {
  AllocationView,
  ApproveResult,
  Booking,
  CreateBookingResult,
  Decision,
  Lab,
  NewBooking,
  OperationalStatus,
  PlanEntry,
  PlanEntryInput,
  Program,
  RequestLogEntry,
  Resource,
  ResourceKind,
} from "../types";
import { createMockStore } from "./mock-store";
import { createPgStore } from "./pg-store";

export interface DataStore {
  readonly kind: DataSourceKind;

  listLabs(): Promise<Lab[]>;
  /** All programs, active or not, highest priority first. */
  listPrograms(): Promise<Program[]>;
  listResources(filter?: { labId?: string; kind?: ResourceKind }): Promise<Resource[]>;

  /**
   * Allocations that overlap the half-open window [from, to): the bench and
   * equipment held by confirmed bookings, plus, with includePending, what
   * pending requests are asking for.
   */
  listAllocations(filter: {
    from: string;
    to: string;
    labId?: string;
    resourceIds?: string[];
    includePending?: boolean;
  }): Promise<AllocationView[]>;

  getBooking(id: string): Promise<Booking | null>;
  listBookingsByEmail(email: string): Promise<Booking[]>;
  /** Pending requests, oldest first. */
  listPendingBookings(): Promise<Booking[]>;
  countPendingBookings(): Promise<number>;
  /** Bookings an admin decided on (approved, declined or displaced), newest first. */
  listRecentDecisions(limit: number): Promise<Booking[]>;

  /**
   * Insert a booking and one allocation per resource, atomically. A confirmed
   * booking fails with "conflict" if any resource is already held for an
   * overlapping period; a pending one never conflicts. Fails with "limit" if
   * the email already has `maxActivePerEmail` upcoming confirmed or pending
   * bookings. The store is the final authority on overlaps; callers only
   * pre-check to give better messages.
   */
  createBooking(input: NewBooking, limits: { maxActivePerEmail: number }): Promise<CreateBookingResult>;

  /** Cancel a confirmed booking or withdraw a pending request, releasing what it holds. */
  cancelBooking(id: string, actor: string): Promise<Booking | null>;

  /**
   * Approve a pending request, atomically. mode "displace" marks every
   * confirmed booking that overlaps it on any of its resources as displaced,
   * then confirms it. mode "reassign" moves it to `benchId` and confirms it
   * there, displacing no one. Fails with "conflict" if, at commit time,
   * something still overlaps.
   */
  approveRequest(
    id: string,
    decision: Decision & ({ mode: "displace" } | { mode: "reassign"; benchId: string }),
  ): Promise<ApproveResult>;

  declineRequest(id: string, decision: Decision): Promise<Booking | null>;

  setOperationalStatus(
    resourceId: string,
    status: OperationalStatus,
    note: string | null,
    actor: string,
  ): Promise<Resource | null>;

  createProgram(input: { code: string; name: string }, actor: string): Promise<Program | "duplicate">;
  updateProgram(id: string, patch: { name?: string; active?: boolean }, actor: string): Promise<Program | null>;
  /** Re-rank programs: the first id gets priority 1. */
  setProgramOrder(orderedIds: string[], actor: string): Promise<void>;

  /** Plan entries that overlap the inclusive date range [from, to]. */
  listPlanEntries(filter: {
    from: string;
    to: string;
    labId?: string;
    resourceId?: string;
  }): Promise<PlanEntry[]>;
  getPlanEntry(id: string): Promise<PlanEntry | null>;
  createPlanEntry(input: PlanEntryInput, actor: string): Promise<PlanEntry>;
  updatePlanEntry(id: string, input: PlanEntryInput, actor: string): Promise<PlanEntry | null>;
  removePlanEntry(id: string, actor: string): Promise<boolean>;

  recordRequest(entry: RequestLogEntry): Promise<void>;

  /** Throws if the data source is unreachable. */
  ping(): Promise<void>;
}

// Bump when the DataStore interface changes, so a dev server that reloads
// code does not keep using a store object built from the old code.
const STORE_VERSION = 2;

type Holder = { __tbStore?: DataStore; __tbStoreVersion?: number };

export function getStore(): DataStore {
  const holder = globalThis as Holder;
  const kind = dataSource();
  if (!holder.__tbStore || holder.__tbStore.kind !== kind || holder.__tbStoreVersion !== STORE_VERSION) {
    holder.__tbStore = kind === "postgres" ? createPgStore() : createMockStore();
    holder.__tbStoreVersion = STORE_VERSION;
  }
  return holder.__tbStore;
}
