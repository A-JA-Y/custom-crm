import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { z } from "zod";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { encrypt } from "@/lib/crypto";
import { getFbAccountForUser, listPagesWithTokens } from "@/lib/meta/pages";

export const runtime = "nodejs";

const BodySchema = z.object({ pageId: z.string().min(1) });

/**
 * Connects one of the user's Pages to the CRM: stores the Page id/name and
 * its long-lived Page access token (encrypted). This is what lets the
 * webhook ingester resolve a token for incoming leadgen events.
 */
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = BodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  }

  const account = await getFbAccountForUser(session.user.id);
  if (!account) {
    return NextResponse.json(
      { error: "No connected Facebook account" },
      { status: 404 },
    );
  }

  try {
    // Re-fetch server-side so the Page token never round-trips the browser.
    const pages = await listPagesWithTokens(account.longLivedTokenEnc);
    const page = pages.find((p) => p.id === parsed.data.pageId);
    if (!page) {
      return NextResponse.json(
        { error: "You don't manage that Page (or it wasn't returned by Meta)" },
        { status: 404 },
      );
    }
    if (!page.access_token) {
      return NextResponse.json(
        {
          error:
            "Meta returned no Page token — the pages_manage_metadata / pages_manage_ads permissions are likely missing",
        },
        { status: 502 },
      );
    }

    const updated = await prisma.connectedFacebookAccount.update({
      where: { id: account.id },
      data: {
        pageId: page.id,
        pageName: page.name,
        pageAccessTokenEnc: encrypt(page.access_token),
        webhookSubscribed: false, // must re-subscribe for the new Page
      },
    });

    await prisma.auditLog.create({
      data: {
        actorId: session.user.id,
        action: "facebook.page_connected",
        entity: "ConnectedFacebookAccount",
        entityId: account.id,
        after: { pageId: page.id, pageName: page.name },
      },
    });

    return NextResponse.json({
      pageId: updated.pageId,
      pageName: updated.pageName,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Graph API error" },
      { status: 502 },
    );
  }
}
