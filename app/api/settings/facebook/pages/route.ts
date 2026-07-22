import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getFbAccountForUser, listPagesWithTokens } from "@/lib/meta/pages";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Lists the Facebook Pages the signed-in user manages, so Settings can offer
 * a picker. Page access tokens are deliberately NOT returned to the browser —
 * the connect-page route re-fetches them server-side.
 */
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const account = await getFbAccountForUser(session.user.id);
  if (!account) {
    return NextResponse.json(
      { error: "No connected Facebook account — sign in with Facebook first" },
      { status: 404 },
    );
  }

  try {
    const pages = await listPagesWithTokens(account.longLivedTokenEnc);
    return NextResponse.json({
      pages: pages.map((p) => ({ id: p.id, name: p.name })),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Graph API error";
    // The classic failure: pages_show_list not granted / not approved yet.
    const needsScope = /permission|scope|OAuth/i.test(message);
    return NextResponse.json(
      {
        error: needsScope
          ? `Facebook denied the Pages request — the pages_show_list permission is likely missing. Re-login after granting business scopes (see README §7.3). Details: ${message}`
          : message,
      },
      { status: 502 },
    );
  }
}
