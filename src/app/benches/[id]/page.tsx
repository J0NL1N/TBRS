// Bench detail. Stage 1 shows what the bench is and its operational status;
// stage 2 adds today's timeline and upcoming bookings; stage 3 the Book
// button; stage 6 pending requests; stage 7 planned efforts.
import Link from "next/link";
import { notFound } from "next/navigation";
import { Breadcrumbs } from "@/components/Breadcrumbs";
import { DayStrip } from "@/components/DayStrip";
import { statusInfo, StatusTag } from "@/components/Status";
import { getAdmin } from "@/lib/admin-auth";
import { isEnabled } from "@/lib/config";
import { getStore } from "@/lib/data/store";
import { href } from "@/lib/params";
import { formatPlanRange } from "@/lib/plan-layout";
import { baselines, loadCatalog } from "@/lib/services/catalog";
import {
  addDays,
  formatDateString,
  formatDateTime,
  formatRange,
  localDate,
  startOfDayUtc,
  toIso,
  tzAbbrev,
} from "@/lib/time";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const catalog = await loadCatalog();
  const bench = catalog.resourceById.get((await params).id);
  const lab = bench ? catalog.labById.get(bench.labId) : undefined;
  return { title: bench && lab ? `${bench.name} · ${lab.name}` : "Bench" };
}

export default async function BenchPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const catalog = await loadCatalog();
  const bench = catalog.resourceById.get(id);
  if (!bench || bench.kind !== "bench") notFound();
  const lab = catalog.labById.get(bench.labId)!;

  const now = Date.now();
  const today = localDate(now, lab.timezone);
  const dayStart = startOfDayUtc(today, lab.timezone);
  const dayEnd = startOfDayUtc(addDays(today, 1), lab.timezone);
  const horizon = startOfDayUtc(addDays(today, 8), lab.timezone);

  const showSchedule = isEnabled("availability");
  const showRequests = isEnabled("admin");
  const upcoming = showSchedule
    ? await getStore().listAllocations({
        from: toIso(dayStart),
        to: toIso(horizon),
        resourceIds: [bench.id],
        includePending: showRequests,
      })
    : [];
  const confirmed = upcoming.filter((a) => a.state === "active");
  const planned = isEnabled("plan")
    ? await getStore().listPlanEntries({ from: today, to: addDays(today, 365), resourceId: bench.id })
    : [];
  const admin = isEnabled("admin") ? await getAdmin() : null;
  const tags = baselines(bench);
  const status = statusInfo(bench.operationalStatus);

  return (
    <div className="space-y-6">
      <div>
        <Breadcrumbs
          items={[
            { label: "Labs", href: "/" },
            { label: lab.name, href: `/labs/${encodeURIComponent(lab.code)}` },
            { label: bench.name },
          ]}
        />
        <div className="mt-2 flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">{bench.name}</h1>
            <p className="mt-1 text-sm text-slate-600">{bench.description ?? "No configuration recorded"}</p>
          </div>
          <div className="flex gap-2">
            {isEnabled("calendar") && (
              <Link href={href("/calendar", { lab: lab.code })} className="btn btn-secondary">
                View schedule
              </Link>
            )}
            {isEnabled("booking") && (
              <Link href={href("/book", { bench: bench.id })} className="btn btn-primary">
                Book this bench
              </Link>
            )}
          </div>
        </div>
      </div>

      <section className="card flex flex-wrap items-start justify-between gap-4 p-4">
        <div>
          <h2 className="text-xs font-medium text-slate-500">Operational status</h2>
          <div className="mt-1 flex items-center gap-2">
            <StatusTag status={bench.operationalStatus} />
            <span className="text-sm font-medium">{status.label}</span>
          </div>
          {bench.operationalNote && <p className="mt-1 text-sm text-slate-700">{bench.operationalNote}</p>}
          <p className="mt-1 text-xs text-slate-500">
            {bench.operationalUpdatedAt
              ? `Updated ${formatDateTime(bench.operationalUpdatedAt, lab.timezone)}${bench.operationalUpdatedBy ? ` by ${bench.operationalUpdatedBy}` : ""}`
              : "Not updated since the bench was added."}
          </p>
        </div>
        {admin && (
          <Link href={href("/admin/benches", { lab: lab.code })} className="btn btn-secondary">
            Change status
          </Link>
        )}
      </section>

      <dl className="card grid gap-x-8 gap-y-4 p-4 text-sm sm:grid-cols-4">
        <Fact label="Lab" value={lab.name} />
        <Fact label="Lab time" value={`${tzAbbrev(now, lab.timezone)} (${lab.timezone})`} />
        <Fact label="Booking slots" value={`${lab.slotMinutes} minutes`} />
        <Fact label="Baselines" value={tags.length ? tags.join(", ") : "–"} />
      </dl>

      {showSchedule && (
        <section className="card p-4">
          <h2 className="text-base font-semibold">Today, {formatDateString(today)}</h2>
          <p className="mt-1 text-xs text-slate-500">
            Midnight to midnight, lab time. Shaded blocks are booked; the red line is now.
          </p>
          <div className="mt-3">
            <DayStrip
              start={dayStart}
              end={dayEnd}
              timezone={lab.timezone}
              now={now}
              blocks={confirmed.map((a) => ({ startsAt: a.startsAt, endsAt: a.endsAt, label: a.requesterName }))}
            />
          </div>

          <h2 className="mt-6 text-base font-semibold">Next 7 days</h2>
          {upcoming.length === 0 ? (
            <p className="mt-2 text-sm text-slate-600">No bookings. The bench is free all week.</p>
          ) : (
            <ul className="mt-2 divide-y divide-slate-100 text-sm">
              {upcoming.map((a) => (
                <li
                  key={`${a.bookingId}-${a.state}`}
                  className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2"
                >
                  <span className="font-medium">
                    {formatRange(a.startsAt, a.endsAt, lab.timezone)}
                    {a.state === "pending" && (
                      <span className="badge ml-2 bg-amber-100 text-amber-900">Requested, awaiting decision</span>
                    )}
                  </span>
                  <span className="text-slate-600">
                    {a.requesterName} · {a.programName}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {isEnabled("plan") && (
        <section className="card p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-base font-semibold">Planned efforts</h2>
            <Link href={href("/calendar/plan", { lab: lab.code })} className="link text-sm">
              Strategic plan
            </Link>
          </div>
          {planned.length === 0 ? (
            <p className="mt-2 text-sm text-slate-600">Nothing planned on this bench in the next year.</p>
          ) : (
            <ul className="mt-2 divide-y divide-slate-100 text-sm">
              {planned.map((p) => (
                <li key={p.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 py-2">
                  <span>
                    <span className="font-medium">{p.effort}</span>
                    <span className="text-slate-600"> · {catalog.programById.get(p.programId)?.name ?? "Program"}</span>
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
