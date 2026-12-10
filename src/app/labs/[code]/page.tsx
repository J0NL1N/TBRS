// One lab: its benches and equipment, booking rules and planned efforts.
import Link from "next/link";
import { notFound } from "next/navigation";
import { BenchTable } from "@/components/BenchTable";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { StatusLegend, StatusTag } from "@/components/Status";
import { isEnabled } from "@/lib/config";
import { getStore } from "@/lib/data/store";
import { href } from "@/lib/params";
import { formatPlanRange } from "@/lib/plan-layout";
import { addDays, formatDuration, localDate, MINUTE, toIso, tzAbbrev } from "@/lib/time";
import { loadCatalog, statusCounts } from "@/lib/services/catalog";
import type { AllocationView } from "@/lib/types";

export async function generateMetadata({ params }: { params: Promise<{ code: string }> }) {
  const catalog = await loadCatalog();
  const lab = catalog.labByCode.get(decode((await params).code));
  return { title: lab?.name ?? "Lab" };
}

function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

export default async function LabPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const catalog = await loadCatalog();
  const lab = catalog.labByCode.get(decode(code));
  if (!lab) notFound();

  const now = Date.now();
  const benches = catalog.benches.filter((b) => b.labId === lab.id);
  const equipment = catalog.equipment.filter((e) => e.labId === lab.id);
  const showInUse = isEnabled("availability");
  const inUse = new Map<string, AllocationView>();
  if (showInUse) {
    const current = await getStore().listAllocations({ from: toIso(now), to: toIso(now + MINUTE), labId: lab.id });
    for (const a of current) if (!inUse.has(a.resourceId)) inUse.set(a.resourceId, a);
  }

  const showPlan = isEnabled("plan");
  const today = localDate(now, lab.timezone);
  const planned = showPlan
    ? await getStore().listPlanEntries({ from: today, to: addDays(today, 180), labId: lab.id })
    : [];
  const { settings } = lab;

  return (
    <div className="space-y-6">
      <div>
        <Breadcrumbs items={[{ label: "Labs", href: "/" }, { label: lab.name }]} />
        <div className="mt-2 flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">{lab.name}</h1>
            <p className="mt-1 text-sm text-slate-600">
              {benches.length} {benches.length === 1 ? "bench" : "benches"}
              {equipment.length > 0 && ` and ${equipment.length} shared equipment`} · lab time{" "}
              {tzAbbrev(now, lab.timezone)} ({lab.timezone})
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {isEnabled("calendar") && (
              <Link href={href("/calendar", { lab: lab.code })} className="btn btn-secondary">
                Schedule
              </Link>
            )}
            {showPlan && (
              <Link href={href("/calendar/plan", { lab: lab.code })} className="btn btn-secondary">
                Strategic plan
              </Link>
            )}
            {isEnabled("booking") && (
              <Link href={href("/book", { lab: lab.code })} className="btn btn-primary">
                Book a bench here
              </Link>
            )}
          </div>
        </div>
      </div>

      <section className="card overflow-hidden">
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
          <h2 className="text-base font-semibold">Benches</h2>
          <StatusLegend counts={statusCounts(benches)} />
        </header>
        <BenchTable lab={lab} benches={benches} inUse={showInUse ? inUse : undefined} canBook={isEnabled("booking")} />
      </section>

      {equipment.length > 0 && (
        <section className="card overflow-hidden">
          <header className="border-b border-slate-200 px-4 py-3">
            <h2 className="text-base font-semibold">Shared equipment</h2>
            <p className="mt-0.5 text-xs text-slate-500">Booked together with a bench in this lab.</p>
          </header>
          <ul className="divide-y divide-slate-100 text-sm">
            {equipment.map((e) => (
              <li key={e.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-2">
                <div>
                  <p className="font-medium">{e.name}</p>
                  {e.description && <p className="text-xs text-slate-500">{e.description}</p>}
                </div>
                <StatusTag status={e.operationalStatus} note={e.operationalNote} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {showPlan && (
        <section className="card overflow-hidden">
          <header className="flex flex-wrap items-baseline justify-between gap-2 border-b border-slate-200 px-4 py-3">
            <h2 className="text-base font-semibold">Planned efforts, next 6 months</h2>
            <Link href={href("/calendar/plan", { lab: lab.code })} className="link text-sm">
              Open the strategic plan
            </Link>
          </header>
          {planned.length === 0 ? (
            <p className="px-4 py-3 text-sm text-slate-600">Nothing planned for this lab yet.</p>
          ) : (
            <ul className="divide-y divide-slate-100 text-sm">
              {planned.map((p) => (
                <li key={p.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-2">
                  <span>
                    <span className="font-medium">{p.effort}</span>
                    <span className="text-slate-600">
                      {" "}
                      · {catalog.programById.get(p.programId)?.name ?? "Program"} on{" "}
                      {catalog.resourceById.get(p.resourceId)?.name ?? "a bench"}
                    </span>
                    {p.status === "tentative" && <span className="badge ml-2 bg-slate-100 text-slate-700">Tentative</span>}
                  </span>
                  <span className="text-slate-600">
                    {formatPlanRange(p.startDate, p.endDate)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section className="card p-4">
        <h2 className="text-base font-semibold">Booking rules</h2>
        <dl className="mt-3 grid gap-x-8 gap-y-3 text-sm sm:grid-cols-4">
          <Fact label="Booking slots" value={`${lab.slotMinutes} minutes`} />
          <Fact
            label="Length"
            value={`${formatDuration(settings.minDurationMinutes)} to ${formatDuration(settings.maxDurationMinutes)}`}
          />
          <Fact label="Book ahead" value={`Up to ${settings.maxAdvanceDays} days`} />
          <Fact label="Per person" value={`${settings.maxActiveBookingsPerEmail} upcoming bookings`} />
        </dl>
      </section>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="mt-0.5 font-medium">{value}</dd>
    </div>
  );
}
