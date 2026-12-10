"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { COOKIE_EMAIL, COOKIE_NAME, isEnabled } from "@/lib/config";
import { requestBooking } from "@/lib/services/bookings";
import { loadCatalog } from "@/lib/services/catalog";
import { formatDateTime, localDate, localTime, localToUtc, MINUTE, toIso } from "@/lib/time";

export type BookingFormState = null | {
  message: string;
  fieldErrors: Record<string, string>;
  alternatives: { benchId: string; date: string; startTime: string; label: string }[];
  /** The time is taken, and the same request can be sent for an admin decision. */
  canSubmitForAdjudication: boolean;
};

const REMEMBER_SECONDS = 180 * 24 * 60 * 60;

export async function submitBooking(_prev: BookingFormState, form: FormData): Promise<BookingFormState> {
  const fail = (message: string, fieldErrors: Record<string, string> = {}): BookingFormState => ({
    message,
    fieldErrors,
    alternatives: [],
    canSubmitForAdjudication: false,
  });
  if (!isEnabled("booking")) return fail("Booking is not switched on yet.");

  const text = (key: string) => String(form.get(key) ?? "");
  const catalog = await loadCatalog();
  const bench = catalog.resourceById.get(text("benchId"));
  const lab = bench ? catalog.labById.get(bench.labId) : undefined;
  if (!bench || !lab) return fail("Choose a bench.", { benchId: "Choose a bench." });

  // The form works in the lab's local time; everything after this is UTC.
  const start = localToUtc(text("date"), text("startTime"), lab.timezone);
  if (!start.ok) {
    const message =
      start.reason === "nonexistent"
        ? "That time is skipped by the daylight saving change in this lab. Pick another start."
        : start.reason === "ambiguous"
          ? "That time happens twice because of the daylight saving change in this lab. Pick another start."
          : "Choose a date and a start time.";
    return fail(message, { startsAt: message });
  }
  const minutes = Number(text("durationMinutes"));
  if (!Number.isFinite(minutes) || minutes <= 0) return fail("Choose a duration.", { startsAt: "Choose a duration." });

  const outcome = await requestBooking({
    benchId: bench.id,
    equipmentIds: form.getAll("equipmentIds").map(String),
    startsAt: toIso(start.ms),
    endsAt: toIso(start.ms + minutes * MINUTE),
    requesterName: text("requesterName"),
    requesterEmail: text("requesterEmail"),
    programId: text("programId"),
    purpose: text("purpose"),
    onConflict: text("onConflict") === "submit" ? "submit" : "deny",
  });

  if (!outcome.ok) {
    return {
      message: outcome.message,
      fieldErrors: outcome.fieldErrors,
      canSubmitForAdjudication: outcome.canSubmitForAdjudication,
      alternatives: outcome.alternatives.map((alt) => ({
        benchId: alt.benchId,
        date: localDate(alt.startsAt, lab.timezone),
        startTime: localTime(alt.startsAt, lab.timezone),
        label:
          alt.kind === "later"
            ? `${alt.benchName} at ${formatDateTime(alt.startsAt, lab.timezone)}`
            : `${alt.benchName} at the same time`,
      })),
    };
  }

  // Remember who is booking so "My bookings" and the next form are prefilled.
  const jar = await cookies();
  const options = { httpOnly: true, sameSite: "lax" as const, path: "/", maxAge: REMEMBER_SECONDS };
  jar.set(COOKIE_EMAIL, outcome.booking.requesterEmail, options);
  jar.set(COOKIE_NAME, outcome.booking.requesterName, options);

  redirect(`/bookings/${outcome.booking.id}?new=1`);
}
