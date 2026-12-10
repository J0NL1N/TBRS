import { gate, problem } from "@/lib/api";
import { getStore } from "@/lib/data/store";
import { loadCatalog } from "@/lib/services/catalog";
import { DAY, toIso } from "@/lib/time";

/** GET /api/v1/calendar?from=ISO&to=ISO&lab=CODE (half-open, max 31 days) */
export async function GET(request: Request) {
  const blocked = gate("calendar");
  if (blocked) return blocked;

  const url = new URL(request.url);
  const from = Date.parse(url.searchParams.get("from") ?? "");
  const to = Date.parse(url.searchParams.get("to") ?? "");
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from || to - from > 31 * DAY) {
    return problem(422, "invalid_request", "Give from and to as ISO 8601 timestamps, at most 31 days apart.");
  }
  const catalog = await loadCatalog();
  const labCode = url.searchParams.get("lab");
  const lab = labCode ? catalog.labs.find((l) => l.code === labCode) : undefined;
  if (labCode && !lab) return problem(404, "not_found", "No lab has that code.");

  const allocations = await getStore().listAllocations({ from: toIso(from), to: toIso(to), labId: lab?.id });
  return Response.json({
    from: toIso(from),
    to: toIso(to),
    entries: allocations.map((a) => ({
      bookingId: a.bookingId,
      resourceId: a.resourceId,
      labId: a.labId,
      labTimezone: catalog.labById.get(a.labId)?.timezone ?? null,
      startsAt: a.startsAt,
      endsAt: a.endsAt,
      requesterName: a.requesterName,
      programCode: a.programCode,
      purpose: a.purpose,
    })),
  });
}
