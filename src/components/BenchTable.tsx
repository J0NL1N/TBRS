// The bench list for one lab, used on the Labs page and on each lab's page.
import Link from "next/link";
import { href } from "@/lib/params";
import { baselines } from "@/lib/services/catalog";
import { formatTime } from "@/lib/time";
import type { AllocationView, Lab, Resource } from "@/lib/types";
import { StatusTag } from "./Status";

export function BenchTable({
  lab,
  benches,
  inUse,
  canBook,
}: {
  lab: Lab;
  benches: Resource[];
  /** What each bench is doing right now; omit to hide the column. */
  inUse?: Map<string, AllocationView>;
  canBook: boolean;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="text-xs text-slate-500">
          <tr className="border-b border-slate-100">
            <th className="w-44 px-4 py-2 font-medium">Bench</th>
            <th className="w-52 px-4 py-2 font-medium">Operational status</th>
            <th className="px-4 py-2 font-medium">Configuration</th>
            <th className="w-36 px-4 py-2 font-medium">Baselines</th>
            {inUse && <th className="w-44 px-4 py-2 font-medium">Right now</th>}
            {canBook && <th className="w-16 px-4 py-2" />}
          </tr>
        </thead>
        <tbody>
          {benches.map((b) => {
            const busy = inUse?.get(b.id);
            return (
              <tr key={b.id} className="border-b border-slate-100 align-top last:border-0 hover:bg-slate-50">
                <td className="px-4 py-2 font-medium">
                  <Link href={`/benches/${b.id}`} className="link text-slate-900">
                    {b.name}
                  </Link>
                </td>
                <td className="px-4 py-2">
                  <StatusTag status={b.operationalStatus} note={b.operationalNote} />
                </td>
                <td className="px-4 py-2 text-slate-600">{b.description ?? "–"}</td>
                <td className="px-4 py-2">
                  <div className="flex flex-wrap gap-1">
                    {baselines(b).map((tag) => (
                      <span key={tag} className="badge bg-slate-100 text-slate-700">
                        {tag}
                      </span>
                    ))}
                  </div>
                </td>
                {inUse && (
                  <td className="px-4 py-2">
                    {busy ? (
                      <span className="badge bg-indigo-100 text-indigo-800">
                        In use until {formatTime(busy.endsAt, lab.timezone)}
                      </span>
                    ) : (
                      <span className="badge bg-slate-100 text-slate-700">Free</span>
                    )}
                  </td>
                )}
                {canBook && (
                  <td className="px-4 py-2 text-right">
                    <Link href={href("/book", { bench: b.id })} className="link text-sm">
                      Book
                    </Link>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
