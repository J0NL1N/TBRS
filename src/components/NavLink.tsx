"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function NavLink({ href, label, badge }: { href: string; label: string; badge?: number }) {
  const pathname = usePathname();
  const active =
    href === "/"
      ? pathname === "/" || pathname.startsWith("/labs") || pathname.startsWith("/benches")
      : pathname === href || pathname.startsWith(`${href}/`);

  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-sm font-medium transition-colors ${
        active ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
      }`}
    >
      {label}
      {!!badge && (
        <span
          className="rounded-full bg-amber-400 px-1.5 text-[11px] leading-4 font-semibold text-amber-950"
          title={`${badge} conflict ${badge === 1 ? "request" : "requests"} waiting`}
        >
          {badge}
          <span className="sr-only"> waiting</span>
        </span>
      )}
    </Link>
  );
}
