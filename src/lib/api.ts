// Helpers for the /api/v1 route handlers. Handlers stay thin: parse the
// request, call a service, map the result to HTTP. No business rules here.
import { FEATURES, isEnabled, type FeatureKey } from "./config";
import type { Booking, Lab, Program, Resource } from "./types";

/** RFC 7807 problem details with a stable machine-readable `code`. */
export function problem(
  status: number,
  code: string,
  detail: string,
  extra: Record<string, unknown> = {},
): Response {
  return Response.json(
    { type: "about:blank", title: code.replaceAll("_", " "), status, code, detail, ...extra },
    { status, headers: { "content-type": "application/problem+json" } },
  );
}

/** Returns a 404 response if the feature is not rolled out yet, otherwise null. */
export function gate(key: FeatureKey): Response | null {
  if (isEnabled(key)) return null;
  const stage = FEATURES.find((f) => f.key === key)?.stage;
  return problem(404, "not_enabled", `This endpoint is switched on at rollout stage ${stage}.`);
}

export async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body = await request.json();
    return body && typeof body === "object" && !Array.isArray(body) ? body : null;
  } catch {
    return null;
  }
}

export function labJson(lab: Lab) {
  return {
    id: lab.id,
    code: lab.code,
    name: lab.name,
    timezone: lab.timezone,
    slotMinutes: lab.slotMinutes,
    settings: lab.settings,
  };
}

export function resourceJson(resource: Resource, lab: Lab | undefined) {
  return {
    id: resource.id,
    labId: resource.labId,
    labCode: lab?.code ?? null,
    kind: resource.kind,
    code: resource.code,
    name: resource.name,
    configuration: resource.description,
    baselines: Array.isArray(resource.specs.baselines) ? resource.specs.baselines : [],
    status: resource.status,
    operationalStatus: resource.operationalStatus,
    operationalNote: resource.operationalNote,
    operationalUpdatedAt: resource.operationalUpdatedAt,
  };
}

export function programJson(program: Program) {
  return { id: program.id, code: program.code, name: program.name, priority: program.priority, active: program.active };
}

/** Public shape of a booking. The requester's email is only included for its owner. */
export function bookingJson(booking: Booking, opts: { includeEmail?: boolean } = {}) {
  return {
    id: booking.id,
    labId: booking.labId,
    benchId: booking.resourceIds[0] ?? null,
    equipmentIds: booking.resourceIds.slice(1),
    programId: booking.programId,
    requesterName: booking.requesterName,
    ...(opts.includeEmail ? { requesterEmail: booking.requesterEmail } : {}),
    startsAt: booking.startsAt,
    endsAt: booking.endsAt,
    state: booking.state,
    purpose: booking.purpose,
    createdAt: booking.createdAt,
    cancelledAt: booking.cancelledAt,
    decidedAt: booking.decidedAt,
    decidedBy: booking.decidedBy,
    decisionNote: booking.decisionNote,
    displacedById: booking.displacedById,
  };
}
