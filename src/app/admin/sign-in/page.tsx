// Sign-in for lab admins until Active Directory roles arrive.
import { redirect } from "next/navigation";
import { adminMode, getAdmin, safeReturnPath } from "@/lib/admin-auth";
import { requireFeature } from "@/lib/config";
import { first, type SearchParams } from "@/lib/params";
import { signIn } from "./actions";

export const metadata = { title: "Admin sign-in" };

const ERRORS: Record<string, string> = {
  name: "Enter your name. It is recorded on every decision you make.",
  key: "That admin key is not right.",
};

export default async function AdminSignInPage({ searchParams }: { searchParams: Promise<SearchParams> }) {
  requireFeature("admin");
  const sp = await searchParams;
  const next = safeReturnPath(first(sp.next));
  const mode = adminMode();
  if (mode !== "disabled" && (await getAdmin())) redirect(next);
  const error = ERRORS[first(sp.error) ?? ""];

  return (
    <div className="mx-auto max-w-md space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Admin sign-in</h1>
        <p className="mt-1 text-sm text-slate-600">
          Lab admins decide conflicting requests, set bench status and program priority, and keep the strategic plan.
        </p>
      </div>

      {mode === "disabled" ? (
        <p className="card p-4 text-sm text-slate-700">
          Admin pages are switched off because no admin key is set. Set <code className="text-xs">ADMIN_KEY</code> in
          the environment and restart the app.
        </p>
      ) : (
        <form action={signIn} className="card space-y-4 p-4">
          <input type="hidden" name="next" value={next} />
          {mode === "open" && (
            <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
              No <code className="text-xs">ADMIN_KEY</code> is set, so in development anyone can sign in with just a
              name. Set one in <code className="text-xs">.env.local</code> before sharing this app.
            </p>
          )}
          {error && (
            <p role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-900">
              {error}
            </p>
          )}
          <div>
            <label htmlFor="name" className="label">
              Your name <span className="text-rose-600" aria-hidden>*</span>
            </label>
            <input id="name" name="name" required maxLength={100} autoComplete="name" className="input" />
          </div>
          {mode === "key" && (
            <div>
              <label htmlFor="key" className="label">
                Admin key <span className="text-rose-600" aria-hidden>*</span>
              </label>
              <input id="key" name="key" type="password" required autoComplete="current-password" className="input" />
            </div>
          )}
          <button className="btn btn-primary">Sign in</button>
        </form>
      )}
    </div>
  );
}
