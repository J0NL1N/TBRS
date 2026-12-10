import { gate, problem } from "@/lib/api";
import { getStore } from "@/lib/data/store";
import { freeIntervals } from "@/lib/intervals";
import { loadCatalog } from "@/lib/services/catalog";
import { DAY, toIso } from "@/lib/time";

/** GET /api/v1/benches/{id}/availability?from=ISO&to=ISO (half-open, max 31 days) */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const blocked = gate("availability");
  if (blocked) return blocked;

  const { id } = await params;
  const catalog = await loadCatalog();
  const bench = catalog.resourceById.get(id);
  if (!bench) return problem(404, "not_found", "No bench or equipment has that id.");

  const url = new URL(request.url);
  const from = Date.parse(url.searchParams.get("from") ?? "");
  const to = Date.parse(url.searchParams.get("to") ?? "");
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from || to - from > 31 * DAY) {
    return problem(422, "invalid_request", "Give from and to as ISO 8601 timestamps, at most 31 days apart.");
  }

  const allocations = await getStore().listAllocations({ from: toIso(from), to: toIso(to), resourceIds: [id] });
  const busy = allocations.map((a) => ({ start: Date.parse(a.startsAt), end: Date.parse(a.endsAt) }));
  const lab = catalog.labById.get(bench.labId);
  return Response.json({
    benchId: id,
    labTimezone: lab?.timezone ?? null,
    from: toIso(from),
    to: toIso(to),
    busy: allocations.map((a) => ({ startsAt: a.startsAt, endsAt: a.endsAt, bookingId: a.bookingId })),
    free: freeIntervals({ start: from, end: to }, busy).map((i) => ({ startsAt: toIso(i.start), endsAt: toIso(i.end) })),
  });
}
