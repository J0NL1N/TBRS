import Link from "next/link";
import { isEnabled } from "@/lib/config";
import { href } from "@/lib/params";

/** Schedule (daily use) and Strategic plan (program efforts by month). */
export function CalendarTabs({ current, lab }: { current: "schedule" | "plan"; lab?: string }) {
  if (!isEnabled("plan")) return null;
  const tabs = [
    { key: "schedule", label: "Schedule", hint: "Bookings by day and week", to: href("/calendar", { lab }) },
    { key: "plan", label: "Strategic plan", hint: "Program efforts by month", to: href("/calendar/plan", { lab }) },
  ] as const;
  return (
    <nav aria-label="Calendar views" className="flex gap-1 border-b border-slate-200">
      {tabs.map((t) => (
        <Link
          key={t.key}
          href={t.to}
          aria-current={current === t.key ? "page" : undefined}
          title={t.hint}
          className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${
            current === t.key
              ? "border-indigo-600 text-indigo-700"
              : "border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900"
          }`}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
