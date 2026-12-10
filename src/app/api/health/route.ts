import { dataSource, FEATURES, rolloutStage } from "@/lib/config";
import { getStore } from "@/lib/data/store";

export async function GET() {
  const stage = rolloutStage();
  const body = {
    status: "ok",
    dataSource: dataSource(),
    rolloutStage: stage,
    features: FEATURES.filter((f) => f.stage <= stage).map((f) => f.key),
  };
  try {
    await getStore().ping();
    return Response.json(body);
  } catch (err) {
    return Response.json(
      { ...body, status: "error", detail: err instanceof Error ? err.message : "Data source unreachable" },
      { status: 503 },
    );
  }
}
