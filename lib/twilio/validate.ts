import twilio from "twilio";

/**
 * Validates X-Twilio-Signature for webhook requests.
 *
 * The signature is HMAC'd over the EXACT public URL Twilio hit plus the POST
 * params — behind ngrok/proxies req.url reports localhost, so we rebuild the
 * URL from APP_URL. If APP_URL drifts from the URL configured in the TwiML
 * App (scheme, host, trailing slash), validation fails: keep them identical.
 *
 * TWILIO_VALIDATE_WEBHOOKS=false skips the check for local experiments —
 * never ship that to production.
 */
export function validateTwilioRequest(
  pathname: string,
  params: Record<string, string>,
  signature: string | null,
): boolean {
  if (process.env.TWILIO_VALIDATE_WEBHOOKS === "false") {
    console.warn("[twilio] signature validation DISABLED — dev only");
    return true;
  }

  const authToken = process.env.TWILIO_AUTH_TOKEN;
  if (!authToken || !signature) return false;

  const url = `${process.env.APP_URL}${pathname}`;
  return twilio.validateRequest(authToken, signature, url, params);
}