import { adminFromRequest } from "@/lib/admin-auth";
import { gate, problem, readJson, resourceJson } from "@/lib/api";
import { updateOperationalStatus } from "@/lib/services/admin";
import { loadCatalog } from "@/lib/services/catalog";

/**
 * PATCH /api/v1/admin/benches/{id}
 * Body: { operationalStatus: "fmc" | "pmc" | "nmc", note? } (note required unless fmc)
 * Headers: X-Admin-Key (when ADMIN_KEY is set), X-Admin-Name (recorded).
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const blocked = gate("admin");
  if (blocked) return blocked;
  const admin = adminFromRequest(request);
  if (!admin) return problem(401, "unauthorized", "Send the admin key in the X-Admin-Key header.");

  const { id } = await params;
  const body = await readJson(request);
  if (!body) return problem(400, "invalid_json", "Send a JSON object.");
  const catalog = await loadCatalog();
  if (!catalog.resourceById.has(id)) return problem(404, "not_found", "No bench or equipment has that id.");

  const result = await updateOperationalStatus(id, body.operationalStatus, body.note, admin.name);
  if (!result.ok) return problem(422, "invalid_request", result.message);
  return Response.json({ bench: resourceJson(result.resource, catalog.labById.get(result.resource.labId)) });
}
