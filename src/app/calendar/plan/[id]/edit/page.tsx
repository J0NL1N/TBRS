import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { requireAdmin } from "@/lib/admin-auth";
import { requireFeature } from "@/lib/config";
import { getStore } from "@/lib/data/store";
import { href } from "@/lib/params";
import { loadCatalog } from "@/lib/services/catalog";
import { EFFORT_MAX, PLAN_NOTES_MAX } from "@/lib/services/plan";
import { formatDateTime } from "@/lib/time";
import { deletePlan } from "../../actions";
import { PlanForm } from "../../PlanForm";

export const metadata = { title: "Edit plan entry" };

export default async function EditPlanEntryPage({ params }: { params: Promise<{ id: string }> }) {
  requireFeature("plan");
  requireFeature("admin");
  const { id } = await params;
  await requireAdmin(`/calendar/plan/${id}/edit`);
  const entry = await getStore().getPlanEntry(id);
  if (!entry) notFound();
  const catalog = await loadCatalog();
  const lab = catalog.labById.get(entry.labId)!;
  // Keep the entry's program selectable even if it has since been deactivated.
  const programs = catalog.programs.filter((p) => p.active || p.id === entry.programId);

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Breadcrumbs
        items={[{ label: "Strategic plan", href: href("/calendar/plan", { lab: lab.code }) }, { label: entry.effort }]}
      />
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Edit plan entry</h1>
        <p className="mt-1 text-sm text-slate-600">
          Added by {entry.createdBy}. Last changed {formatDateTime(entry.updatedAt, lab.timezone)} by {entry.updatedBy}.
        </p>
      </div>
      <PlanForm
        labs={catalog.labs.map((l) => ({ id: l.id, name: l.name }))}
        benches={catalog.benches.map((b) => ({ id: b.id, labId: b.labId, name: b.name, description: b.description }))}
        programs={programs.map((p) => ({ id: p.id, name: p.active ? p.name : `${p.name} (inactive)` }))}
        entry={entry}
        initialLabId={entry.labId}
        limits={{ effort: EFFORT_MAX, notes: PLAN_NOTES_MAX }}
      />
      <details className="card p-4 text-sm">
        <summary className="cursor-pointer font-medium text-rose-700">Remove this entry</summary>
        <form action={deletePlan} className="mt-3 flex flex-wrap items-center gap-3">
          <input type="hidden" name="entryId" value={entry.id} />
          <p className="text-slate-700">It disappears from the plan. The change is recorded in the audit log.</p>
          <button className="btn btn-danger">Yes, remove it</button>
        </form>
      </details>
    </div>
  );
}
