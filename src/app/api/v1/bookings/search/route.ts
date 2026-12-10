import { bookingJson, gate, problem, readJson } from "@/lib/api";
import { getBookingsForEmail, isValidEmail, normalizeEmail } from "@/lib/services/bookings";

/**
 * POST /api/v1/bookings/search   Body: { email }
 * A POST so the email travels in the body, not in URLs and access logs.
 */
export async function POST(request: Request) {
  const blocked = gate("myBookings");
  if (blocked) return blocked;

  const body = await readJson(request);
  const email = normalizeEmail(body?.email);
  if (!isValidEmail(email)) return problem(422, "invalid_request", "Send a valid email.");

  const details = await getBookingsForEmail(email);
  return Response.json({ bookings: details.map((d) => bookingJson(d.booking, { includeEmail: true })) });
}
