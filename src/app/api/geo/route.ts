import { NextResponse } from "next/server";
import { regionOf } from "@/lib/base/geo";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return NextResponse.json(regionOf(req), { headers: { "Cache-Control": "no-store" } });
}
