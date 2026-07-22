import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { decrypt } from "@/lib/crypto";
import { getFbAccountForUser, subscribePageToLeadgen } from "@/lib/meta/pages";

export const runtime = "nodejs";

/**
 * Subscribes the connected Page to `leadgen` webhooks
 * (POST /{page-id}/subscribed_apps). After this, Meta delivers every new
 * Lead Ads submission for the Page to /api/webhooks/facebook.
 */
export async function POST() {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const account = await getFbAccountForUser(session.user.id);
  if (!account?.pageId || !account.pageAccessTokenEnc) {
    return NextResponse.json(
      { error: "Connect a Facebook Page first" },
      { status: 400 },
    );
  }

  try {
    await subscribePageToLeadgen(
      account.pageId,
      decrypt(account.pageAccessTokenEnc),
    );

    await prisma.connectedFacebookAccount.update({
      where: { id: account.id },
      data: { webhookSubscribed: true },
    });
    await prisma.auditLog.create({
      data: {
        actorId: session.user.id,
        action: "facebook.webhook_subscribed",
        entity: "ConnectedFacebookAccount",
        entityId: account.id,
        after: { pageId: account.pageId, subscribedFields: ["leadgen"] },
      },
    });

    return NextResponse.json({ subscribed: true });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Graph API error" },
      { status: 502 },
    );
  }
}
