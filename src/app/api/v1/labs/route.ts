import { labJson, programJson } from "@/lib/api";
import { loadCatalog } from "@/lib/services/catalog";

/** GET /api/v1/labs  Labs, plus every program in priority order (1 is highest). */
export async function GET() {
  const catalog = await loadCatalog();
  return Response.json({ labs: catalog.labs.map(labJson), programs: catalog.programs.map(programJson) });
}
