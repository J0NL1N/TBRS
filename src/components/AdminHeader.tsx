import type { ReactNode } from "react";
import Link from "next/link";
import { signOut } from "@/app/admin/sign-in/actions";
import { adminMode, type AdminSession } from "@/lib/admin-auth";
import { isEnabled } from "@/lib/config";

type Tab = "conflicts" | "benches" | "programs";

export function AdminHeader({ current, admin, waiting }: { current: Tab; admin: AdminSession; waiting?: number }) {
  const tabs: { key: Tab | "plan"; label: string; to: string }[] = [
    { key: "conflicts", label: waiting ? `Conflict requests (${waiting})` : "Conflict requests", to: "/admin" },
    { key: "benches", label: "Bench status", to: "/admin/benches" },
    { key: "programs", label: "Programs and priority", to: "/admin/programs" },
  ];
  if (isEnabled("plan")) tabs.push({ key: "plan", label: "Strategic plan", to: "/calendar/plan" });

  return (
    <div className="space-y-4">
      {adminMode() === "open" && (
        <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
          Open admin mode: no <code className="text-xs">ADMIN_KEY</code> is set, so anyone can use these pages while the
          app runs in development. Set one in <code className="text-xs">.env.local</code> before sharing the app.
        </p>
      )}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Admin</h1>
          <p className="mt-1 text-sm text-slate-600">
            Signed in as <span className="font-medium text-slate-900">{admin.name}</span>. Your name is recorded on
            every change.
          </p>
        </div>
        <form action={signOut}>
          <button className="btn btn-secondary">Sign out</button>
        </form>
      </div>
      <nav aria-label="Admin" className="flex flex-wrap gap-1 border-b border-slate-200">
        {tabs.map((t) => (
          <Link
            key={t.key}
            href={t.to}
            aria-current={current === t.key ? "page" : undefined}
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
    </div>
  );
}

export function Notice({ tone, children }: { tone: "good" | "bad"; children: ReactNode }) {
  return (
    <div
      role="status"
      className={`rounded-lg border p-3 text-sm ${
        tone === "good" ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-rose-200 bg-rose-50 text-rose-900"
      }`}
    >
      {children}
    </div>
  );
}
