// Increment 6: conflict adjudication. Requests that conflict with a confirmed
// booking wait here until a lab admin approves (replacing the existing
// booking), reassigns them to a free bench, or declines them.
import Link from "next/link";
import { AdminHeader, Notice } from "@/components/AdminHeader";
import { StatusDot } from "@/components/Status";
import { requireAdmin } from "@/lib/admin-auth";
import { requireFeature } from "@/lib/config";
import { first, type SearchParams } from "@/lib/params";
import { DECISION_NOTE_MAX, loadConflictQueue, loadRecentDecisions, type QueueItem } from "@/lib/services/admin";
import { formatDateTime, formatRange } from "@/lib/time";
import type { Booking } from "@/lib/types";
import { decide } from "./actions";

export const metadata = { title: "Admin · Conflict requests" };

const DONE: Record<string, string> = {
  approved: "Request approved. It now holds the bench.",
  reassigned: "Request approved on the other bench.",
  declined: "Request declined.",
};

const ERRORS: Record<string, string> = {
  not_found: "That request does not exist.",
  not_pending: "That request was already decided or withdrawn.",
  invalid: "Add a short reason, and for a reassignment choose a free bench in the same lab.",
  expired: "That request's start time has passed, so it can only be declined.",
  conflict: "Something changed while you were deciding: the bench or equipment is now booked. Review the request again.",
};

