import { Breadcrumbs } from "@/components/Breadcrumbs";
import { requireAdmin } from "@/lib/admin-auth";
import { requireFeature } from "@/lib/config";
import { first, href, type SearchParams } from "@/lib/params";
import { loadCatalog } from "@/lib/services/catalog";
import { EFFORT_MAX, PLAN_NOTES_MAX } from "@/lib/services/plan";
import { PlanForm } from "../PlanForm";

export const metadata = { title: "Add plan entry" };

export default async function NewPlanEntryPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  requireFeature("plan");
  requireFeature("admin");
  const sp = await searchParams;
  const labCode = first(sp.lab);
  await requireAdmin(href("/calendar/plan/new", { lab: labCode }));
  const catalog = await loadCatalog();
  const lab = (labCode && catalog.labByCode.get(labCode)) || catalog.labs[0];

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Breadcrumbs items={[{ label: "Strategic plan", href: href("/calendar/plan", { lab: labCode }) }, { label: "Add entry" }]} />
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Add a plan entry</h1>
        <p className="mt-1 text-sm text-slate-600">
          One program effort on one bench for a date range, as agreed in the program meeting. For example: Software
          version 6.0 needs Bench 2 in NR SiAW COLL from March 1 to April 15.
        </p>
      </div>
      <PlanForm
        labs={catalog.labs.map((l) => ({ id: l.id, name: l.name }))}
        benches={catalog.benches.map((b) => ({ id: b.id, labId: b.labId, name: b.name, description: b.description }))}
        programs={catalog.activePrograms.map((p) => ({ id: p.id, name: p.name }))}
        entry={null}
        initialLabId={lab.id}
        limits={{ effort: EFFORT_MAX, notes: PLAN_NOTES_MAX }}
      />
    </div>
  );
}
