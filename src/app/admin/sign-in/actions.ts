"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  ADMIN_SESSION_SECONDS,
  adminKeyMatches,
  adminMode,
  COOKIE_ADMIN,
  encodeAdminSession,
  safeReturnPath,
} from "@/lib/admin-auth";
import { isEnabled } from "@/lib/config";
import { href } from "@/lib/params";

export async function signIn(form: FormData): Promise<void> {
  if (!isEnabled("admin") || adminMode() === "disabled") redirect("/admin/sign-in");
  const next = safeReturnPath(form.get("next"));
  const name = String(form.get("name") ?? "").trim();
  if (!name || name.length > 100) redirect(href("/admin/sign-in", { next, error: "name" }));
  if (!adminKeyMatches(String(form.get("key") ?? ""))) redirect(href("/admin/sign-in", { next, error: "key" }));

  (await cookies()).set(COOKIE_ADMIN, encodeAdminSession(name), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: ADMIN_SESSION_SECONDS,
  });
  redirect(next);
}

export async function signOut(): Promise<void> {
  (await cookies()).delete(COOKIE_ADMIN);
  redirect("/");
}
