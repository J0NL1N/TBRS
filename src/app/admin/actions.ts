"use server";

// Admin form actions. Each checks the feature and the admin session, calls a
// service, and redirects back with a short notice code.
// refresh() makes the client re-render the root layout too, so the pending
// count in the nav is current after a decision.
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/admin-auth";
import { isEnabled } from "@/lib/config";
import { href } from "@/lib/params";
import {
  addProgram,
  decideRequest,
  moveProgram,
  renameProgram,
  setProgramActive,
  updateOperationalStatus,
} from "@/lib/services/admin";

const text = (form: FormData, key: string) => String(form.get(key) ?? "");

async function admin(returnTo: string) {
  if (!isEnabled("admin")) redirect("/");
  return requireAdmin(returnTo);
}

export async function decide(form: FormData): Promise<void> {
  const { name } = await admin("/admin");
  const id = text(form, "bookingId");
  const result = await decideRequest(id, {
    decision: text(form, "decision"),
    note: text(form, "note"),
    benchId: text(form, "benchId") || undefined,
    actor: name,
  });
  if (!result.ok) redirect(href("/admin", { error: result.code, id }));
  refresh();
  redirect(href("/admin", { done: result.kind, id, displaced: result.displaced.length || undefined }));
}

export async function saveStatus(form: FormData): Promise<void> {
  const lab = text(form, "lab") || undefined;
  const { name } = await admin(href("/admin/benches", { lab }));
  const resourceId = text(form, "resourceId");
  const result = await updateOperationalStatus(resourceId, text(form, "status"), text(form, "note"), name);
  const params = result.ok
    ? { lab, saved: resourceId }
    : { lab, error: result.message, bench: resourceId };
  redirect(`${href("/admin/benches", params)}#b-${resourceId}`);
}

async function programResult(result: { ok: true } | { ok: false; message: string }, done: string) {
  redirect(href("/admin/programs", result.ok ? { done } : { error: result.message }));
}

export async function createProgram(form: FormData): Promise<void> {
  const { name } = await admin("/admin/programs");
  await programResult(await addProgram(text(form, "code"), text(form, "name"), name), "added");
}

export async function changeProgramName(form: FormData): Promise<void> {
  const { name } = await admin("/admin/programs");
  await programResult(await renameProgram(text(form, "programId"), text(form, "name"), name), "renamed");
}

export async function toggleProgram(form: FormData): Promise<void> {
  const { name } = await admin("/admin/programs");
  const active = text(form, "active") === "true";
  await programResult(
    await setProgramActive(text(form, "programId"), active, name),
    active ? "activated" : "deactivated",
  );
}

export async function reorderProgram(form: FormData): Promise<void> {
  const { name } = await admin("/admin/programs");
  const direction = text(form, "direction") === "up" ? "up" : "down";
  await programResult(await moveProgram(text(form, "programId"), direction, name), "moved");
}
