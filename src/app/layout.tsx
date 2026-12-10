import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import "./globals.css";
import { NavLink } from "@/components/NavLink";
import { adminMode, getAdmin } from "@/lib/admin-auth";
import { dataSource, FEATURES, isEnabled, MAX_STAGE, rolloutStage } from "@/lib/config";
import { pendingCount } from "@/lib/services/admin";

export const metadata: Metadata = {
  title: { default: "Test Bench Scheduler", template: "%s · Test Bench Scheduler" },
  description: "Reserve test benches and see what is free across every lab.",
};

// Data is live and the rollout stage is read from the environment at request
// time, so nothing is prerendered at build.
export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: { children: ReactNode }) {
  const stage = rolloutStage();
  const source = dataSource();
  const adminOn = isEnabled("admin") && adminMode() !== "disabled";
  const nav = FEATURES.filter((f) => f.nav && f.stage <= stage && (f.key !== "admin" || adminOn));
  // Only admins see how many conflict requests are waiting.
  const waiting = adminOn && (await getAdmin()) ? await pendingCount() : 0;

  return (
    <html lang="en">
      <body className="flex min-h-screen flex-col">
        <header className="border-b border-slate-200 bg-white">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-8 gap-y-2 px-4 py-3">
            <Link href="/" className="text-base font-semibold tracking-tight text-slate-900">
              Test Bench Scheduler
            </Link>
            <nav className="flex flex-wrap items-center gap-1" aria-label="Main">
              {nav.map((f) => (
                <NavLink key={f.key} href={f.href} label={f.label} badge={f.key === "admin" ? waiting : undefined} />
              ))}
            </nav>
          </div>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">{children}</main>

        <footer className="border-t border-slate-200 bg-white">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-xs text-slate-500">
            <span>
              Rollout stage {stage} of {MAX_STAGE}
            </span>
            <span aria-hidden>·</span>
            <span>Data source: {source === "postgres" ? "Postgres" : "mock data (resets on restart)"}</span>
          </div>
        </footer>
      </body>
    </html>
  );
}
