// Increment 1: labs first, then the benches in each, with operational status.
// From stage 2 it also shows whether each bench is in use right now.
import Link from "next/link";
import { redirect } from "next/navigation";
import { BenchTable } from "@/components/BenchTable";
import { StatusCounts, StatusLegend } from "@/components/Status";
import { isEnabled } from "@/lib/config";
import { getStore } from "@/lib/data/store";
import { first, type SearchParams } from "@/lib/params";
import { baselines, loadCatalog, statusCounts } from "@/lib/services/catalog";
import { MINUTE, toIso, tzAbbrev } from "@/lib/time";
import type { AllocationView } from "@/lib/types";

export const metadata = { title: "Labs" };

export default async function LabsPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  const sp = await searchParams;
  // Older links filtered this page by lab; each lab has its own page now.
  const legacyLab = first(sp.lab);
  if (legacyLab) redirect(`/labs/${encodeURIComponent(legacyLab)}`);

  const query = first(sp.q)?.toLowerCase();
  const catalog = await loadCatalog();
  const now = Date.now();

  const showInUse = isEnabled("availability");
  const canBook = isEnabled("booking");
  const inUse = new Map<string, AllocationView>();
  if (showInUse) {
    const current = await getStore().listAllocations({ from: toIso(now), to: toIso(now + MINUTE) });
    for (const a of current) if (!inUse.has(a.resourceId)) inUse.set(a.resourceId, a);
  }

  const matches = (value: string | null | undefined) => !query || (value ?? "").toLowerCase().includes(query);
  const labs = catalog.labs.map((lab) => {
    const all = catalog.benches.filter((b) => b.labId === lab.id);
    return {
      lab,
      all,
      shown: all.filter(
        (b) => matches(b.name) || matches(b.description) || baselines(b).some(matches) || matches(lab.name),
      ),
    };
  });
  const sections = labs.filter((s) => s.shown.length > 0);
  const shownCount = sections.reduce((n, s) => n + s.shown.length, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Labs</h1>
          <p className="mt-1 text-sm text-slate-600">
            {catalog.labs.length} labs and {catalog.benches.length} benches
            {query ? `, ${shownCount} matching “${first(sp.q)}”` : ""}. Choose a lab to see its benches.
          </p>
        </div>
        <form className="flex items-center gap-2" action="/">
          <label htmlFor="q" className="sr-only">
            Search benches
          </label>
          <input
            id="q"
            name="q"
            type="search"
            defaultValue={first(sp.q) ?? ""}
            placeholder="Search bench, configuration or baseline"
            className="input w-72"
          />
          <button className="btn btn-secondary">Search</button>
        </form>
      </div>

      <StatusLegend counts={statusCounts(catalog.benches)} />

      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {labs.map(({ lab, all }) => {
          const busy = all.filter((b) => inUse.has(b.id)).length;
          return (
            <li key={lab.id}>
              <Link
                href={`/labs/${encodeURIComponent(lab.code)}`}
                className="card block h-full p-3 transition-colors hover:border-indigo-300 hover:bg-indigo-50/40"
              >
                <span className="flex items-baseline justify-between gap-2">
                  <span className="font-semibold text-slate-900">{lab.name}</span>
                  <span className="text-xs text-slate-500">{tzAbbrev(now, lab.timezone)}</span>
                </span>
                <span className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                  <span>
                    {all.length} {all.length === 1 ? "bench" : "benches"}
                    {showInUse && ` · ${busy} in use now`}
                  </span>
                  <StatusCounts counts={statusCounts(all)} />
                </span>
              </Link>
            </li>
          );
        })}
      </ul>

      {sections.length === 0 && (
        <p className="card p-6 text-sm text-slate-600">
          No benches match.{" "}
          <Link href="/" className="link">
            Clear the search
          </Link>
          .
        </p>
      )}

      {sections.map(({ lab, all, shown }) => (
        <section key={lab.id} className="card overflow-hidden" aria-labelledby={`lab-${lab.code}`}>
          <header className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
            <h2 id={`lab-${lab.code}`} className="text-base font-semibold">
              <Link href={`/labs/${encodeURIComponent(lab.code)}`} className="link text-slate-900">
                {lab.name}
              </Link>
            </h2>
            <p className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
              <StatusCounts counts={statusCounts(all)} />
              <span>
                {shown.length === all.length ? all.length : `${shown.length} of ${all.length}`}{" "}
                {all.length === 1 ? "bench" : "benches"} · times in {tzAbbrev(now, lab.timezone)}
              </span>
            </p>
          </header>
          <BenchTable lab={lab} benches={shown} inUse={showInUse ? inUse : undefined} canBook={canBook} />
        </section>
      ))}
    </div>
  );
}
