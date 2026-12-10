// Set each bench's operational status (FMC, PMC, NMC) and what is wrong.
import Link from "next/link";
import { AdminHeader, Notice } from "@/components/AdminHeader";
import { StatusLegend, StatusTag } from "@/components/Status";
import { requireAdmin } from "@/lib/admin-auth";
import { requireFeature } from "@/lib/config";
import { first, href, type SearchParams } from "@/lib/params";
import { pendingCount } from "@/lib/services/admin";
import { loadCatalog, statusCounts } from "@/lib/services/catalog";
import { formatDateTime } from "@/lib/time";
import { OPERATIONAL_STATUSES } from "@/lib/types";
import { saveStatus } from "../actions";

export const metadata = { title: "Admin · Bench status" };

export default async function AdminBenchesPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  requireFeature("admin");
  const sp = await searchParams;
  const labCode = first(sp.lab);
  const admin = await requireAdmin(href("/admin/benches", { lab: labCode }));
  const catalog = await loadCatalog();
  const waiting = await pendingCount();
  const labs = catalog.labs.filter((l) => !labCode || l.code === labCode);
  const saved = first(sp.saved);
  const error = first(sp.error);
  const errorBench = first(sp.bench);

  return (
    <div className="space-y-6">
      <AdminHeader current="benches" admin={admin} waiting={waiting} />

      {saved && <Notice tone="good">Saved {catalog.resourceById.get(saved)?.name ?? "the bench"}.</Notice>}
      {error && (
        <Notice tone="bad">
          {catalog.resourceById.get(errorBench ?? "")?.name ?? "Bench"}: {error}
        </Notice>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav className="flex flex-wrap gap-1.5" aria-label="Filter by lab">
          <Pill label="All labs" active={!labCode} to="/admin/benches" />
          {catalog.labs.map((l) => (
            <Pill key={l.id} label={l.name} active={labCode === l.code} to={href("/admin/benches", { lab: l.code })} />
          ))}
        </nav>
        <StatusLegend counts={statusCounts(catalog.resources.filter((r) => labs.some((l) => l.id === r.labId)))} />
      </div>
      <p className="text-sm text-slate-600">
        Everyone sees a bench&apos;s status on the Labs pages and in the booking form. Say what is wrong when a bench is
        not fully capable; benches that are not mission capable can still be booked, with a warning.
      </p>

      {labs.map((lab) => {
        const rows = catalog.resources.filter((r) => r.labId === lab.id);
        return (
          <section key={lab.id} className="card overflow-hidden">
            <header className="border-b border-slate-200 px-4 py-3">
              <h2 className="text-base font-semibold">
                <Link href={`/labs/${encodeURIComponent(lab.code)}`} className="link text-slate-900">
                  {lab.name}
                </Link>
              </h2>
            </header>
            <ul className="divide-y divide-slate-100">
              {rows.map((r) => (
                <li
                  key={r.id}
                  id={`b-${r.id}`}
                  className={`grid gap-3 px-4 py-3 text-sm md:grid-cols-[12rem_1fr] ${saved === r.id ? "bg-emerald-50/60" : errorBench === r.id ? "bg-rose-50/60" : ""}`}
                >
                  <div>
                    <p className="font-medium">
                      {r.kind === "bench" ? (
                        <Link href={`/benches/${r.id}`} className="link text-slate-900">
                          {r.name}
                        </Link>
                      ) : (
                        r.name
                      )}
                      {r.kind === "equipment" && <span className="ml-1 text-xs font-normal text-slate-500">equipment</span>}
                    </p>
                    <div className="mt-1">
                      <StatusTag status={r.operationalStatus} />
                    </div>
                    <p className="mt-1 text-xs text-slate-500">
                      {r.operationalUpdatedAt
                        ? `${formatDateTime(r.operationalUpdatedAt, lab.timezone)}${r.operationalUpdatedBy ? `, ${r.operationalUpdatedBy}` : ""}`
                        : "Never updated"}
                    </p>
                  </div>
                  <form action={saveStatus} className="flex flex-wrap items-end gap-2">
                    <input type="hidden" name="resourceId" value={r.id} />
                    {labCode && <input type="hidden" name="lab" value={labCode} />}
                    <div>
                      <label htmlFor={`status-${r.id}`} className="label text-xs">
                        Status
                      </label>
                      <select id={`status-${r.id}`} name="status" defaultValue={r.operationalStatus} className="input w-60">
                        {OPERATIONAL_STATUSES.map((s) => (
                          <option key={s.value} value={s.value}>
                            {s.short}: {s.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="min-w-56 flex-1">
                      <label htmlFor={`note-${r.id}`} className="label text-xs">
                        What is wrong (needed for PMC and NMC)
                      </label>
                      <input
                        id={`note-${r.id}`}
                        name="note"
                        maxLength={200}
                        defaultValue={r.operationalNote ?? ""}
                        placeholder="Such as: GP card on order, back mid-January"
                        className="input"
                      />
                    </div>
                    <button className="btn btn-secondary">Save</button>
                  </form>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

function Pill({ label, active, to }: { label: string; active: boolean; to: string }) {
  return (
    <Link
      href={to}
      className={`rounded-full border px-3 py-1 text-sm ${
        active ? "border-slate-900 bg-slate-900 text-white" : "border-slate-300 bg-white text-slate-700 hover:bg-slate-100"
      }`}
    >
      {label}
    </Link>
  );
}
