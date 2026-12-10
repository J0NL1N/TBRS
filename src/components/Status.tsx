// Operational status: Full, Partial or Not Mission Capable. Shown as a
// colored dot plus the short code, with the full name on hover and for
// screen readers, and a legend at the top of each page that uses it.
import { OPERATIONAL_STATUSES, type OperationalStatus } from "@/lib/types";

const DOT: Record<OperationalStatus, string> = {
  fmc: "bg-emerald-500",
  pmc: "bg-amber-400",
  nmc: "bg-rose-600",
};

const TEXT: Record<OperationalStatus, string> = {
  fmc: "text-emerald-800",
  pmc: "text-amber-800",
  nmc: "text-rose-700",
};

export function statusInfo(status: OperationalStatus) {
  return OPERATIONAL_STATUSES.find((s) => s.value === status) ?? OPERATIONAL_STATUSES[0];
}

export function StatusDot({ status, className = "" }: { status: OperationalStatus; className?: string }) {
  const info = statusInfo(status);
  return (
    <span
      role="img"
      aria-label={info.label}
      title={info.label}
      className={`inline-block h-2.5 w-2.5 shrink-0 rounded-full ${DOT[status]} ${className}`}
    />
  );
}

/** Dot and short code, such as "● PMC", with an optional note underneath. */
export function StatusTag({ status, note }: { status: OperationalStatus; note?: string | null }) {
  const info = statusInfo(status);
  return (
    <div>
      <span className={`inline-flex items-center gap-1.5 text-xs font-semibold ${TEXT[status]}`} title={info.label}>
        <span aria-hidden className={`h-2.5 w-2.5 rounded-full ${DOT[status]}`} />
        <span aria-hidden>{info.short}</span>
        <span className="sr-only">{info.label}</span>
      </span>
      {note && status !== "fmc" && <p className="mt-0.5 text-xs leading-snug text-slate-500">{note}</p>}
    </div>
  );
}

export function StatusLegend({ counts }: { counts?: Record<OperationalStatus, number> }) {
  return (
    <ul className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-600" aria-label="Operational status key">
      {OPERATIONAL_STATUSES.map((s) => (
        <li key={s.value} className="flex items-center gap-1.5">
          <span aria-hidden className={`h-2.5 w-2.5 rounded-full ${DOT[s.value]}`} />
          <span>
            <span className="font-semibold text-slate-800">{s.short}</span> {s.label}
            {counts && <span className="text-slate-500"> ({counts[s.value]})</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Compact counts, such as "● 10 ● 1 ● 1", for a lab header or card. */
export function StatusCounts({ counts }: { counts: Record<OperationalStatus, number> }) {
  return (
    <span className="inline-flex items-center gap-3 text-xs text-slate-600">
      {OPERATIONAL_STATUSES.map((s) => (
        <span key={s.value} className="inline-flex items-center gap-1" title={`${s.label}: ${counts[s.value]}`}>
          <span aria-hidden className={`h-2 w-2 rounded-full ${DOT[s.value]} ${counts[s.value] ? "" : "opacity-30"}`} />
          <span aria-hidden className={counts[s.value] ? "font-medium text-slate-800" : "text-slate-400"}>
            {counts[s.value]}
          </span>
          <span className="sr-only">
            {s.label}: {counts[s.value]}
          </span>
        </span>
      ))}
    </span>
  );
}

/** A warning to show before someone books a bench that is not fully capable. */
export function statusWarning(status: OperationalStatus, note: string | null): string | null {
  if (status === "fmc") return null;
  const what = status === "nmc" ? "is Not Mission Capable" : "is Partial Mission Capable";
  return `This bench ${what}${note ? `: ${note}` : "."} Check with the lab before relying on it.`;
}
