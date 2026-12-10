// Read-only reference data: labs, benches, equipment and programs.
import { cache } from "react";
import { getStore } from "../data/store";
import type { Lab, OperationalStatus, Program, Resource } from "../types";

export type Catalog = {
  labs: Lab[];
  /** All programs, highest priority first, including inactive ones. */
  programs: Program[];
  /** Programs a new booking or plan entry can be charged to. */
  activePrograms: Program[];
  resources: Resource[];
  benches: Resource[];
  equipment: Resource[];
  labById: Map<string, Lab>;
  labByCode: Map<string, Lab>;
  programById: Map<string, Program>;
  resourceById: Map<string, Resource>;
};

/** Loaded once per request when called during rendering. */
export const loadCatalog = cache(async (): Promise<Catalog> => {
  const store = getStore();
  const [labs, programs, resources] = await Promise.all([
    store.listLabs(),
    store.listPrograms(),
    store.listResources(),
  ]);
  return {
    labs,
    programs,
    activePrograms: programs.filter((p) => p.active),
    resources,
    benches: resources.filter((r) => r.kind === "bench"),
    equipment: resources.filter((r) => r.kind === "equipment"),
    labById: new Map(labs.map((l) => [l.id, l])),
    labByCode: new Map(labs.map((l) => [l.code, l])),
    programById: new Map(programs.map((p) => [p.id, p])),
    resourceById: new Map(resources.map((r) => [r.id, r])),
  };
});

export function baselines(resource: Resource): string[] {
  return Array.isArray(resource.specs.baselines) ? resource.specs.baselines : [];
}

export function statusCounts(resources: Resource[]): Record<OperationalStatus, number> {
  const counts = { fmc: 0, pmc: 0, nmc: 0 };
  for (const r of resources) counts[r.operationalStatus] += 1;
  return counts;
}
