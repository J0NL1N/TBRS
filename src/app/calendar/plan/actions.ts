"use server";

import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/admin-auth";
import { isEnabled } from "@/lib/config";
import { href } from "@/lib/params";
import { monthOf } from "@/lib/plan-layout";
import { loadCatalog } from "@/lib/services/catalog";
import { removePlanEntry, savePlanEntry, type PlanField } from "@/lib/services/plan";
import { getStore } from "@/lib/data/store";

export type PlanFormState = null | { message: string; fieldErrors: Partial<Record<PlanField, string>> };

const text = (form: FormData, key: string) => String(form.get(key) ?? "");

export async function savePlan(_prev: PlanFormState, form: FormData): Promise<PlanFormState> {
  if (!isEnabled("plan") || !isEnabled("admin")) redirect("/");
  const id = text(form, "entryId") || null;
  const admin = await requireAdmin(id ? `/calendar/plan/${id}/edit` : "/calendar/plan/new");
  const result = await savePlanEntry(
    id,
    {
      resourceId: text(form, "resourceId"),
      programId: text(form, "programId"),
      effort: text(form, "effort"),
      startDate: text(form, "startDate"),
      endDate: text(form, "endDate"),
      status: text(form, "status"),
      notes: text(form, "notes"),
    },
    admin.name,
  );
  if (!result.ok) return { message: result.message, fieldErrors: result.fieldErrors };
  const catalog = await loadCatalog();
  redirect(
    href("/calendar/plan", {
      lab: catalog.labById.get(result.entry.labId)?.code,
      from: monthOf(result.entry.startDate),
      saved: result.entry.id,
    }),
  );
}

export async function deletePlan(form: FormData): Promise<void> {
  if (!isEnabled("plan") || !isEnabled("admin")) redirect("/");
  const id = text(form, "entryId");
  const admin = await requireAdmin(`/calendar/plan/${id}/edit`);
  const entry = await getStore().getPlanEntry(id);
  await removePlanEntry(id, admin.name);
  const catalog = await loadCatalog();
  redirect(href("/calendar/plan", { lab: entry ? catalog.labById.get(entry.labId)?.code : undefined, removed: "1" }));
}
