// Programs and their priority. Priority 1 is the highest. The booking form
// lists active programs in this order, and the conflict queue shows each
// side's priority to guide the decision.
import { AdminHeader, Notice } from "@/components/AdminHeader";
import { requireAdmin } from "@/lib/admin-auth";
import { requireFeature } from "@/lib/config";
import { first, type SearchParams } from "@/lib/params";
import { pendingCount } from "@/lib/services/admin";
import { loadCatalog } from "@/lib/services/catalog";
import { changeProgramName, createProgram, reorderProgram, toggleProgram } from "../actions";

export const metadata = { title: "Admin · Programs" };

const DONE: Record<string, string> = {
  added: "Program added at the lowest priority. Move it up if needed.",
  renamed: "Program renamed.",
  activated: "Program is active again and appears in the booking form.",
  deactivated: "Program deactivated. Existing bookings keep it; new bookings cannot choose it.",
  moved: "Priority updated.",
};

export default async function AdminProgramsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  requireFeature("admin");
  const admin = await requireAdmin("/admin/programs");
  const sp = await searchParams;
  const catalog = await loadCatalog();
  const waiting = await pendingCount();
  const done = DONE[first(sp.done) ?? ""];
  const error = first(sp.error);
  const programs = catalog.programs;

  return (
    <div className="space-y-6">
      <AdminHeader current="programs" admin={admin} waiting={waiting} />
      {done && <Notice tone="good">{done}</Notice>}
      {error && <Notice tone="bad">{error}</Notice>}

      <p className="text-sm text-slate-600">
        Priority 1 is the highest. The booking form lists active programs in this order, and the conflict queue shows
        each side&apos;s priority to guide your decision.
      </p>

      <div className="card overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-xs text-slate-500">
            <tr className="border-b border-slate-100">
              <th className="w-20 px-4 py-2 font-medium">Priority</th>
              <th className="w-32 px-4 py-2 font-medium">Code</th>
              <th className="px-4 py-2 font-medium">Name</th>
              <th className="w-28 px-4 py-2 font-medium">Status</th>
              <th className="w-28 px-4 py-2 font-medium">Move</th>
            </tr>
          </thead>
          <tbody>
            {programs.map((p, i) => (
              <tr key={p.id} className={`border-b border-slate-100 last:border-0 ${p.active ? "" : "text-slate-500"}`}>
                <td className="px-4 py-2 font-semibold">{p.priority}</td>
                <td className="px-4 py-2 font-mono text-xs">{p.code}</td>
                <td className="px-4 py-2">
                  <form action={changeProgramName} className="flex items-center gap-2">
                    <input type="hidden" name="programId" value={p.id} />
                    <label htmlFor={`name-${p.id}`} className="sr-only">
                      Name of {p.code}
                    </label>
                    <input id={`name-${p.id}`} name="name" defaultValue={p.name} required maxLength={80} className="input py-1" />
                    <button className="btn btn-secondary py-1">Rename</button>
                  </form>
                </td>
                <td className="px-4 py-2">
                  <form action={toggleProgram}>
                    <input type="hidden" name="programId" value={p.id} />
                    <input type="hidden" name="active" value={p.active ? "false" : "true"} />
                    <button className="btn btn-secondary py-1" title={p.active ? "Hide from the booking form" : "Show in the booking form"}>
                      {p.active ? "Deactivate" : "Activate"}
                    </button>
                  </form>
                  {!p.active && <span className="mt-1 block text-xs">Inactive</span>}
                </td>
                <td className="px-4 py-2">
                  <div className="flex gap-1">
                    <form action={reorderProgram}>
                      <input type="hidden" name="programId" value={p.id} />
                      <input type="hidden" name="direction" value="up" />
                      <button className="btn btn-secondary px-2 py-1" disabled={i === 0} aria-label={`Raise ${p.name}'s priority`}>
                        ↑
                      </button>
                    </form>
                    <form action={reorderProgram}>
                      <input type="hidden" name="programId" value={p.id} />
                      <input type="hidden" name="direction" value="down" />
                      <button
                        className="btn btn-secondary px-2 py-1"
                        disabled={i === programs.length - 1}
                        aria-label={`Lower ${p.name}'s priority`}
                      >
                        ↓
                      </button>
                    </form>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <form action={createProgram} className="card flex flex-wrap items-end gap-3 p-4">
        <h2 className="w-full text-base font-semibold">Add a program</h2>
        <div>
          <label htmlFor="new-code" className="label">
            Code <span className="text-rose-600" aria-hidden>*</span>
          </label>
          <input id="new-code" name="code" required maxLength={30} placeholder="SW6" className="input w-40 uppercase" />
        </div>
        <div className="min-w-64 flex-1">
          <label htmlFor="new-name" className="label">
            Name <span className="text-rose-600" aria-hidden>*</span>
          </label>
          <input id="new-name" name="name" required maxLength={80} placeholder="Software version 6" className="input" />
        </div>
        <button className="btn btn-primary">Add program</button>
      </form>
    </div>
  );
}
