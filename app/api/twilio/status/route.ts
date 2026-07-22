import { NextRequest } from "next/server";
import { CallStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { appendTimeline } from "@/lib/timeline";
import { validateTwilioRequest } from "@/lib/twilio/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Twilio status callbacks for the DIALED (child) leg. This route — not the
 * browser — is the source of truth for call metadata: a closed tab can't
 * lose a log, and durations are Twilio's billing-grade numbers.
 *
 * Correlation: the child leg posts ParentCallSid = the browser leg's
 * CallSid, which the voice route stored on CallLog.twilioCallSid.
 */

const STATUS_MAP: Record<string, CallStatus> = {
  initiated: "INITIATED",
  ringing: "RINGING",
  "in-progress": "IN_PROGRESS",
  answered: "IN_PROGRESS",
  completed: "COMPLETED",
  busy: "BUSY",
  "no-answer": "NO_ANSWER",
  failed: "FAILED",
  canceled: "CANCELED",
};

const TERMINAL: CallStatus[] = [
  "COMPLETED",
  "BUSY",
  "NO_ANSWER",
  "FAILED",
  "CANCELED",
];

function formatDuration(totalSec: number): string {
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return m > 0 ? `${m}m ${s.toString().padStart(2, "0")}s` : `${s}s`;
}

export async function POST(req: NextRequest) {
  const form = await req.formData();
  const params = Object.fromEntries(
    [...form.entries()].map(([k, v]) => [k, String(v)]),
  ) as Record<string, string>;

  if (
    !validateTwilioRequest(
      "/api/twilio/status",
      params,
      req.headers.get("x-twilio-signature"),
    )
  ) {
    return new Response("Invalid signature", { status: 403 });
  }

  const parentSid = params.ParentCallSid ?? params.CallSid;
  const mapped = STATUS_MAP[params.CallStatus];
  if (!parentSid || !mapped) return new Response(null, { status: 204 });

  const call = await prisma.call.findUnique({
    where: { twilioCallSid: parentSid },
  });
  if (!call) {
    console.warn(`[twilio-status] no CallLog for parent SID ${parentSid}`);
    return new Response(null, { status: 204 });
  }

  const isTerminal = TERMINAL.includes(mapped);
  const durationSec = params.CallDuration
    ? parseInt(params.CallDuration, 10)
    : null;

  // Callbacks can arrive out of order — never let a late "ringing" overwrite
  // a terminal status.
  if (TERMINAL.includes(call.status) && !isTerminal) {
    return new Response(null, { status: 204 });
  }

  await prisma.call.update({
    where: { id: call.id },
    data: {
      status: mapped,
      ...(mapped === "IN_PROGRESS" &&
        !call.startedAt && { startedAt: new Date() }),
      ...(isTerminal && {
        endedAt: new Date(),
        ...(durationSec !== null && { durationSec }),
      }),
      ...(params.RecordingUrl && { recordingUrl: params.RecordingUrl }),
    },
  });

  if (isTerminal && !TERMINAL.includes(call.status)) {
    const outcome = mapped.toLowerCase().replace("_", " ");
    const talkTime =
      mapped === "COMPLETED" && durationSec !== null
        ? ` · ${formatDuration(durationSec)}`
        : "";

    await appendTimeline(call.leadId, {
      event: "Call Ended",
      details: `Outbound call — ${outcome}${talkTime}`,
      meta: {
        callSid: parentSid,
        agentId: call.userId,
        outcome: mapped,
        durationSec,
      },
    });
  }

  // Phase 5 (realtime): broadcast("call.updated", …) here.

  return new Response(null, { status: 204 });
}