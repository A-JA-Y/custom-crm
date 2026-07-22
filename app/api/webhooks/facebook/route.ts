import { NextRequest, NextResponse } from "next/server";
import { verifyMetaSignature } from "@/lib/meta/verify-signature";
import { ingestLeadgen } from "@/lib/meta/leadgen";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Meta webhook endpoint for `leadgen` events.
 *
 * GET  — the one-time verification handshake. Meta calls with hub.mode,
 *        hub.verify_token, hub.challenge; we echo the challenge iff the token
 *        matches FACEBOOK_WEBHOOK_VERIFY_TOKEN.
 * POST — lead notifications. We verify X-Hub-Signature-256 over the RAW body,
 *        then fan out each leadgen change to idempotent ingestion.
 */

export async function GET(req: NextRequest) {
  const params = req.nextUrl.searchParams;
  const mode = params.get("hub.mode");
  const token = params.get("hub.verify_token");
  const challenge = params.get("hub.challenge");

  if (
    mode === "subscribe" &&
    token &&
    token === process.env.FACEBOOK_WEBHOOK_VERIFY_TOKEN
  ) {
    return new Response(challenge ?? "", { status: 200 });
  }
  return new Response("Forbidden", { status: 403 });
}

type LeadgenChange = {
  field: string;
  value?: {
    leadgen_id?: string;
    page_id?: string;
    form_id?: string;
    ad_id?: string;
    created_time?: number;
  };
};

type WebhookBody = {
  object?: string;
  entry?: { id: string; time: number; changes?: LeadgenChange[] }[];
};

export async function POST(req: NextRequest) {
  // Signature must be checked over the exact bytes Meta signed.
  const rawBody = await req.text();
  if (!verifyMetaSignature(rawBody, req.headers.get("x-hub-signature-256"))) {
    return new Response("Invalid signature", { status: 403 });
  }

  let body: WebhookBody;
  try {
    body = JSON.parse(rawBody) as WebhookBody;
  } catch {
    return new Response("Bad JSON", { status: 400 });
  }

  if (body.object !== "page") {
    // Ack anything we don't handle so Meta doesn't keep retrying it.
    return NextResponse.json({ received: true });
  }

  const jobs: Promise<unknown>[] = [];
  for (const entry of body.entry ?? []) {
    for (const change of entry.changes ?? []) {
      if (change.field !== "leadgen" || !change.value?.leadgen_id) continue;
      const v = change.value;
      jobs.push(
        ingestLeadgen({
          leadgenId: v.leadgen_id!,
          pageId: v.page_id ?? entry.id,
          formId: v.form_id,
          adId: v.ad_id,
          createdTime: v.created_time,
        }).catch((err) =>
          // One bad lead must not fail the batch — Meta would retry the WHOLE
          // payload and re-ingest the good ones. Log and move on.
          console.error(
            `[fb-webhook] ingest failed for leadgen ${v.leadgen_id}:`,
            err instanceof Error ? err.message : err,
          ),
        ),
      );
    }
  }

  // Ack fast; ingestion continues in the same invocation. Meta expects a 200
  // within ~20s or it retries.
  await Promise.allSettled(jobs);
  return NextResponse.json({ received: true });
}
