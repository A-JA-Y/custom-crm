import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { z } from "zod";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { encrypt } from "@/lib/crypto";
import { getFbAccountForUser } from "@/lib/meta/pages";

export const runtime = "nodejs";

const BodySchema = z.object({
  pixelId: z
    .string()
    .trim()
    .regex(/^\d{5,20}$/, "Pixel ID must be numeric"),
  // Blank = keep the already-stored token (so users can update just the
  // pixel id without re-pasting the secret).
  capiToken: z.string().trim().max(2000).optional().default(""),
});

/**
 * Stores the per-account Meta Pixel + Conversions API token (encrypted).
 * With this set, CAPI works without META_PIXEL_ID / META_CAPI_TOKEN env vars
 * — the outbox resolves config from this row (env vars still win if set).
 */
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = BodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid request body" },
      { status: 400 },
    );
  }
  const { pixelId, capiToken } = parsed.data;

  const account = await getFbAccountForUser(session.user.id);
  if (!account) {
    return NextResponse.json(
      { error: "No connected Facebook account — sign in with Facebook first" },
      { status: 404 },
    );
  }

  if (!capiToken && !account.capiAccessTokenEnc) {
    return NextResponse.json(
      { error: "Paste the Conversions API access token (Events Manager → Settings)" },
      { status: 400 },
    );
  }

  await prisma.connectedFacebookAccount.update({
    where: { id: account.id },
    data: {
      pixelId,
      ...(capiToken && { capiAccessTokenEnc: encrypt(capiToken) }),
    },
  });
  await prisma.auditLog.create({
    data: {
      actorId: session.user.id,
      action: "capi.config_updated",
      entity: "ConnectedFacebookAccount",
      entityId: account.id,
      after: { pixelId, tokenUpdated: !!capiToken },
    },
  });

  return NextResponse.json({ pixelId });
}
