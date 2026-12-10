// Colors for programs on the strategic plan. Literal class names so Tailwind
// includes them. Red is left out: it means a conflict.
import type { Program } from "./types";

export type ProgramColor = { solid: string; outline: string; swatch: string };

const PALETTE: ProgramColor[] = [
  { solid: "bg-indigo-600 text-white", outline: "border-indigo-600 bg-indigo-50 text-indigo-900", swatch: "bg-indigo-600" },
  { solid: "bg-teal-700 text-white", outline: "border-teal-700 bg-teal-50 text-teal-900", swatch: "bg-teal-700" },
  { solid: "bg-orange-700 text-white", outline: "border-orange-700 bg-orange-50 text-orange-900", swatch: "bg-orange-700" },
  { solid: "bg-sky-700 text-white", outline: "border-sky-700 bg-sky-50 text-sky-900", swatch: "bg-sky-700" },
  { solid: "bg-fuchsia-700 text-white", outline: "border-fuchsia-700 bg-fuchsia-50 text-fuchsia-900", swatch: "bg-fuchsia-700" },
  { solid: "bg-lime-800 text-white", outline: "border-lime-800 bg-lime-50 text-lime-900", swatch: "bg-lime-800" },
  { solid: "bg-violet-700 text-white", outline: "border-violet-700 bg-violet-50 text-violet-900", swatch: "bg-violet-700" },
  { solid: "bg-cyan-800 text-white", outline: "border-cyan-800 bg-cyan-50 text-cyan-900", swatch: "bg-cyan-800" },
  { solid: "bg-slate-600 text-white", outline: "border-slate-600 bg-slate-50 text-slate-900", swatch: "bg-slate-600" },
];

/** A color per program, stable while the set of program codes stays the same. */
export function programColors(programs: Program[]): Map<string, ProgramColor> {
  const byCode = [...programs].sort((a, b) => a.code.localeCompare(b.code));
  return new Map(byCode.map((p, i) => [p.id, PALETTE[i % PALETTE.length]]));
}
