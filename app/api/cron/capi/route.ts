import { NextRequest, NextResponse } from "next/server";
import { drainCapiOutbox, replayFailedCapiEvents } from "@/lib/meta/capi";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * CAPI outbox worker endpoint.
 *
 * GET  /api/cron/capi            — deliver up to 25 PENDING events
 * GET  /api/cron/capi?replay=1   — first re-queue FAILED events, then deliver
 *
 * Point a scheduler at this (vercel.json cron, GitHub Actions, or any
 * curl-in-a-loop) every few minutes. If CRON_SECRET is set, requests must
 * carry it as `Authorization: Bearer <secret>` (Vercel Cron does this
 * automatically) — otherwise the endpoint is open, which is fine for local
 * dev only.
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (secret) {
    const auth = req.headers.get("authorization");
    if (auth !== `Bearer ${secret}`) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  let replayed = 0;
  if (req.nextUrl.searchParams.get("replay")) {
    replayed = await replayFailedCapiEvents();
  }

  const result = await drainCapiOutbox();
  return NextResponse.json({ ...result, replayed });
}
