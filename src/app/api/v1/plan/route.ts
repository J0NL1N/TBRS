import { gate, problem } from "@/lib/api";
import { getStore } from "@/lib/data/store";
import { daysBetween, overlappingPairs } from "@/lib/plan-layout";
import { loadCatalog } from "@/lib/services/catalog";
import { isDateString } from "@/lib/time";
import type { PlanEntry } from "@/lib/types";

/**
 * GET /api/v1/plan?from=YYYY-MM-DD&to=YYYY-MM-DD&lab=CODE&program=CODE
 * Strategic plan entries overlapping the inclusive date range (at most about
 * three years). `overlapsWith` lists other entries on the same bench whose
 * dates overlap.
 */
export async function GET(request: Request) {
  const blocked = gate("plan");
  if (blocked) return blocked;

  const url = new URL(request.url);
  const from = url.searchParams.get("from");
  const to = url.searchParams.get("to");
  if (!isDateString(from) || !isDateString(to) || to < from || daysBetween(from, to) > 3 * 366) {
    return problem(422, "invalid_request", "Give from and to as YYYY-MM-DD dates, at most three years apart.");
  }
  const catalog = await loadCatalog();
  const labCode = url.searchParams.get("lab");
  const lab = labCode ? catalog.labByCode.get(labCode) : undefined;
  if (labCode && !lab) return problem(404, "not_found", "No lab has that code.");
  const programCode = url.searchParams.get("program");
  const program = programCode ? catalog.programs.find((p) => p.code === programCode) : undefined;
  if (programCode && !program) return problem(404, "not_found", "No program has that code.");

  const entries = await getStore().listPlanEntries({ from, to, labId: lab?.id });
  const overlaps = new Map<string, string[]>();
  const byBench = new Map<string, PlanEntry[]>();
  for (const e of entries) byBench.set(e.resourceId, [...(byBench.get(e.resourceId) ?? []), e]);
  for (const list of byBench.values()) {
    for (const [a, b] of overlappingPairs(list)) {
      overlaps.set(a.id, [...(overlaps.get(a.id) ?? []), b.id]);
      overlaps.set(b.id, [...(overlaps.get(b.id) ?? []), a.id]);
    }
  }

  return Response.json({
    from,
    to,
    entries: entries
      .filter((e) => !program || e.programId === program.id)
      .map((e) => ({
        id: e.id,
        labCode: catalog.labById.get(e.labId)?.code ?? null,
        benchId: e.resourceId,
        benchName: catalog.resourceById.get(e.resourceId)?.name ?? null,
        programCode: catalog.programById.get(e.programId)?.code ?? null,
        effort: e.effort,
        startDate: e.startDate,
        endDate: e.endDate,
        status: e.status,
        notes: e.notes,
        overlapsWith: overlaps.get(e.id) ?? [],
        updatedAt: e.updatedAt,
        updatedBy: e.updatedBy,
      })),
  });
}
