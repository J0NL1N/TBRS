import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <h1 className="text-2xl font-semibold tracking-tight">Page not found</h1>
      <p className="mt-2 text-sm text-slate-600">
        It may not exist, or the feature may not be switched on at this rollout stage.
      </p>
      <Link href="/" className="btn btn-primary mt-6">
        Back to benches
      </Link>
    </div>
  );
}
