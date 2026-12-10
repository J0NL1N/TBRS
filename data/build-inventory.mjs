// Turns data/inventory.json into lab, program and resource rows.
// Shared by the mock data store (src/lib/data/mock-store.ts) and the Postgres
// seed (scripts/db.mjs), so both produce identical ids and URLs.
import { createHash } from "node:crypto";

/** Deterministic UUID-shaped id for a natural key such as "lab:WOSA". */
export function stableId(key) {
  const h = createHash("sha1").update(key).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

export function slug(text) {
  return String(text)
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function toResource(lab, kind, item, index) {
  const code = item.code ?? slug(item.name);
  const specs = {};
  if (item.configuration) specs.configuration = item.configuration;
  if (item.baselines) specs.baselines = item.baselines;
  return {
    id: stableId(`resource:${lab.code}:${kind}:${code}`),
    labId: lab.id,
    kind,
    code,
    name: item.name,
    description: item.configuration ?? null,
    status: item.status ?? "active",
    specs,
    sortOrder: index,
    operationalStatus: "fmc",
    operationalNote: null,
    operationalUpdatedAt: null,
    operationalUpdatedBy: null,
  };
}

export function buildInventory(raw, { includeSamples = false } = {}) {
  const defaults = raw.defaults;
  // Listed order is the starting priority: the first program is priority 1.
  const programs = raw.programs.map((p, i) => ({
    id: stableId(`program:${p.code}`),
    code: p.code,
    name: p.name,
    priority: i + 1,
    active: true,
  }));

  const labs = [];
  const resources = [];
  raw.labs.forEach((entry, labIndex) => {
    const lab = {
      id: stableId(`lab:${entry.code}`),
      code: entry.code,
      name: entry.name,
      timezone: entry.timezone ?? defaults.timezone,
      slotMinutes: entry.slotMinutes ?? defaults.slotMinutes,
      settings: { ...defaults.settings, ...(entry.settings ?? {}) },
      sortOrder: labIndex,
    };
    labs.push(lab);
    entry.benches.forEach((b, i) => resources.push(toResource(lab, "bench", b, i)));
    const equipment = [
      ...(entry.equipment ?? []),
      ...(includeSamples ? (raw.sampleEquipment ?? []).filter((e) => e.lab === entry.code) : []),
    ];
    equipment.forEach((e, i) => resources.push(toResource(lab, "equipment", e, i)));
  });

  // Sample operational statuses, so the colors show up in a demo.
  const sampleStatuses = [];
  if (includeSamples) {
    for (const s of raw.sampleOperationalStatus ?? []) {
      const lab = labs.find((l) => l.code === s.lab);
      const resource = resources.find((r) => r.labId === lab?.id && r.name === s.bench);
      if (!resource) continue;
      resource.operationalStatus = s.status;
      resource.operationalNote = s.note ?? null;
      resource.operationalUpdatedAt = new Date().toISOString();
      resource.operationalUpdatedBy = SAMPLE_ADMIN;
      sampleStatuses.push({ resourceId: resource.id, status: s.status, note: s.note ?? null });
    }
  }

  return { labs, programs, resources, sampleStatuses };
}

/** The sample person that sample bench statuses and plan entries are attributed to. */
export const SAMPLE_ADMIN = "Jinesh Patel";

/** "YYYY-MM-DD" for today plus `days`, by the UTC calendar. Used for sample plan dates. */
export function isoDateFromToday(days) {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + days)).toISOString().slice(0, 10);
}
