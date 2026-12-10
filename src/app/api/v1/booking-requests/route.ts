import { bookingJson, gate, problem, readJson } from "@/lib/api";
import { requestBooking } from "@/lib/services/bookings";
import { loadCatalog } from "@/lib/services/catalog";

/**
 * POST /api/v1/booking-requests
 * Body: { benchId, equipmentIds?, startsAt, endsAt, requesterName, requesterEmail,
 *         programId | programCode, purpose, onConflict?: "deny" | "submit" }
 * 201 with the booking when the time is free.
 * 202 with a pending request when the time is taken and onConflict is "submit"
 *     (from rollout stage 6): a lab admin decides it.
 * 409 for a capacity or policy denial, with alternatives and, for a conflict,
 *     canSubmitForAdjudication. 422 for a malformed request.
 * Every outcome is written to the request log.
 */
export async function POST(request: Request) {
  const blocked = gate("booking");
  if (blocked) return blocked;

  const body = await readJson(request);
  if (!body) return problem(400, "invalid_json", "Send a JSON object.");

  const text = (key: string) => (typeof body[key] === "string" ? (body[key] as string) : "");
  let programId = text("programId");
  if (!programId && text("programCode")) {
    const catalog = await loadCatalog();
    programId = catalog.programs.find((p) => p.code === text("programCode"))?.id ?? "";
  }

  const outcome = await requestBooking({
    benchId: text("benchId"),
    equipmentIds: Array.isArray(body.equipmentIds) ? body.equipmentIds.map(String) : [],
    startsAt: text("startsAt"),
    endsAt: text("endsAt"),
    requesterName: text("requesterName"),
    requesterEmail: text("requesterEmail"),
    programId,
    purpose: text("purpose"),
    onConflict: text("onConflict") === "submit" ? "submit" : "deny",
  });

  if (outcome.ok) {
    const pending = outcome.booking.state === "pending";
    return Response.json(
      { booking: bookingJson(outcome.booking, { includeEmail: true }), pending },
      { status: pending ? 202 : 201 },
    );
  }
  const status = outcome.reason === "invalid_request" ? 422 : 409;
  return problem(status, outcome.reason, outcome.message, {
    fieldErrors: outcome.fieldErrors,
    alternatives: outcome.alternatives,
    canSubmitForAdjudication: outcome.canSubmitForAdjudication,
  });
}
