// Increment 3: book a specific bench, with optional equipment, using a
// scheduling assistant that shows conflicts before you submit. From stage 6
// a conflicting request can be submitted for an admin decision.
import { cookies } from "next/headers";
import { COOKIE_EMAIL, COOKIE_NAME, isEnabled, requireFeature } from "@/lib/config";
import { first, type SearchParams } from "@/lib/params";
import { PURPOSE_MAX_LENGTH, PURPOSE_MIN_LENGTH } from "@/lib/services/bookings";
import { loadCatalog } from "@/lib/services/catalog";
import { isDateString, isTimeString, localDate, tzAbbrev, zonedParts } from "@/lib/time";
import { BookingForm } from "./BookingForm";

export const metadata = { title: "Book a bench" };

export default async function BookPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  requireFeature("booking");
  const sp = await searchParams;
  const catalog = await loadCatalog();
  const jar = await cookies();
  const now = Date.now();
  const adjudication = isEnabled("admin");

  const bookable = catalog.benches.filter((b) => b.status === "active");
  const requested = catalog.resourceById.get(first(sp.bench) ?? "");
  const labChoice = catalog.labByCode.get(first(sp.lab) ?? "");
  const inLab = labChoice ? bookable.filter((b) => b.labId === labChoice.id) : [];
  const bench =
    requested?.kind === "bench" && requested.status === "active"
      ? requested
      : (inLab.find((b) => b.operationalStatus === "fmc") ?? inLab[0] ?? bookable[0]);
  const lab = catalog.labById.get(bench.labId)!;

  const dateParam = first(sp.date);
  const startParam = first(sp.start);
  const nextHour = Math.min(zonedParts(now, lab.timezone).hour + 1, 23);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Book a bench</h1>
        <p className="mt-1 text-sm text-slate-600">
          Pick a bench and a time. The scheduling assistant shows what is already booked, so you can see conflicts
          before you submit.
          {adjudication
            ? " If the time is taken, you can still send a request; a lab admin decides by program priority."
            : " Free times are confirmed straight away."}
        </p>
      </div>
      <BookingForm
        labs={catalog.labs.map((l) => ({
          id: l.id,
          code: l.code,
          name: l.name,
          timezone: l.timezone,
          zone: tzAbbrev(now, l.timezone),
          slotMinutes: l.slotMinutes,
          minDurationMinutes: l.settings.minDurationMinutes,
          maxDurationMinutes: l.settings.maxDurationMinutes,
          maxAdvanceDays: l.settings.maxAdvanceDays,
        }))}
        benches={bookable.map((b) => ({
          id: b.id,
          labId: b.labId,
          name: b.name,
          description: b.description,
          operationalStatus: b.operationalStatus,
          operationalNote: b.operationalNote,
        }))}
        equipment={catalog.equipment
          .filter((e) => e.status === "active")
          .map((e) => ({
            id: e.id,
            labId: e.labId,
            name: e.name,
            description: e.description,
            operationalStatus: e.operationalStatus,
            operationalNote: e.operationalNote,
          }))}
        programs={catalog.activePrograms.map((p) => ({ id: p.id, name: p.name }))}
        adjudication={adjudication}
        purposeMin={PURPOSE_MIN_LENGTH}
        purposeMax={PURPOSE_MAX_LENGTH}
        initial={{
          benchId: bench.id,
          date: isDateString(dateParam) ? dateParam : localDate(now, lab.timezone),
          startTime: isTimeString(startParam) ? startParam : `${String(nextHour).padStart(2, "0")}:00`,
          durationMinutes: Number(first(sp.duration)) || 60,
          name: jar.get(COOKIE_NAME)?.value ?? "",
          email: jar.get(COOKIE_EMAIL)?.value ?? "",
        }}
      />
    </div>
  );
}
