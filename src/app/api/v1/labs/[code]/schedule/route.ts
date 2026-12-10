import { cookies } from "next/headers";
import { gate, problem } from "@/lib/api";
import { COOKIE_EMAIL, isEnabled } from "@/lib/config";
import { getStore } from "@/lib/data/store";
import type { LabSchedule } from "@/lib/schedule";
import { loadCatalog } from "@/lib/services/catalog";
import { addDays, isDateString, localDate, startOfDayUtc, toIso, tzAbbrev } from "@/lib/time";

/**
 * GET /api/v1/labs/{code}/schedule?date=YYYY-MM-DD
 * What the scheduling assistant needs for one lab: its benches and equipment
 * with operational status, and what is booked (and, from stage 6, requested)
 * from the start of `date`, lab time, for 48 hours. No requester emails.
 */
export async function GET(request: Request, { params }: { params: Promise<{ code: string }> }) {
  const blocked = gate("booking");
  if (blocked) return blocked;

  const { code } = await params;
  const catalog = await loadCatalog();
  const lab = catalog.labByCode.get(code) ?? catalog.labByCode.get(safeDecode(code));
  if (!lab) return problem(404, "not_found", "No lab has that code.");

  const now = Date.now();
  const dateParam = new URL(request.url).searchParams.get("date");
  const date = isDateString(dateParam) ? dateParam : localDate(now, lab.timezone);
  const from = startOfDayUtc(date, lab.timezone);
  const dayEnd = startOfDayUtc(addDays(date, 1), lab.timezone);
  const to = startOfDayUtc(addDays(date, 2), lab.timezone);

  const store = getStore();
  const [allocations, plan] = await Promise.all([
    store.listAllocations({ from: toIso(from), to: toIso(to), labId: lab.id, includePending: isEnabled("admin") }),
    isEnabled("plan") ? store.listPlanEntries({ from: date, to: date, labId: lab.id }) : Promise.resolve([]),
  ]);
  const viewer = (await cookies()).get(COOKIE_EMAIL)?.value;

  const body: LabSchedule = {
    lab: {
      code: lab.code,
      name: lab.name,
      timezone: lab.timezone,
      slotMinutes: lab.slotMinutes,
      zone: tzAbbrev(from, lab.timezone),
    },
    date,
    from: toIso(from),
    dayEnd: toIso(dayEnd),
    to: toIso(to),
    now: toIso(now),
    resources: catalog.resources
      .filter((r) => r.labId === lab.id && r.status !== "retired")
      .map((r) => ({
        id: r.id,
        kind: r.kind,
        name: r.name,
        description: r.description,
        status: r.status,
        operationalStatus: r.operationalStatus,
        operationalNote: r.operationalNote,
      })),
    entries: allocations.map((a) => ({
      bookingId: a.bookingId,
      resourceId: a.resourceId,
      state: a.state,
      startsAt: a.startsAt,
      endsAt: a.endsAt,
      requesterName: a.requesterName,
      programName: a.programName,
      purpose: a.purpose,
      mine: !!viewer && a.requesterEmail === viewer,
    })),
    plan: plan.map((p) => ({
      id: p.id,
      resourceId: p.resourceId,
      effort: p.effort,
      programName: catalog.programById.get(p.programId)?.name ?? "",
      startDate: p.startDate,
      endDate: p.endDate,
      status: p.status,
    })),
  };
  return Response.json(body, { headers: { "cache-control": "no-store" } });
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
