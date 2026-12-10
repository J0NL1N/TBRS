"use server";

import { cookies } from "next/headers";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { COOKIE_EMAIL, COOKIE_NAME, isEnabled } from "@/lib/config";
import { cancelBooking, isValidEmail, normalizeEmail } from "@/lib/services/bookings";

const REMEMBER_SECONDS = 180 * 24 * 60 * 60;

/** Until AD sign-in, "who you are" is the email you type, kept in a cookie. */
export async function lookUpEmail(form: FormData): Promise<void> {
  if (!isEnabled("myBookings")) redirect("/");
  const email = normalizeEmail(form.get("email"));
  if (!isValidEmail(email)) redirect("/my-bookings?notice=bad_email");
  (await cookies()).set(COOKIE_EMAIL, email, {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: REMEMBER_SECONDS,
  });
  redirect("/my-bookings");
}

export async function forgetEmail(): Promise<void> {
  const jar = await cookies();
  jar.delete(COOKIE_EMAIL);
  jar.delete(COOKIE_NAME);
  redirect("/my-bookings");
}

export async function cancelMyBooking(form: FormData): Promise<void> {
  if (!isEnabled("myBookings")) redirect("/");
  const email = (await cookies()).get(COOKIE_EMAIL)?.value;
  if (!email) redirect("/my-bookings");
  const result = await cancelBooking(String(form.get("bookingId") ?? ""), email);
  // Re-render the root layout too: a withdrawn request leaves the admin count.
  if (result.ok) refresh();
  redirect(`/my-bookings?notice=${result.ok ? (result.withdrawn ? "withdrawn" : "cancelled") : result.code}`);
}
