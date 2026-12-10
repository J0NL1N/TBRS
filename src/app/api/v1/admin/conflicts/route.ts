import { adminFromRequest } from "@/lib/admin-auth";
import { bookingJson, gate, problem, programJson } from "@/lib/api";
import { loadConflictQueue } from "@/lib/services/admin";

/**
 * GET /api/v1/admin/conflicts
 * Requests waiting for a decision, soonest first, each with the confirmed
 * bookings it conflicts with. Headers: X-Admin-Key (when ADMIN_KEY is set).
 */
export async function GET(request: Request) {
  const blocked = gate("admin");
  if (blocked) return blocked;
  if (!adminFromRequest(request)) return problem(401, "unauthorized", "Send the admin key in the X-Admin-Key header.");

  const queue = await loadConflictQueue();
  return Response.json({
    requests: queue.map((item) => ({
      booking: bookingJson(item.detail.booking, { includeEmail: true }),
      labCode: item.detail.lab.code,
      program: item.detail.program ? programJson(item.detail.program) : null,
      conflicts: item.conflicts,
      competingRequests: item.competingRequests,
      expired: item.expired,
      priority: item.priority,
      reassignOptions: item.reassignOptions.map((b) => ({ id: b.id, name: b.name, operationalStatus: b.operationalStatus })),
    })),
  });
}
