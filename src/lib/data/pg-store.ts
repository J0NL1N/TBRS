// Postgres data store. Schema lives in db/migrations. Overlaps are prevented
// by the exclusion constraint on allocation, not by this code.
import { randomUUID } from "node:crypto";
import { Pool, type PoolClient } from "pg";
import { DEFAULT_LAB_SETTINGS } from "../types";
import type {
  AllocationView,
  ApproveResult,
  Booking,
  CreateBookingResult,
  Lab,
  NewBooking,
  PlanEntry,
  PlanEntryInput,
  Program,
  Resource,
} from "../types";
import type { DataStore } from "./store";

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const EXCLUSION_VIOLATION = "23P01";

function pool(): Pool {
  const holder = globalThis as { __tbPool?: Pool };
  if (!holder.__tbPool) {
    if (!process.env.DATABASE_URL) {
      throw new Error("DATA_SOURCE is postgres but DATABASE_URL is not set. See .env.example.");
    }
    holder.__tbPool = new Pool({ connectionString: process.env.DATABASE_URL, max: 10 });
  }
  return holder.__tbPool;
}

/** Run `work` in a transaction on one connection. Rolls back on any error. */
async function transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool().connect();
  try {
    await client.query("BEGIN");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

/** Thrown inside a transaction to roll it back and return a value instead. */
class Abort<T> {
  constructor(readonly value: T) {}
}

async function audit(
  client: PoolClient,
  e: { actor: string; labId: string | null; entityType: string; entityId: string; action: string; before?: unknown; after?: unknown },
) {
  await client.query(
    `INSERT INTO audit_event (actor, lab_id, entity_type, entity_id, action, "before", "after")
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      e.actor,
      e.labId,
      e.entityType,
      e.entityId,
      e.action,
      e.before === undefined ? null : JSON.stringify(e.before),
      e.after === undefined ? null : JSON.stringify(e.after),
    ],
  );
}

const iso = (value: Date | null): string | null => (value ? value.toISOString() : null);

function toLab(r: Row): Lab {
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    timezone: r.timezone,
    slotMinutes: r.slot_minutes,
    settings: { ...DEFAULT_LAB_SETTINGS, ...(r.settings ?? {}) },
    sortOrder: r.sort_order,
  };
}

function toProgram(r: Row): Program {
  return { id: r.id, code: r.code, name: r.name, priority: r.priority, active: r.active };
}

const RESOURCE_COLUMNS = `r.id, r.lab_id, r.kind, r.code, r.name, r.description, r.status, r.specs, r.sort_order,
  r.operational_status, r.operational_note, r.operational_updated_at, r.operational_updated_by`;

function toResource(r: Row): Resource {
  return {
    id: r.id,
    labId: r.lab_id,
    kind: r.kind,
    code: r.code,
    name: r.name,
    description: r.description,
    status: r.status,
    specs: r.specs ?? {},
    sortOrder: r.sort_order,
    operationalStatus: r.operational_status,
    operationalNote: r.operational_note,
    operationalUpdatedAt: iso(r.operational_updated_at),
    operationalUpdatedBy: r.operational_updated_by,
  };
}

function toBooking(r: Row): Booking {
  return {
    id: r.id,
    labId: r.lab_id,
    requesterName: r.requester_name,
    requesterEmail: r.requester_email,
    programId: r.program_id,
    startsAt: iso(r.starts_at)!,
    endsAt: iso(r.ends_at)!,
    state: r.state,
    purpose: r.purpose,
    createdAt: iso(r.created_at)!,
    cancelledAt: iso(r.cancelled_at),
    decidedAt: iso(r.decided_at),
    decidedBy: r.decided_by,
    decisionNote: r.decision_note,
    displacedById: r.displaced_by,
    resourceIds: r.resource_ids ?? [],
  };
}

const BOOKING_SELECT = `
  SELECT b.id, b.lab_id, b.requester_name, b.requester_email, b.program_id,
         lower(b.period) AS starts_at, upper(b.period) AS ends_at,
         b.state, b.purpose, b.created_at, b.cancelled_at,
         b.decided_at, b.decided_by, b.decision_note, b.displaced_by,
         COALESCE((
           SELECT array_agg(a.resource_id::text ORDER BY r.kind, r.sort_order)
           FROM allocation a JOIN resource r ON r.id = a.resource_id
           WHERE a.booking_id = b.id
         ), '{}') AS resource_ids
  FROM booking b`;

// Dates are read as text so the driver does not turn them into local-time Dates.
const PLAN_COLUMNS = `id, lab_id, resource_id, program_id, effort, start_date::text AS start_date,
  end_date::text AS end_date, status, notes, created_by, updated_by, created_at, updated_at`;

function toPlanEntry(r: Row): PlanEntry {
  return {
    id: r.id,
    labId: r.lab_id,
    resourceId: r.resource_id,
    programId: r.program_id,
    effort: r.effort,
    startDate: r.start_date,
    endDate: r.end_date,
    status: r.status,
    notes: r.notes,
    createdBy: r.created_by,
    updatedBy: r.updated_by,
    createdAt: iso(r.created_at)!,
    updatedAt: iso(r.updated_at)!,
  };
}

export function createPgStore(): DataStore {
  const store: DataStore = {
    kind: "postgres",

    async listLabs() {
      const { rows } = await pool().query(
        "SELECT id, code, name, timezone, slot_minutes, settings, sort_order FROM lab ORDER BY sort_order, name",
      );
      return rows.map(toLab);
    },

    async listPrograms() {
      const { rows } = await pool().query("SELECT id, code, name, priority, active FROM program ORDER BY priority, name");
      return rows.map(toProgram);
    },

    async listResources(filter = {}) {
      const { rows } = await pool().query(
        `SELECT ${RESOURCE_COLUMNS}
         FROM resource r JOIN lab l ON l.id = r.lab_id
         WHERE r.status <> 'retired'
           AND ($1::uuid IS NULL OR r.lab_id = $1)
           AND ($2::text IS NULL OR r.kind = $2)
         ORDER BY l.sort_order, r.kind, r.sort_order, r.name`,
        [filter.labId ?? null, filter.kind ?? null],
      );
      return rows.map(toResource);
    },

    async listAllocations({ from, to, labId, resourceIds, includePending }): Promise<AllocationView[]> {
      const { rows } = await pool().query(
        `SELECT a.booking_id, a.resource_id, a.lab_id, a.state,
                lower(a.period) AS starts_at, upper(a.period) AS ends_at,
                b.requester_name, b.requester_email, b.purpose,
                p.code AS program_code, p.name AS program_name, p.priority AS program_priority
         FROM allocation a
         JOIN booking b ON b.id = a.booking_id
         JOIN program p ON p.id = b.program_id
         WHERE (a.state = 'active' OR ($5::boolean AND a.state = 'pending'))
           AND a.period && tstzrange($1::timestamptz, $2::timestamptz, '[)')
           AND ($3::uuid IS NULL OR a.lab_id = $3)
           AND ($4::uuid[] IS NULL OR a.resource_id = ANY($4))
         ORDER BY lower(a.period)`,
        [from, to, labId ?? null, resourceIds ?? null, includePending ?? false],
      );
      return rows.map((r) => ({
        bookingId: r.booking_id,
        resourceId: r.resource_id,
        labId: r.lab_id,
        state: r.state,
        startsAt: iso(r.starts_at)!,
        endsAt: iso(r.ends_at)!,
        requesterName: r.requester_name,
        requesterEmail: r.requester_email,
        programCode: r.program_code,
        programName: r.program_name,
        programPriority: r.program_priority,
        purpose: r.purpose,
      }));
    },

    async getBooking(id) {
      const { rows } = await pool().query(`${BOOKING_SELECT} WHERE b.id = $1`, [id]);
      return rows[0] ? toBooking(rows[0]) : null;
    },

    async listBookingsByEmail(email) {
      const { rows } = await pool().query(`${BOOKING_SELECT} WHERE b.requester_email = $1 ORDER BY lower(b.period)`, [
        email,
      ]);
      return rows.map(toBooking);
    },

    async listPendingBookings() {
      const { rows } = await pool().query(`${BOOKING_SELECT} WHERE b.state = 'pending' ORDER BY b.created_at`);
      return rows.map(toBooking);
    },

    async countPendingBookings() {
      const { rows } = await pool().query("SELECT count(*)::int AS n FROM booking WHERE state = 'pending'");
      return rows[0].n;
    },

    async listRecentDecisions(limit) {
      const { rows } = await pool().query(
        `${BOOKING_SELECT} WHERE b.decided_at IS NOT NULL ORDER BY b.decided_at DESC LIMIT $1`,
        [limit],
      );
      return rows.map(toBooking);
    },

    async createBooking(input: NewBooking, limits): Promise<CreateBookingResult> {
      const id = randomUUID();
      try {
        await transaction(async (client) => {
          // Serialize requests from one email so the upcoming-booking cap holds
          // under concurrency.
          await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [input.requesterEmail]);
          const active = await client.query(
            `SELECT count(*)::int AS n FROM booking
             WHERE requester_email = $1 AND state IN ('confirmed', 'pending') AND upper(period) > now()`,
            [input.requesterEmail],
          );
          if (active.rows[0].n >= limits.maxActivePerEmail) throw new Abort("limit" as const);
          await client.query(
            `INSERT INTO booking (id, lab_id, requester_name, requester_email, program_id, period, purpose, state)
             VALUES ($1, $2, $3, $4, $5, tstzrange($6::timestamptz, $7::timestamptz, '[)'), $8, $9)`,
            [
              id,
              input.labId,
              input.requesterName,
              input.requesterEmail,
              input.programId,
              input.startsAt,
              input.endsAt,
              input.purpose,
              input.pending ? "pending" : "confirmed",
            ],
          );
          // For a confirmed booking, the exclusion constraint rejects this
          // insert if any resource is already held for an overlapping period.
          // Pending allocations are outside the constraint.
          await client.query(
            `INSERT INTO allocation (resource_id, lab_id, booking_id, period, state)
             SELECT r, $2, $3, tstzrange($4::timestamptz, $5::timestamptz, '[)'), $6
             FROM unnest($1::uuid[]) AS r`,
            [input.resourceIds, input.labId, id, input.startsAt, input.endsAt, input.pending ? "pending" : "active"],
          );
          await audit(client, {
            actor: input.requesterEmail,
            labId: input.labId,
            entityType: "booking",
            entityId: id,
            action: input.pending ? "requested" : "created",
            after: input,
          });
        });
      } catch (err) {
        if (err instanceof Abort) return { ok: false, reason: err.value };
        if ((err as { code?: string }).code === EXCLUSION_VIOLATION) return { ok: false, reason: "conflict" };
        throw err;
      }
      const booking = await store.getBooking(id);
      return { ok: true, booking: booking! };
    },

    async cancelBooking(id, actor) {
      const done = await transaction(async (client) => {
        const current = await client.query("SELECT state, lab_id FROM booking WHERE id = $1 FOR UPDATE", [id]);
        const row = current.rows[0];
        if (!row || (row.state !== "confirmed" && row.state !== "pending")) return false;
        await client.query(
          "UPDATE booking SET state = 'cancelled', cancelled_at = now(), version = version + 1 WHERE id = $1",
          [id],
        );
        await client.query(
          "UPDATE allocation SET state = 'released' WHERE booking_id = $1 AND state IN ('active', 'pending')",
          [id],
        );
        await audit(client, {
          actor,
          labId: row.lab_id,
          entityType: "booking",
          entityId: id,
          action: row.state === "pending" ? "withdrawn" : "cancelled",
          before: { state: row.state },
          after: { state: "cancelled" },
        });
        return true;
      });
      return done ? store.getBooking(id) : null;
    },

    async approveRequest(id, decision): Promise<ApproveResult> {
      let displacedIds: string[] = [];
      try {
        await transaction(async (client) => {
          const current = await client.query("SELECT state, lab_id FROM booking WHERE id = $1 FOR UPDATE", [id]);
          const row = current.rows[0];
          if (!row || row.state !== "pending") throw new Abort("not_pending" as const);

          if (decision.mode === "reassign") {
            await client.query(
              `UPDATE allocation a SET resource_id = $2
               FROM resource r
               WHERE a.booking_id = $1 AND r.id = a.resource_id AND r.kind = 'bench'`,
              [id, decision.benchId],
            );
          } else {
            // Lock and release every confirmed booking that overlaps this
            // request on any of its resources.
            const overlapping = await client.query(
              `SELECT a.booking_id FROM allocation a
               WHERE a.state = 'active' AND a.booking_id <> $1
                 AND a.resource_id IN (SELECT resource_id FROM allocation WHERE booking_id = $1)
                 AND a.period && (SELECT period FROM booking WHERE id = $1)
               FOR UPDATE`,
              [id],
            );
            displacedIds = [...new Set(overlapping.rows.map((r) => r.booking_id as string))];
            if (displacedIds.length > 0) {
              await client.query(
                `UPDATE booking SET state = 'displaced', decided_at = now(), decided_by = $2,
                   decision_note = $3, displaced_by = $4, version = version + 1
                 WHERE id = ANY($1::uuid[]) AND state = 'confirmed'`,
                [displacedIds, decision.actor, decision.note, id],
              );
              await client.query(
                "UPDATE allocation SET state = 'released' WHERE booking_id = ANY($1::uuid[]) AND state = 'active'",
                [displacedIds],
              );
              for (const displaced of displacedIds) {
                await audit(client, {
                  actor: decision.actor,
                  labId: row.lab_id,
                  entityType: "booking",
                  entityId: displaced,
                  action: "displaced",
                  after: { by: id, note: decision.note },
                });
              }
            }
          }

          // The exclusion constraint checks these now that they are active.
          await client.query("UPDATE allocation SET state = 'active' WHERE booking_id = $1 AND state = 'pending'", [id]);
          await client.query(
            `UPDATE booking SET state = 'confirmed', decided_at = now(), decided_by = $2,
               decision_note = $3, version = version + 1
             WHERE id = $1`,
            [id, decision.actor, decision.note],
          );
          await audit(client, {
            actor: decision.actor,
            labId: row.lab_id,
            entityType: "booking",
            entityId: id,
            action: decision.mode === "reassign" ? "approved_reassigned" : "approved",
            after: {
              note: decision.note,
              displaced: displacedIds,
              ...(decision.mode === "reassign" ? { benchId: decision.benchId } : {}),
            },
          });
        });
      } catch (err) {
        if (err instanceof Abort) return { ok: false, reason: err.value };
        if ((err as { code?: string }).code === EXCLUSION_VIOLATION) return { ok: false, reason: "conflict" };
        throw err;
      }
      const booking = await store.getBooking(id);
      return { ok: true, booking: booking!, displacedIds };
    },

    async declineRequest(id, decision) {
      const done = await transaction(async (client) => {
        const updated = await client.query(
          `UPDATE booking SET state = 'declined', decided_at = now(), decided_by = $2,
             decision_note = $3, version = version + 1
           WHERE id = $1 AND state = 'pending' RETURNING lab_id`,
          [id, decision.actor, decision.note],
        );
        if (updated.rowCount === 0) return false;
        await client.query("UPDATE allocation SET state = 'released' WHERE booking_id = $1 AND state = 'pending'", [id]);
        await audit(client, {
          actor: decision.actor,
          labId: updated.rows[0].lab_id,
          entityType: "booking",
          entityId: id,
          action: "declined",
          after: { note: decision.note },
        });
        return true;
      });
      return done ? store.getBooking(id) : null;
    },

    async setOperationalStatus(resourceId, status, note, actor) {
      const resource = await transaction(async (client) => {
        const before = await client.query(
          "SELECT lab_id, operational_status, operational_note FROM resource WHERE id = $1 FOR UPDATE",
          [resourceId],
        );
        if (!before.rows[0]) return null;
        const { rows } = await client.query(
          `UPDATE resource r SET operational_status = $2, operational_note = $3,
             operational_updated_at = now(), operational_updated_by = $4
           WHERE r.id = $1 RETURNING ${RESOURCE_COLUMNS}`,
          [resourceId, status, note, actor],
        );
        await audit(client, {
          actor,
          labId: before.rows[0].lab_id,
          entityType: "resource",
          entityId: resourceId,
          action: "operational_status",
          before: { status: before.rows[0].operational_status, note: before.rows[0].operational_note },
          after: { status, note },
        });
        return toResource(rows[0]);
      });
      return resource;
    },

    async createProgram(input, actor) {
      return transaction(async (client) => {
        await client.query("LOCK TABLE program IN SHARE ROW EXCLUSIVE MODE");
        const { rows } = await client.query(
          `INSERT INTO program (code, name, priority, sort_order)
           SELECT $1::text, $2::text, COALESCE(max(priority), 0) + 1, COALESCE(max(priority), 0) + 1 FROM program
           ON CONFLICT (code) DO NOTHING
           RETURNING id, code, name, priority, active`,
          [input.code, input.name],
        );
        if (!rows[0]) return "duplicate" as const;
        await audit(client, { actor, labId: null, entityType: "program", entityId: rows[0].id, action: "created", after: input });
        return toProgram(rows[0]);
      });
    },

    async updateProgram(id, patch, actor) {
      return transaction(async (client) => {
        const { rows } = await client.query(
          `UPDATE program SET name = COALESCE($2, name), active = COALESCE($3, active)
           WHERE id = $1 RETURNING id, code, name, priority, active`,
          [id, patch.name ?? null, patch.active ?? null],
        );
        if (!rows[0]) return null;
        await audit(client, { actor, labId: null, entityType: "program", entityId: id, action: "updated", after: patch });
        return toProgram(rows[0]);
      });
    },

    async setProgramOrder(orderedIds, actor) {
      await transaction(async (client) => {
        // Listed programs first, in the given order; any others keep their
        // relative order after them.
        const { rows } = await client.query(
          `UPDATE program p SET priority = o.n
           FROM (
             SELECT id, row_number() OVER (
               ORDER BY COALESCE(array_position($1::uuid[], id), 1000000 + priority), name
             ) AS n
             FROM program
           ) o
           WHERE o.id = p.id
           RETURNING p.id, p.code, p.priority`,
          [orderedIds],
        );
        const order = rows.sort((a, b) => a.priority - b.priority).map((r) => r.code);
        await audit(client, {
          actor,
          labId: null,
          entityType: "program",
          entityId: orderedIds[0] ?? rows[0]?.id,
          action: "reordered",
          after: { order },
        });
      });
    },

    async listPlanEntries({ from, to, labId, resourceId }) {
      const { rows } = await pool().query(
        `SELECT ${PLAN_COLUMNS} FROM plan_entry
         WHERE removed_at IS NULL
           AND start_date <= $2::date AND end_date >= $1::date
           AND ($3::uuid IS NULL OR lab_id = $3)
           AND ($4::uuid IS NULL OR resource_id = $4)
         ORDER BY start_date, effort`,
        [from, to, labId ?? null, resourceId ?? null],
      );
      return rows.map(toPlanEntry);
    },

    async getPlanEntry(id) {
      const { rows } = await pool().query(`SELECT ${PLAN_COLUMNS} FROM plan_entry WHERE id = $1 AND removed_at IS NULL`, [
        id,
      ]);
      return rows[0] ? toPlanEntry(rows[0]) : null;
    },

    async createPlanEntry(input: PlanEntryInput, actor) {
      return transaction(async (client) => {
        const { rows } = await client.query(
          `INSERT INTO plan_entry (lab_id, resource_id, program_id, effort, start_date, end_date, status, notes, created_by, updated_by)
           VALUES ($1, $2, $3, $4, $5::date, $6::date, $7, $8, $9, $9)
           RETURNING ${PLAN_COLUMNS}`,
          [input.labId, input.resourceId, input.programId, input.effort, input.startDate, input.endDate, input.status, input.notes, actor],
        );
        const entry = toPlanEntry(rows[0]);
        await audit(client, { actor, labId: input.labId, entityType: "plan_entry", entityId: entry.id, action: "created", after: input });
        return entry;
      });
    },

    async updatePlanEntry(id, input: PlanEntryInput, actor) {
      return transaction(async (client) => {
        const { rows } = await client.query(
          `UPDATE plan_entry SET lab_id = $2, resource_id = $3, program_id = $4, effort = $5,
             start_date = $6::date, end_date = $7::date, status = $8, notes = $9, updated_by = $10
           WHERE id = $1 AND removed_at IS NULL
           RETURNING ${PLAN_COLUMNS}`,
          [id, input.labId, input.resourceId, input.programId, input.effort, input.startDate, input.endDate, input.status, input.notes, actor],
        );
        if (!rows[0]) return null;
        await audit(client, { actor, labId: input.labId, entityType: "plan_entry", entityId: id, action: "updated", after: input });
        return toPlanEntry(rows[0]);
      });
    },

    async removePlanEntry(id, actor) {
      return transaction(async (client) => {
        const { rows } = await client.query(
          `UPDATE plan_entry SET removed_at = now(), removed_by = $2
           WHERE id = $1 AND removed_at IS NULL RETURNING lab_id`,
          [id, actor],
        );
        if (!rows[0]) return false;
        await audit(client, { actor, labId: rows[0].lab_id, entityType: "plan_entry", entityId: id, action: "removed" });
        return true;
      });
    },

    async recordRequest(entry) {
      await pool().query(
        `INSERT INTO booking_request
           (lab_id, requester_name, requester_email, program_id, resource_id, requested_period,
            requirements, outcome, denial_reason, denial_detail, booking_id)
         VALUES ($1, $2, $3, $4, $5,
                 CASE WHEN $6::timestamptz IS NULL OR $7::timestamptz IS NULL THEN NULL
                      ELSE tstzrange($6::timestamptz, $7::timestamptz, '[)') END,
                 $8, $9, $10, $11, $12)`,
        [
          entry.labId,
          entry.requesterName,
          entry.requesterEmail,
          entry.programId,
          entry.resourceId,
          entry.startsAt,
          entry.endsAt,
          JSON.stringify(entry.requirements),
          entry.outcome,
          entry.denialReason,
          entry.denialDetail,
          entry.bookingId,
        ],
      );
    },

    async ping() {
      await pool().query("SELECT 1");
    },
  };
  return store;
}
