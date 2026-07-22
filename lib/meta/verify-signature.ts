import crypto from "crypto";

/**
 * Verifies Meta's X-Hub-Signature-256 header:
 *   sha256=HEX( HMAC-SHA256(app_secret, raw_request_body) )
 *
 * Notes:
 * • Must run over the RAW body string — parse JSON only after this passes.
 * • timingSafeEqual throws on unequal lengths, so compare lengths first
 *   (invalid hex in the header also yields a short buffer → rejected).
 */
export function verifyMetaSignature(
  rawBody: string,
  signatureHeader: string | null,
): boolean {
  const secret = process.env.FACEBOOK_CLIENT_SECRET;
  if (!secret) {
    console.error("[fb-webhook] FACEBOOK_CLIENT_SECRET is not set");
    return false;
  }
  if (!signatureHeader?.startsWith("sha256=")) return false;

  const expected = crypto
    .createHmac("sha256", secret)
    .update(rawBody, "utf8")
    .digest("hex");

  const provided = signatureHeader.slice("sha256=".length);
  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(provided, "hex");

  return a.length === b.length && crypto.timingSafeEqual(a, b);
}