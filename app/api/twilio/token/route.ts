import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import twilio from "twilio";
import { authOptions } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Mints a short-lived Twilio ACCESS TOKEN for the browser Voice SDK.
 *
 * Note: "Capability Tokens" are the legacy twilio.js 1.x mechanism —
 * @twilio/voice-sdk (2.x) requires an AccessToken + VoiceGrant, signed with
 * an API Key SID/Secret (Console → Account → API keys), NOT the account
 * auth token. identity = our user id, which Twilio echoes back to the voice
 * webhook as From="client:{identity}" — that's how calls get attributed to
 * an agent without trusting anything the browser sends.
 */
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const {
    TWILIO_ACCOUNT_SID,
    TWILIO_API_KEY_SID,
    TWILIO_API_KEY_SECRET,
    TWILIO_TWIML_APP_SID,
  } = process.env;

  if (
    !TWILIO_ACCOUNT_SID ||
    !TWILIO_API_KEY_SID ||
    !TWILIO_API_KEY_SECRET ||
    !TWILIO_TWIML_APP_SID
  ) {
    return NextResponse.json(
      { error: "Twilio is not configured on the server" },
      { status: 503 },
    );
  }

  const AccessToken = twilio.jwt.AccessToken;
  const token = new AccessToken(
    TWILIO_ACCOUNT_SID,
    TWILIO_API_KEY_SID,
    TWILIO_API_KEY_SECRET,
    { identity: session.user.id, ttl: 3600 },
  );

  token.addGrant(
    new AccessToken.VoiceGrant({
      outgoingApplicationSid: TWILIO_TWIML_APP_SID,
      incomingAllow: false, // outbound-only dialer
    }),
  );

  return NextResponse.json({ token: token.toJwt(), identity: session.user.id });
}