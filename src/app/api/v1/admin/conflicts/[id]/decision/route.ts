import { adminFromRequest } from "@/lib/admin-auth";
import { bookingJson, gate, problem, readJson } from "@/lib/api";
import { decideRequest } from "@/lib/services/admin";

const STATUS = { not_found: 404, not_pending: 409, invalid: 422, expired: 409, conflict: 409 } as const;

/**
 * POST /api/v1/admin/conflicts/{id}/decision
 * Body: { decision: "approve" | "reassign" | "decline", note, benchId? }
 * approve: confirm the request and replace the bookings it conflicts with.
 * reassign: confirm it on benchId (free, same lab) instead; replaces no one.
 * decline: turn it down. The note is shown to the people affected.
 * Headers: X-Admin-Key (when ADMIN_KEY is set), X-Admin-Name (recorded).
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const blocked = gate("admin");
  if (blocked) return blocked;
  const admin = adminFromRequest(request);
  if (!admin) return problem(401, "unauthorized", "Send the admin key in the X-Admin-Key header.");

  const { id } = await params;
  const body = await readJson(request);
  if (!body) return problem(400, "invalid_json", "Send a JSON object.");
  const result = await decideRequest(id, {
    decision: typeof body.decision === "string" ? body.decision : "",
    note: typeof body.note === "string" ? body.note : "",
    benchId: typeof body.benchId === "string" ? body.benchId : undefined,
    actor: admin.name,
  });
  if (!result.ok) return problem(STATUS[result.code], result.code, result.message);
  return Response.json({
    outcome: result.kind,
    booking: bookingJson(result.booking, { includeEmail: true }),
    displaced: result.displaced.map((d) => bookingJson(d.booking, { includeEmail: true })),
  });
}
