// Stand-in admin access until Active Directory roles (Phase 2).
//
// ADMIN_KEY set:      admins sign in with that shared key.
// ADMIN_KEY not set:  in development, anyone can open the admin pages after
//                     giving their name; in production they are switched off.
//
// The admin's name is kept in a signed cookie and recorded on every decision.
import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";

export const COOKIE_ADMIN = "tb_admin";
export const ADMIN_SESSION_SECONDS = 12 * 60 * 60;

export type AdminMode = "open" | "key" | "disabled";
export type AdminSession = { name: string };

export function adminMode(): AdminMode {
  if (process.env.ADMIN_KEY?.trim()) return "key";
  return process.env.NODE_ENV === "production" ? "disabled" : "open";
}

function secret(): string {
  return process.env.ADMIN_KEY?.trim() || "open-mode-development-only";
}

function sign(payload: string): string {
  return createHmac("sha256", secret()).update(payload).digest("base64url");
}

function sameText(a: string, b: string): boolean {
  const ha = createHmac("sha256", "compare").update(a).digest();
  const hb = createHmac("sha256", "compare").update(b).digest();
  return timingSafeEqual(ha, hb);
}

export function encodeAdminSession(name: string): string {
  const payload = Buffer.from(JSON.stringify({ name, mode: adminMode(), at: Date.now() })).toString("base64url");
  return `${payload}.${sign(payload)}`;
}

export function decodeAdminSession(value: string | undefined): AdminSession | null {
  if (!value || adminMode() === "disabled") return null;
  const [payload, mac] = value.split(".");
  if (!payload || !mac || !sameText(mac, sign(payload))) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (data.mode !== adminMode() || typeof data.name !== "string" || !data.name.trim()) return null;
    if (typeof data.at !== "number" || Date.now() - data.at > ADMIN_SESSION_SECONDS * 1000) return null;
    return { name: data.name };
  } catch {
    return null;
  }
}

/** True if the key is right, or if no key is needed. */
export function adminKeyMatches(input: string): boolean {
  const mode = adminMode();
  if (mode === "open") return true;
  if (mode === "disabled") return false;
  return sameText(input, process.env.ADMIN_KEY!.trim());
}

export async function getAdmin(): Promise<AdminSession | null> {
  return decodeAdminSession((await cookies()).get(COOKIE_ADMIN)?.value);
}

/** Use at the top of an admin page or action. Sends anyone else to sign in. */
export async function requireAdmin(returnTo = "/admin"): Promise<AdminSession> {
  const admin = await getAdmin();
  if (!admin) redirect(`/admin/sign-in?next=${encodeURIComponent(returnTo)}`);
  return admin;
}

/** Only same-site paths, so the sign-in page cannot redirect elsewhere. */
export function safeReturnPath(value: unknown): string {
  return typeof value === "string" && value.startsWith("/") && !value.startsWith("//") && !value.startsWith("/\\")
    ? value
    : "/admin";
}

/**
 * For API routes: the X-Admin-Key header when ADMIN_KEY is set, and an
 * optional X-Admin-Name recorded on decisions.
 */
export function adminFromRequest(request: Request): AdminSession | null {
  const mode = adminMode();
  if (mode === "disabled") return null;
  const name = request.headers.get("x-admin-name")?.trim().slice(0, 100) || "api";
  if (mode === "open") return { name };
  return adminKeyMatches(request.headers.get("x-admin-key") ?? "") ? { name } : null;
}
