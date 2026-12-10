// Booking or request details, also used as the confirmation screen after
// booking. The requester's email is deliberately not shown here.
import type { ReactNode } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { BookingStateBadge } from "@/components/BookingState";
import { isEnabled, requireFeature } from "@/lib/config";
import { first, href, type SearchParams } from "@/lib/params";
import { findConflicts, getBookingDetail } from "@/lib/services/bookings";
import { formatDateTime, formatDuration, formatRange, localDate, MINUTE } from "@/lib/time";

export const metadata = { title: "Booking" };

export default async function BookingPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  requireFeature("booking");
  const { id } = await params;
  const isNew = first((await searchParams).new) === "1";
  const detail = await getBookingDetail(id);
  if (!detail) notFound();
  const { booking, lab, bench, equipment, program } = detail;
  const minutes = (Date.parse(booking.endsAt) - Date.parse(booking.startsAt)) / MINUTE;
  const when = formatRange(booking.startsAt, booking.endsAt, lab.timezone);
  const conflicts = booking.state === "pending" ? await findConflicts(booking) : [];

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      {isNew && booking.state === "confirmed" && (
        <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
          <p className="font-medium">Booked</p>
          <p className="mt-1">
            {bench?.name} in {lab.name} is yours for {when}.
          </p>
        </div>
      )}
      {isNew && booking.state === "pending" && (
        <div role="status" className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
          <p className="font-medium">Request submitted for adjudication</p>
          <p className="mt-1">
            {bench?.name} is already booked for part of that time. A lab admin will decide, using program priority.
            Until then this request holds nothing. Check its status under My bookings.
          </p>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">
          {bench?.name ?? "Booking"} <span className="font-normal text-slate-500">· {lab.name}</span>
        </h1>
        <BookingStateBadge state={booking.state} />
      </div>

      {booking.state === "declined" && (
        <Decision tone="bad" title="This request was declined">
          {booking.decisionNote}
        </Decision>
      )}
      {booking.state === "displaced" && (
        <Decision tone="bad" title="This booking was replaced by a higher-priority request">
          {booking.decisionNote}
          {booking.displacedById && (
            <>
              {" "}
              <Link href={`/bookings/${booking.displacedById}`} className="link">
                See the request that replaced it
              </Link>
              .
            </>
          )}
        </Decision>
      )}
      {booking.state === "confirmed" && booking.decidedAt && (
        <Decision tone="good" title="Approved by a lab admin">
          {booking.decisionNote}
        </Decision>
      )}

      <dl className="card divide-y divide-slate-100 text-sm">
        <Row label="When" value={when} />
        <Row label="Duration" value={formatDuration(minutes)} />
        <Row label="Bench" value={bench ? `${bench.name}${bench.description ? ` (${bench.description})` : ""}` : "–"} />
        {equipment.length > 0 && <Row label="Equipment" value={equipment.map((e) => e.name).join(", ")} />}
        <Row label={booking.state === "pending" ? "Requested by" : "Booked by"} value={booking.requesterName} />
        <Row label="Program" value={program?.name ?? "–"} />
        <Row label="Purpose" value={booking.purpose} />
        <Row label="Submitted" value={formatDateTime(booking.createdAt, lab.timezone)} />
        {booking.decidedAt && (
          <Row
            label="Decided"
            value={`${formatDateTime(booking.decidedAt, lab.timezone)}${booking.decidedBy ? ` by ${booking.decidedBy}` : ""}`}
          />
        )}
      </dl>

      {conflicts.length > 0 && (
        <section className="card p-4 text-sm">
          <h2 className="font-semibold">Conflicts with</h2>
          <ul className="mt-2 space-y-1 text-slate-700">
            {conflicts.map((c) => (
              <li key={c.bookingId}>
                {c.resourceNames.join(", ")}: {c.requesterName}, {c.programName},{" "}
                {formatRange(c.startsAt, c.endsAt, lab.timezone)}
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="flex flex-wrap gap-2">
        {isEnabled("myBookings") && (
          <Link href="/my-bookings" className="btn btn-secondary">
            My bookings
          </Link>
        )}
        {isEnabled("calendar") && (
          <Link
            href={href("/calendar", { lab: lab.code, date: localDate(booking.startsAt, lab.timezone) })}
            className="btn btn-secondary"
          >
            See it on the calendar
          </Link>
        )}
        <Link href="/book" className="btn btn-secondary">
          Book another
        </Link>
      </div>
    </div>
  );
}

function Decision({ tone, title, children }: { tone: "good" | "bad"; title: string; children: ReactNode }) {
  return (
    <div
      className={`rounded-lg border p-4 text-sm ${
        tone === "good" ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-rose-200 bg-rose-50 text-rose-900"
      }`}
    >
      <p className="font-medium">{title}</p>
      {children && <p className="mt-1">{children}</p>}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid grid-cols-[8rem_1fr] gap-4 px-4 py-2.5">
      <dt className="text-slate-500">{label}</dt>
      <dd className="font-medium whitespace-pre-line">{value}</dd>
    </div>
  );
}
