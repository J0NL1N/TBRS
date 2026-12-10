// Runtime switches: which increments are visible, and where data comes from.
import { notFound } from "next/navigation";

export type FeatureKey = "labs" | "availability" | "booking" | "calendar" | "myBookings" | "admin" | "plan";

export type Feature = {
  key: FeatureKey;
  stage: number;
  label: string;
  href: string;
  summary: string;
  /** Shown as a top-level navigation tab. */
  nav: boolean;
};

/** The increments, in rollout order. ROLLOUT_STAGE=n switches on stages 1..n. */
export const FEATURES: Feature[] = [
  { key: "labs", stage: 1, label: "Labs", href: "/", summary: "Labs and their benches, with operational status", nav: true },
  { key: "availability", stage: 2, label: "Availability", href: "/availability", summary: "Find free benches for a time window", nav: true },
  { key: "booking", stage: 3, label: "Book", href: "/book", summary: "Book a bench, with a scheduling assistant that shows conflicts", nav: true },
  { key: "calendar", stage: 4, label: "Calendar", href: "/calendar", summary: "All-bench schedule, day and week", nav: true },
  { key: "myBookings", stage: 5, label: "My bookings", href: "/my-bookings", summary: "Look up, cancel and withdraw by email", nav: true },
  { key: "admin", stage: 6, label: "Admin", href: "/admin", summary: "Conflict requests and adjudication, bench status, program priority", nav: true },
  { key: "plan", stage: 7, label: "Strategic plan", href: "/calendar/plan", summary: "Planned program efforts by bench and month, under Calendar", nav: false },
];

export const MAX_STAGE = FEATURES.length;

export function rolloutStage(): number {
  const n = Number.parseInt(process.env.ROLLOUT_STAGE ?? "", 10);
  if (!Number.isFinite(n)) return MAX_STAGE;
  return Math.min(Math.max(n, 1), MAX_STAGE);
}

export function isEnabled(key: FeatureKey): boolean {
  const feature = FEATURES.find((f) => f.key === key);
  return !!feature && feature.stage <= rolloutStage();
}

/** Call at the top of a page: a feature that is not rolled out yet is a 404. */
export function requireFeature(key: FeatureKey): void {
  if (!isEnabled(key)) notFound();
}

export type DataSourceKind = "mock" | "postgres";

/** Postgres when DATABASE_URL is set, otherwise mock. DATA_SOURCE overrides. */
export function dataSource(): DataSourceKind {
  const forced = process.env.DATA_SOURCE?.trim().toLowerCase();
  if (forced === "mock" || forced === "postgres") return forced;
  return process.env.DATABASE_URL?.trim() ? "postgres" : "mock";
}

export const COOKIE_EMAIL = "tb_email";
export const COOKIE_NAME = "tb_name";
