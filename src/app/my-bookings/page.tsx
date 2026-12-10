// Increment 5: look up your bookings by email, and cancel them. From stage 6
// it also lists requests waiting for an admin decision, which can be
// withdrawn, and shows the reason when one is declined or replaced.
import Link from "next/link";
import { cookies } from "next/headers";
import { BookingStateBadge } from "@/components/BookingState";
import { COOKIE_EMAIL, requireFeature } from "@/lib/config";
import { first, type SearchParams } from "@/lib/params";
import { getBookingsForEmail, type BookingDetail } from "@/lib/services/bookings";
import { formatRange } from "@/lib/time";
import { cancelMyBooking, forgetEmail, lookUpEmail } from "./actions";

export const metadata = { title: "My bookings" };

const NOTICES: Record<string, { tone: "good" | "bad"; text: string }> = {
  cancelled: { tone: "good", text: "Booking cancelled. The bench is free for others again." },
  withdrawn: { tone: "good", text: "Request withdrawn." },
  bad_email: { tone: "bad", text: "Enter a valid email address." },
  not_found: { tone: "bad", text: "That booking does not exist." },
  not_owner: { tone: "bad", text: "That booking was made with a different email." },
  not_active: { tone: "bad", text: "That booking is no longer active, so there is nothing to cancel." },
  already_ended: { tone: "bad", text: "That booking has already ended, so it cannot be cancelled." },
};

export default async function MyBookingsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  requireFeature("myBookings");
  const notice = NOTICES[first((await searchParams).notice) ?? ""];
  const email = (await cookies()).get(COOKIE_EMAIL)?.value;

  const all = email ? await getBookingsForEmail(email) : [];
  const now = Date.now();
  const live = (d: BookingDetail) => Date.parse(d.booking.endsAt) > now;
  const waiting = all.filter((d) => d.booking.state === "pending" && live(d));
  const upcoming = all.filter((d) => d.booking.state === "confirmed" && live(d));
  const past = all.filter((d) => !waiting.includes(d) && !upcoming.includes(d)).reverse();

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">My bookings</h1>
        <p className="mt-1 text-sm text-slate-600">
          {email ? (
            <>
              Bookings and requests made with <span className="font-medium text-slate-900">{email}</span>.
            </>
          ) : (
            "Enter the email you booked with to see and cancel your bookings."
          )}
        </p>
      </div>

      {notice && (
        <div
          role="status"
          className={`rounded-lg border p-3 text-sm ${
            notice.tone === "good"
              ? "border-emerald-200 bg-emerald-50 text-emerald-900"
              : "border-rose-200 bg-rose-50 text-rose-900"
          }`}
        >
          {notice.text}
        </div>
      )}

      {!email ? (
        <form action={lookUpEmail} className="card flex flex-wrap items-end gap-3 p-4">
          <div className="min-w-64 flex-1">
            <label htmlFor="email" className="label">
              Email
            </label>
            <input id="email" name="email" type="email" required autoComplete="email" className="input" />
          </div>
          <button className="btn btn-primary">Show my bookings</button>
        </form>
      ) : (
        <>
          {waiting.length > 0 && (
            <section>
              <h2 className="text-base font-semibold">Waiting for a decision</h2>
              <p className="mt-0.5 text-sm text-slate-600">
                These conflict with an existing booking. A lab admin decides, using program priority.
              </p>
              <ul className="card mt-2 divide-y divide-slate-100">
                {waiting.map((d) => (
                  <BookingRow key={d.booking.id} detail={d} action="withdraw" />
                ))}
              </ul>
            </section>
          )}

          <section>
            <h2 className="text-base font-semibold">Upcoming</h2>
            {upcoming.length === 0 ? (
              <p className="card mt-2 p-4 text-sm text-slate-600">
                Nothing booked.{" "}
                <Link href="/book" className="link">
                  Book a bench
                </Link>
                .
              </p>
            ) : (
              <ul className="card mt-2 divide-y divide-slate-100">
                {upcoming.map((d) => (
                  <BookingRow key={d.booking.id} detail={d} action="cancel" />
                ))}
              </ul>
            )}
          </section>

          {past.length > 0 && (
            <section>
              <h2 className="text-base font-semibold">Past, cancelled and declined</h2>
              <ul className="card mt-2 divide-y divide-slate-100">
                {past.map((d) => (
                  <BookingRow key={d.booking.id} detail={d} />
                ))}
              </ul>
            </section>
          )}

          <form action={forgetEmail}>
            <button className="link text-sm">Use a different email</button>
          </form>
        </>
      )}
    </div>
  );
}

function BookingRow({ detail, action }: { detail: BookingDetail; action?: "cancel" | "withdraw" }) {
  const { booking, lab, bench, equipment, program } = detail;
  const showState = booking.state !== "confirmed" || !!booking.decidedAt;
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
      <div className="min-w-0 flex-1 text-sm">
        <p className="font-medium">
          <Link href={`/bookings/${booking.id}`} className="link text-slate-900">
            {bench?.name ?? "Bench"} · {lab.name}
          </Link>
          {showState && <BookingStateBadge state={booking.state} className="ml-2" />}
        </p>
        <p className="mt-0.5 text-slate-600">{formatRange(booking.startsAt, booking.endsAt, lab.timezone)}</p>
        <p className="mt-0.5 truncate text-xs text-slate-500">
          {program?.name}
          {equipment.length > 0 && ` · with ${equipment.map((e) => e.name).join(", ")}`} · {booking.purpose}
        </p>
        {booking.decisionNote && (booking.state === "declined" || booking.state === "displaced") && (
          <p className="mt-1 text-xs text-rose-800">
            {booking.state === "displaced" ? "Replaced by a higher-priority request" : "Declined"}: {booking.decisionNote}
          </p>
        )}
      </div>
      {action && (
        <details className="relative text-sm">
          <summary className="btn btn-secondary cursor-pointer list-none">{action === "withdraw" ? "Withdraw" : "Cancel"}</summary>
          <form
            action={cancelMyBooking}
            className="absolute right-0 z-30 mt-1 w-56 rounded-md border border-slate-200 bg-white p-3 shadow-lg"
          >
            <input type="hidden" name="bookingId" value={booking.id} />
            <p className="text-slate-700">
              {action === "withdraw" ? "Withdraw this request?" : "Cancel this booking and free the bench?"}
            </p>
            <button className="btn btn-danger mt-2 w-full">{action === "withdraw" ? "Yes, withdraw it" : "Yes, cancel it"}</button>
          </form>
        </details>
      )}
    </li>
  );
}
