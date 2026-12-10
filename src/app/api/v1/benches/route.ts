import { resourceJson } from "@/lib/api";
import { loadCatalog } from "@/lib/services/catalog";

/** GET /api/v1/benches?lab=CODE&kind=bench|equipment */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const labCode = url.searchParams.get("lab");
  const kind = url.searchParams.get("kind") ?? "bench";
  const catalog = await loadCatalog();
  const lab = labCode ? catalog.labs.find((l) => l.code === labCode) : undefined;
  const benches = catalog.resources
    .filter((r) => r.kind === kind && (!labCode || r.labId === lab?.id))
    .map((r) => resourceJson(r, catalog.labById.get(r.labId)));
  return Response.json({ benches });
}
