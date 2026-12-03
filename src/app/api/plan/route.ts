import type { NextRequest } from "next/server";
import { buildPlan, PlanError } from "@/lib/build-plan";
import { parsePlanParams } from "@/lib/params";

export const maxDuration = 60;

/** The full plan as JSON: every number with the source id it came from. */
export async function GET(req: NextRequest) {
  const p = parsePlanParams(req.nextUrl.searchParams);
  if (!p.ok) return Response.json({ error: "invalid-input", message: p.message }, { status: 400 });
  try {
    return Response.json(await buildPlan(p.value), { headers: { "cache-control": "no-store" } });
  } catch (e) {
    if (e instanceof PlanError) return Response.json({ error: e.code, message: e.message }, { status: e.code === "invalid-input" ? 400 : 422 });
    return Response.json({ error: "upstream", message: "A data source didn't answer. Try again in a moment." }, { status: 502 });
  }
}
