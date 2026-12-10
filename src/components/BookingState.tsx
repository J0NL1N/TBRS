import type { BookingState } from "@/lib/types";

const STATES: Record<BookingState, { label: string; className: string }> = {
  pending: { label: "Awaiting decision", className: "bg-amber-100 text-amber-900" },
  confirmed: { label: "Confirmed", className: "bg-emerald-100 text-emerald-800" },
  cancelled: { label: "Cancelled", className: "bg-slate-200 text-slate-700" },
  declined: { label: "Declined", className: "bg-rose-100 text-rose-800" },
  displaced: { label: "Replaced", className: "bg-rose-100 text-rose-800" },
};

export function BookingStateBadge({ state, className = "" }: { state: BookingState; className?: string }) {
  const s = STATES[state];
  return <span className={`badge ${s.className} ${className}`}>{s.label}</span>;
}