export default async function AdminConflictsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  requireFeature("admin");
  const admin = await requireAdmin("/admin");
  const sp = await searchParams;
  const [queue, decisions] = await Promise.all([loadConflictQueue(), loadRecentDecisions(15)]);
  const done = DONE[first(sp.done) ?? ""];
  const displaced = Number(first(sp.displaced) ?? 0);
  const error = ERRORS[first(sp.error) ?? ""];
  const focus = first(sp.id);

  return (
    <div className="space-y-6">
      <AdminHeader current="conflicts" admin={admin} waiting={queue.length} />

      {done && (
        <Notice tone="good">
          {done}
          {displaced > 0 &&
            ` ${displaced === 1 ? "One booking was" : `${displaced} bookings were`} replaced; the requester sees your reason under My bookings.`}{" "}
          {focus && (
            <Link href={`/bookings/${focus}`} className="link">
              Open the booking
            </Link>
          )}
        </Notice>
      )}
      {error && <Notice tone="bad">{error}</Notice>}

      <section className="space-y-3">
        <div>
          <h2 className="text-base font-semibold">Waiting for a decision</h2>
          <p className="mt-0.5 text-sm text-slate-600">
            Soonest first. Program priority is a guide; your reason is shown to the requester and to anyone whose
            booking is replaced.
          </p>
        </div>
        {queue.length === 0 ? (
          <p className="card p-4 text-sm text-slate-600">No conflict requests are waiting.</p>
        ) : (
          queue.map((item) => <RequestCard key={item.detail.booking.id} item={item} />)
        )}
      </section>

      <section className="space-y-2">
        <h2 className="text-base font-semibold">Recent decisions</h2>
        {decisions.length === 0 ? (
          <p className="card p-4 text-sm text-slate-600">No decisions yet.</p>
        ) : (
          <div className="card overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-xs text-slate-500">
                <tr className="border-b border-slate-100">
                  <th className="px-4 py-2 font-medium">Decided</th>
                  <th className="px-4 py-2 font-medium">Booking</th>
                  <th className="px-4 py-2 font-medium">Outcome</th>
                  <th className="px-4 py-2 font-medium">Reason</th>
                </tr>
              </thead>
              <tbody>
                {decisions.map(({ booking, lab, bench, program }) => (
                  <tr key={booking.id} className="border-b border-slate-100 align-top last:border-0">
                    <td className="px-4 py-2 whitespace-nowrap text-slate-600">
                      {formatDateTime(booking.decidedAt!, lab.timezone)}
                      <span className="block text-xs">{booking.decidedBy}</span>
                    </td>
                    <td className="px-4 py-2">
                      <Link href={`/bookings/${booking.id}`} className="link font-medium text-slate-900">
                        {bench?.name ?? "Bench"} · {lab.name}
                      </Link>
                      <span className="block text-xs text-slate-600">
                        {booking.requesterName}, {program?.name} · {formatRange(booking.startsAt, booking.endsAt, lab.timezone)}
                      </span>
                    </td>
                    <td className="px-4 py-2">
                      <DecisionOutcome booking={booking} />
                    </td>
                    <td className="px-4 py-2 text-slate-700">{booking.decisionNote}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

/**
 * What the decision was. A booking keeps changing after it (an approved
 * request can later be cancelled), so the state alone would hide the decision.
 */
function DecisionOutcome({ booking }: { booking: Booking }) {
  const [label, className, later] =
    booking.state === "declined"
      ? ["Declined", "bg-rose-100 text-rose-800", null]
      : booking.state === "displaced"
        ? ["Replaced", "bg-rose-100 text-rose-800", "by an approved request"]
        : booking.state === "cancelled"
          ? ["Approved", "bg-emerald-100 text-emerald-800", "later cancelled"]
          : ["Approved", "bg-emerald-100 text-emerald-800", null];
  return (
    <>
      <span className={`badge ${className}`}>{label}</span>
      {later && <span className="mt-0.5 block text-xs text-slate-500">{later}</span>}
    </>
  );
}

const PRIORITY_HINT: Record<NonNullable<QueueItem["priority"]>, string> = {
  request: "The request's program has higher priority than the booking it conflicts with.",
  existing: "The existing booking's program has higher priority than the request.",
  equal: "Both programs have the same priority.",
};

function RequestCard({ item }: { item: QueueItem }) {
  const { detail, conflicts, competingRequests, expired, reassignOptions, priority } = item;
  const { booking, lab, bench, equipment, program } = detail;
  const when = formatRange(booking.startsAt, booking.endsAt, lab.timezone);

  return (
    <article id={`r-${booking.id}`} className="card overflow-hidden">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 px-4 py-3">
        <div>
          <h3 className="flex flex-wrap items-center gap-2 font-semibold">
            {bench && <StatusDot status={bench.operationalStatus} />}
            {bench?.name ?? "Bench"} · {lab.name}
            {expired && <span className="badge bg-slate-200 text-slate-700">Start time passed</span>}
            {competingRequests > 0 && (
              <span className="badge bg-amber-100 text-amber-900">
                {competingRequests} other {competingRequests === 1 ? "request" : "requests"} for this time
              </span>
            )}
          </h3>
          <p className="mt-0.5 text-sm text-slate-700">{when}</p>
          {equipment.length > 0 && <p className="text-xs text-slate-500">With {equipment.map((e) => e.name).join(", ")}</p>}
        </div>
        <p className="text-right text-xs text-slate-500">
          Submitted {formatDateTime(booking.createdAt, lab.timezone)}
        </p>
      </header>

      <div className="grid gap-4 px-4 py-3 text-sm md:grid-cols-2">
        <div>
          <h4 className="text-xs font-medium text-slate-500">Request</h4>
          <p className="mt-1 font-medium">
            {booking.requesterName}{" "}
            <span className="font-normal text-slate-500">
              ·{" "}
              <a href={`mailto:${booking.requesterEmail}`} className="link">
                {booking.requesterEmail}
              </a>
            </span>
          </p>
          <p className="mt-1">
            <ProgramLabel name={program?.name ?? "Unknown program"} priority={program?.priority} />
          </p>
          <p className="mt-2 whitespace-pre-line text-slate-700">{booking.purpose}</p>
        </div>
        <div>
          <h4 className="text-xs font-medium text-slate-500">
            Conflicts with {conflicts.length === 1 ? "this booking" : `these ${conflicts.length} bookings`}
          </h4>
          {conflicts.length === 0 ? (
            <p className="mt-1 text-slate-600">Nothing any more: the time is free now, so approving displaces no one.</p>
          ) : (
            <ul className="mt-1 space-y-2">
              {conflicts.map((c) => (
                <li key={c.bookingId}>
                  <p className="font-medium">
                    <Link href={`/bookings/${c.bookingId}`} className="link text-slate-900">
                      {c.requesterName}
                    </Link>{" "}
                    <span className="font-normal text-slate-600">on {c.resourceNames.join(", ")}</span>
                  </p>
                  <p>
                    <ProgramLabel name={c.programName} priority={c.programPriority} />
                  </p>
                  <p className="text-xs text-slate-600">{formatRange(c.startsAt, c.endsAt, lab.timezone)}</p>
                  <p className="mt-0.5 text-xs whitespace-pre-line text-slate-600">{c.purpose}</p>
                </li>
              ))}
            </ul>
          )}
          {priority && <p className="mt-2 rounded-md bg-slate-50 px-2 py-1 text-xs text-slate-700">{PRIORITY_HINT[priority]}</p>}
        </div>
      </div>

      <form action={decide} className="space-y-3 border-t border-slate-200 bg-slate-50/60 px-4 py-3">
        <input type="hidden" name="bookingId" value={booking.id} />
        <div>
          <label htmlFor={`note-${booking.id}`} className="label">
            Reason for your decision <span className="text-rose-600" aria-hidden>*</span>
          </label>
          <textarea
            id={`note-${booking.id}`}
            name="note"
            required
            minLength={3}
            maxLength={DECISION_NOTE_MAX}
            rows={2}
            placeholder="Shown to the requester, and to anyone whose booking is replaced."
            className="input"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!expired && (
            <button name="decision" value="approve" className="btn btn-primary">
              {conflicts.length > 0
                ? `Approve and replace ${conflicts.length === 1 ? "the existing booking" : `${conflicts.length} bookings`}`
                : "Approve"}
            </button>
          )}
          {!expired && reassignOptions.length > 0 && (
            <span className="inline-flex items-center gap-1.5">
              <label htmlFor={`bench-${booking.id}`} className="sr-only">
                Free bench to reassign to
              </label>
              <select id={`bench-${booking.id}`} name="benchId" className="input w-auto py-1">
                {reassignOptions.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                    {b.operationalStatus !== "fmc" ? ` (${b.operationalStatus.toUpperCase()})` : ""}
                  </option>
                ))}
              </select>
              <button name="decision" value="reassign" className="btn btn-secondary">
                Approve on this free bench
              </button>
            </span>
          )}
          <button name="decision" value="decline" className="btn btn-danger">
            Decline
          </button>
        </div>
        {!expired && reassignOptions.length === 0 && (
          <p className="text-xs text-slate-500">No other bench in {lab.name} is free for the whole time.</p>
        )}
      </form>
    </article>
  );
}

function ProgramLabel({ name, priority }: { name: string; priority?: number }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="font-medium">{name}</span>
      {priority !== undefined && <span className="badge bg-indigo-50 text-indigo-800">Priority {priority}</span>}
    </span>
  );
}

