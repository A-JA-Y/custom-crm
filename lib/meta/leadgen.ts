import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { decrypt } from "@/lib/crypto";
import { appendTimeline } from "@/lib/timeline";

const GRAPH_VERSION = process.env.META_GRAPH_VERSION ?? "v20.0";
const GRAPH = `https://graph.facebook.com/${GRAPH_VERSION}`;

/** Raw shape of a Graph API leadgen record (only the fields we read). */
type GraphLead = {
  id: string;
  created_time?: string;
  field_data?: { name: string; values: string[] }[];
  ad_id?: string;
  ad_name?: string;
  adset_id?: string;
  campaign_id?: string;
  campaign_name?: string;
  form_id?: string;
};

/**
 * A webhook change entry only carries the leadgen_id — the actual answers live
 * behind the Graph API, fetched with a Page access token. We look up the
 * connected account by pageId, decrypt its token (Page token preferred, user
 * long-lived token as fallback), and pull the full record.
 */
async function resolvePageAccount(pageId: string) {
  const account = await prisma.connectedFacebookAccount.findFirst({
    where: { pageId },
    orderBy: { updatedAt: "desc" },
  });
  if (!account) return null;

  const encrypted = account.pageAccessTokenEnc ?? account.longLivedTokenEnc;
  return { account, token: decrypt(encrypted) };
}

async function fetchLeadFromGraph(
  leadgenId: string,
  accessToken: string,
): Promise<GraphLead> {
  const fields = [
    "id",
    "created_time",
    "field_data",
    "ad_id",
    "ad_name",
    "adset_id",
    "campaign_id",
    "campaign_name",
    "form_id",
  ].join(",");

  const url = `${GRAPH}/${leadgenId}?fields=${fields}&access_token=${encodeURIComponent(accessToken)}`;
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) {
    throw new Error(
      `Graph lead fetch failed (${res.status}): ${await res.text()}`,
    );
  }
  return res.json() as Promise<GraphLead>;
}

/** Pull a value out of field_data by trying several known field-name aliases. */
function pickField(
  fieldData: GraphLead["field_data"],
  aliases: string[],
): string | null {
  if (!fieldData) return null;
  for (const alias of aliases) {
    const match = fieldData.find(
      (f) => f.name.toLowerCase() === alias.toLowerCase(),
    );
    const value = match?.values?.[0]?.trim();
    if (value) return value;
  }
  return null;
}

/** Best-effort E.164 normalization: keep a leading +, strip everything else. */
function normalizePhone(raw: string | null): string | null {
  if (!raw) return null;
  const digits = raw.replace(/[^\d+]/g, "");
  if (!digits) return null;
  return digits.startsWith("+") ? digits : `+${digits}`;
}

/**
 * Idempotently ingest a Lead Ads submission. Safe to call repeatedly for the
 * same leadgen_id — Meta retries webhooks and we upsert on the unique
 * fbLeadgenId, so duplicates collapse to a single row. Returns the lead id, or
 * null if we couldn't resolve a token for the Page (logged, not thrown, so one
 * bad Page doesn't fail a batched webhook).
 */
export async function ingestLeadgen(input: {
  leadgenId: string;
  pageId: string;
  formId?: string;
  adId?: string;
  createdTime?: number;
}): Promise<string | null> {
  const resolved = await resolvePageAccount(input.pageId);
  if (!resolved) {
    console.warn(
      `[leadgen] no connected account for page ${input.pageId} — cannot fetch lead ${input.leadgenId}`,
    );
    return null;
  }

  const graphLead = await fetchLeadFromGraph(input.leadgenId, resolved.token);
  const fd = graphLead.field_data;

  const composedName =
    [pickField(fd, ["first_name"]), pickField(fd, ["last_name"])]
      .filter(Boolean)
      .join(" ")
      .trim() || null;
  const fullName = pickField(fd, ["full_name", "name"]) ?? composedName;

  const data: Prisma.LeadUncheckedCreateInput = {
    fullName,
    email: pickField(fd, ["email"]),
    phone: normalizePhone(pickField(fd, ["phone_number", "phone"])),
    source: "FACEBOOK_LEAD_AD",
    fbLeadgenId: graphLead.id,
    fbFormId: graphLead.form_id ?? input.formId ?? null,
    fbPageId: input.pageId,
    adId: graphLead.ad_id ?? input.adId ?? null,
    adName: graphLead.ad_name ?? null,
    adsetId: graphLead.adset_id ?? null,
    campaignId: graphLead.campaign_id ?? null,
    campaignName: graphLead.campaign_name ?? null,
    rawFields: (fd ?? []) as Prisma.InputJsonValue,
    fbAccountId: resolved.account.id,
    status: "NEW",
  };

  const lead = await prisma.lead.upsert({
    where: { fbLeadgenId: graphLead.id },
    create: data,
    // Never clobber CRM-side edits (status, owner, notes) on a webhook retry —
    // only refresh the raw provenance.
    update: {
      rawFields: data.rawFields,
      adName: data.adName,
      campaignName: data.campaignName,
    },
  });

  // Only log "Lead Created" on the first ingestion (empty timeline).
  const isNew =
    !Array.isArray(lead.timeline) || (lead.timeline as unknown[]).length === 0;
  if (isNew) {
    await appendTimeline(lead.id, {
      event: "Lead Created",
      details: graphLead.campaign_name
        ? `From campaign "${graphLead.campaign_name}"`
        : "From Facebook Lead Ad",
      meta: { source: "facebook_lead_ad", leadgenId: graphLead.id },
    });
  }

  return lead.id;
}
