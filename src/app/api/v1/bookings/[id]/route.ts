import { bookingJson, gate, problem } from "@/lib/api";
import { getStore } from "@/lib/data/store";

/** GET /api/v1/bookings/{id} */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const blocked = gate("booking");
  if (blocked) return blocked;

  const { id } = await params;
  const booking = await getStore().getBooking(id);
  if (!booking) return problem(404, "not_found", "No booking has that id.");
  return Response.json({ booking: bookingJson(booking) });
}
