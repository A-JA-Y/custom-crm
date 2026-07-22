import { NextRequest } from "next/server";
import twilio from "twilio";
import { prisma } from "@/lib/prisma";
import { appendTimeline } from "@/lib/timeline";
import { validateTwilioRequest } from "@/lib/twilio/validate";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const xml = (body: string) =>
  new Response(body, { status: 200, headers: { "Content-Type": "text/xml" } });

const rejectTwiml = (message: string) => {
  const vr = new twilio.twiml.VoiceResponse();
  vr.say(message);
  vr.hangup();
  return xml(vr.toString());
};

/**
 * TwiML App Voice Request URL. Twilio POSTs here (form-encoded) the moment
 * the browser calls device.connect().
 *
 * Security model:
 *   • The request is signature-validated against TWILIO_AUTH_TOKEN.
 *   • The agent identity comes from From="client:{userId}" — set by the
 *     signed access token, not by anything the browser can forge.
 *   • The browser sends ONLY a leadId. The server dials the lead's number
 *     of record — the dialer can't be repurposed to call arbitrary numbers.
 */
export async function POST(req: NextRequest) {
  const form = await req.formData();
  const params = Object.fromEntries(
    [...form.entries()].map(([k, v]) => [k, String(v)]),
  ) as Record<string, string>;

  if (
    !validateTwilioRequest(
      "/api/twilio/voice",
      params,
      req.headers.get("x-twilio-signature"),
    )
  ) {
    return new Response("Invalid signature", { status: 403 });
  }

  const callerId = process.env.TWILIO_CALLER_ID;
  if (!callerId) return rejectTwiml("Calling is not configured.");

  const userId = params.From?.startsWith("client:")
    ? params.From.slice("client:".length)
    : null;
  const leadId = params.leadId;

  if (!userId || !leadId) {
    return rejectTwiml("Missing call context.");
  }

  const [user, lead] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { id: true, email: true } }),
    prisma.lead.findUnique({ where: { id: leadId } }),
  ]);

  if (!user) return rejectTwiml("Unknown agent.");
  if (!lead?.phone || !/^\+\d{7,15}$/.test(lead.phone)) {
    return rejectTwiml("This lead has no valid phone number.");
  }

  // Parent (browser) leg SID — status callbacks for the dialed leg arrive
  // with ParentCallSid pointing back at this value.
  const parentCallSid = params.CallSid;

  await prisma.call.create({
    data: {
      leadId: lead.id,
      userId: user.id,
      twilioCallSid: parentCallSid,
      direction: "OUTBOUND",
      status: "INITIATED",
      fromNumber: callerId,
      toNumber: lead.phone,
    },
  });

  await appendTimeline(lead.id, {
    event: "Call Placed",
    details: `Outbound call to ${lead.phone}`,
    meta: { callSid: parentCallSid, agentId: user.id, agent: user.email },
  });

  const vr = new twilio.twiml.VoiceResponse();
  const dial = vr.dial({
    callerId,
    // Browser hears real ringback; the bridge (and billing) starts on answer.
    answerOnBridge: true,
    // Recording is off by default on purpose — enable only after checking
    // call-recording consent rules for your region (two-party consent etc.).
  });
  dial.number(
    {
      statusCallback: `${process.env.APP_URL}/api/twilio/status`,
      statusCallbackMethod: "POST",
      statusCallbackEvent: ["initiated", "ringing", "answered", "completed"],
    },
    lead.phone,
  );

  return xml(vr.toString());
}