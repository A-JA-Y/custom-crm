import { prisma } from "@/lib/prisma";
import { decrypt } from "@/lib/crypto";

const GRAPH_VERSION = process.env.META_GRAPH_VERSION ?? "v20.0";
const GRAPH = `https://graph.facebook.com/${GRAPH_VERSION}`;

export type FacebookPage = {
  id: string;
  name: string;
  access_token?: string;
  tasks?: string[];
};

/**
 * The signed-in user's connected Facebook account (most recently refreshed).
 * Tokens stay encrypted on the row — call decrypt() only where needed.
 */
export async function getFbAccountForUser(userId: string) {
  return prisma.connectedFacebookAccount.findFirst({
    where: { userId },
    orderBy: { updatedAt: "desc" },
  });
}

/**
 * Lists the Pages the connected user manages, WITH their Page access tokens.
 * Requires the `pages_show_list` scope (App Review for non-role users).
 * The tokens returned here are long-lived because the user token used to
 * fetch them is long-lived.
 */
export async function listPagesWithTokens(
  userTokenEnc: string,
): Promise<FacebookPage[]> {
  const token = decrypt(userTokenEnc);
  const url = `${GRAPH}/me/accounts?fields=id,name,access_token,tasks&limit=100&access_token=${encodeURIComponent(token)}`;
  const res = await fetch(url, { cache: "no-store" });
  const json = (await res.json().catch(() => ({}))) as {
    data?: FacebookPage[];
    error?: { message?: string };
  };
  if (!res.ok || json.error) {
    throw new Error(json.error?.message ?? `Graph /me/accounts failed (${res.status})`);
  }
  return json.data ?? [];
}

/**
 * Subscribes this app to the Page's `leadgen` webhook field so Meta starts
 * delivering leads to /api/webhooks/facebook. Requires pages_manage_metadata
 * (and the webhook product configured in the App Dashboard).
 */
export async function subscribePageToLeadgen(
  pageId: string,
  pageAccessToken: string,
): Promise<void> {
  const url = `${GRAPH}/${pageId}/subscribed_apps`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      subscribed_fields: "leadgen",
      access_token: pageAccessToken,
    }),
    cache: "no-store",
  });
  const json = (await res.json().catch(() => ({}))) as {
    success?: boolean;
    error?: { message?: string };
  };
  if (!res.ok || json.error || json.success === false) {
    throw new Error(
      json.error?.message ?? `subscribed_apps failed (${res.status})`,
    );
  }
}
