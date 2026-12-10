import { bookingJson, gate, problem, readJson } from "@/lib/api";
import { cancelBooking } from "@/lib/services/bookings";

const STATUS = { not_found: 404, not_owner: 403, not_active: 409, already_ended: 409 } as const;

/**
 * POST /api/v1/bookings/{id}/cancel   Body: { email } (must match the booking)
 * Cancels a confirmed booking, or withdraws a request waiting for a decision.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const blocked = gate("myBookings");
  if (blocked) return blocked;

  const { id } = await params;
  const body = await readJson(request);
  const result = await cancelBooking(id, typeof body?.email === "string" ? body.email : "");
  if (!result.ok) return problem(STATUS[result.code], result.code, result.message);
  return Response.json({ booking: bookingJson(result.booking, { includeEmail: true }), withdrawn: result.withdrawn });
}
