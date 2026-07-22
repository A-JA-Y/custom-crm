import crypto from "crypto";
import type { CapiEvent, Lead, Prisma } from "@prisma/client";
import { LeadStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { decrypt } from "@/lib/crypto";
import { appendTimeline } from "@/lib/timeline";

const GRAPH_VERSION = process.env.META_GRAPH_VERSION ?? "v20.0";

/** Give up on an event after this many delivery attempts (then FAILED, replayable). */
const MAX_ATTEMPTS = 5;

/**
 * Which pipeline stage fires which conversion event.
 *
 * NEW sends nothing — Meta already recorded the Lead when the form was
 * submitted. WON sends "Purchase" when a deal value is tracked (currency +
 * value are required by Meta for Purchase), else a custom event.
 */
export const STATUS_TO_CAPI_EVENT: Partial<Record<LeadStatus, string>> = {
  CONTACTED: "Contact",
  QUALIFIED: "LeadQualified",
  PROPOSAL: "ProposalSent",
  WON: "OpportunityWon",
};

const sha256 = (value: string) =>
  crypto.createHash("sha256").update(value).digest("hex");

/**
 * Pixel config resolution: env vars win (simple single-tenant installs),
 * otherwise the most recently updated connected account that has both a
 * pixel and a CAPI token (Settings → Integrations).
 */
async function getCapiConfig(): Promise<{
  pixelId: string;
  accessToken: string;
} | null> {
  if (process.env.META_PIXEL_ID && process.env.META_CAPI_TOKEN) {
    return {
      pixelId: process.env.META_PIXEL_ID,
      accessToken: process.env.META_CAPI_TOKEN,
    };
  }

  const account = await prisma.connectedFacebookAccount.findFirst({
    where: { pixelId: { not: null }, capiAccessTokenEnc: { not: null } },
    orderBy: { updatedAt: "desc" },
  });
  if (!account?.pixelId || !account.capiAccessTokenEnc) return null;

  return {
    pixelId: account.pixelId,
    accessToken: decrypt(account.capiAccessTokenEnc),
  };
}

/** Token for a specific pixel — env override first, then the owning account. */
async function getTokenForPixel(pixelId: string): Promise<string | null> {
  if (process.env.META_PIXEL_ID === pixelId && process.env.META_CAPI_TOKEN) {
    return process.env.META_CAPI_TOKEN;
  }
  const account = await prisma.connectedFacebookAccount.findFirst({
    where: { pixelId, capiAccessTokenEnc: { not: null } },
    orderBy: { updatedAt: "desc" },
  });
  return account?.capiAccessTokenEnc
    ? decrypt(account.capiAccessTokenEnc)
    : null;
}

/**
 * Builds the Conversions API request body for a lead's status change.
 *
 * Matching strategy, strongest first:
 *   • user_data.lead_id  — the PLAINTEXT numeric leadgen_id. For leads that
 *     came from Lead Ads this is Meta's primary CRM match key. Do not hash.
 *   • em / ph            — SHA-256 of normalized email (trim+lowercase) and
 *     phone (digits only, country code included).
 *   • external_id        — hashed internal lead id, a weak tiebreaker.
 *
 * action_source: "crm" is NOT a valid value and Meta rejects it. CRM-origin
 * events use action_source "system_generated", and the CRM provenance goes
 * in custom_data.event_source / lead_event_source instead.
 */
function buildEventBody(
  lead: Lead,
  eventName: string,
  eventId: string,
  previousStatus?: LeadStatus,
) {
  const user_data: Record<string, unknown> = {
    ...(lead.fbLeadgenId && { lead_id: Number(lead.fbLeadgenId) }),
    ...(lead.email && { em: [sha256(lead.email.trim().toLowerCase())] }),
    ...(lead.phone && { ph: [sha256(lead.phone.replace(/\D/g, ""))] }),
    external_id: [sha256(lead.id)],
  };

  return {
    data: [
      {
        event_name: eventName,
        event_time: Math.floor(Date.now() / 1000),
        // One id per logical status change, REUSED across retries — Meta
        // dedupes on (event_name, event_id), which also covers the case
        // where a browser pixel fires the same logical event.
        event_id: eventId,
        action_source: "system_generated",
        user_data,
        custom_data: {
          event_source: "crm",
          lead_event_source: "CustomCRM",
          lead_status: lead.status,
          ...(previousStatus && { previous_lead_status: previousStatus }),
          ...(lead.campaignName && { campaign_name: lead.campaignName }),
          ...(lead.status === "WON" &&
            lead.dealValue != null && {
              value: lead.dealValue,
              currency: lead.currency ?? "INR",
            }),
        },
      },
    ],
  };
}

/**
 * OUTBOX WRITE — called INSIDE the status-change transaction. Persists a
 * PENDING CapiEvent alongside the lead update, so a conversion is never lost
 * even if Meta is down: the row commits with the status change and a worker
 * (drainCapiOutbox) delivers it with retries + replay.
 *
 * Returns the created event id, or null when the stage doesn't map to an
 * event or no pixel is configured yet.
 */
export async function queueLeadStatusEvent(
  tx: Prisma.TransactionClient,
  lead: Lead,
  opts: { previousStatus?: LeadStatus } = {},
): Promise<string | null> {
  const eventName = STATUS_TO_CAPI_EVENT[lead.status];
  if (!eventName) return null;

  const config = await getCapiConfig();
  if (!config) {
    console.warn(
      `[capi] no pixel configured (META_PIXEL_ID/META_CAPI_TOKEN or Settings → Integrations) — skipping ${eventName} for lead ${lead.id}`,
    );
    return null;
  }

  const eventId = crypto.randomUUID();
  const body = buildEventBody(lead, eventName, eventId, opts.previousStatus);

  const created = await tx.capiEvent.create({
    data: {
      leadId: lead.id,
      pixelId: config.pixelId,
      eventName,
      eventId,
      payload: body as unknown as Prisma.InputJsonValue,
      status: "PENDING",
    },
  });
  return created.id;
}

/** One delivery attempt for one outbox row. Updates the row either way. */
async function deliverCapiEvent(event: CapiEvent): Promise<boolean> {
  const accessToken = await getTokenForPixel(event.pixelId);
  if (!accessToken) {
    await prisma.capiEvent.update({
      where: { id: event.id },
      data: {
        attempts: { increment: 1 },
        lastError: `No CAPI access token available for pixel ${event.pixelId}`,
        ...(event.attempts + 1 >= MAX_ATTEMPTS && { status: "FAILED" }),
      },
    });
    return false;
  }

  // test_event_code is appended at SEND time (not stored) so toggling the
  // env var affects queued events too.
  const body = {
    ...(event.payload as Record<string, unknown>),
    ...(process.env.META_CAPI_TEST_EVENT_CODE && {
      test_event_code: process.env.META_CAPI_TEST_EVENT_CODE,
    }),
  };

  const url = `https://graph.facebook.com/${GRAPH_VERSION}/${event.pixelId}/events?access_token=${encodeURIComponent(accessToken)}`;

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });
    const json = (await res.json().catch(() => ({}))) as {
      error?: { message?: string };
      fbtrace_id?: string;
    };
    if (!res.ok || json.error) {
      throw new Error(json.error?.message ?? `HTTP ${res.status}`);
    }

    await prisma.capiEvent.update({
      where: { id: event.id },
      data: {
        status: "SENT",
        attempts: { increment: 1 },
        sentAt: new Date(),
        fbtraceId: json.fbtrace_id ?? null,
        lastError: null,
      },
    });
    await appendTimeline(event.leadId, {
      event: "CAPI Event Sent",
      details: event.eventName,
      meta: { eventName: event.eventName, eventId: event.eventId },
    });
    console.log(
      `[capi] ${event.eventName} sent for lead ${event.leadId} (fbtrace_id=${json.fbtrace_id ?? "n/a"})`,
    );
    return true;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const exhausted = event.attempts + 1 >= MAX_ATTEMPTS;
    await prisma.capiEvent.update({
      where: { id: event.id },
      data: {
        attempts: { increment: 1 },
        lastError: message,
        ...(exhausted && { status: "FAILED" }),
      },
    });
    console.error(
      `[capi] ${event.eventName} attempt ${event.attempts + 1}/${MAX_ATTEMPTS} failed for lead ${event.leadId}: ${message}`,
    );
    return false;
  }
}

/**
 * OUTBOX DRAIN — delivers PENDING events oldest-first. Called post-commit
 * (fire-and-forget) after each status change for low latency, and by the
 * cron route (/api/cron/capi) as the reliability backstop that retries
 * anything a crashed/slow invocation left behind.
 */
export async function drainCapiOutbox(limit = 25): Promise<{
  sent: number;
  failed: number;
  remaining: number;
}> {
  const pending = await prisma.capiEvent.findMany({
    where: { status: "PENDING" },
    orderBy: { createdAt: "asc" },
    take: limit,
  });

  let sent = 0;
  for (const event of pending) {
    if (await deliverCapiEvent(event)) sent++;
  }

  const remaining = await prisma.capiEvent.count({
    where: { status: "PENDING" },
  });
  return { sent, failed: pending.length - sent, remaining };
}

/** Re-queue FAILED events (manual replay from the cron route). */
export async function replayFailedCapiEvents(): Promise<number> {
  const { count } = await prisma.capiEvent.updateMany({
    where: { status: "FAILED" },
    data: { status: "PENDING", attempts: 0 },
  });
  return count;
}
