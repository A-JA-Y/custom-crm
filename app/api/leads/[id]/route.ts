import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { z } from "zod";
import type { Prisma } from "@prisma/client";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { appendTimeline } from "@/lib/timeline";

export const runtime = "nodejs";

/** Best-effort E.164 normalization: keep a leading +, strip everything else. */
function normalizePhone(raw: string): string | null {
  const digits = raw.replace(/[^\d+]/g, "");
  if (!digits.replace(/\D/g, "")) return null;
  return digits.startsWith("+") ? digits : `+${digits}`;
}

const BodySchema = z.object({
  fullName: z.string().trim().max(200).optional(),
  email: z
    .string()
    .trim()
    .email("Invalid email")
    .max(320)
    .or(z.literal(""))
    .optional(),
  phone: z.string().trim().max(30).optional(),
  dealValue: z.number().finite().nonnegative().nullable().optional(),
  currency: z.string().trim().length(3).optional(),
  notes: z.string().trim().max(5000).optional(),
});

/**
 * Edits a lead's contact/deal details. Status changes go through
 * /api/leads/update-status (which owns the timeline + CAPI side effects).
 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } },
) {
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
  const d = parsed.data;

  const lead = await prisma.lead.findUnique({ where: { id: params.id } });
  if (!lead) {
    return NextResponse.json({ error: "Lead not found" }, { status: 404 });
  }

  const data = {
    ...(d.fullName !== undefined && { fullName: d.fullName || null }),
    ...(d.email !== undefined && { email: d.email || null }),
    ...(d.phone !== undefined && {
      phone: d.phone ? normalizePhone(d.phone) : null,
    }),
    ...(d.dealValue !== undefined && { dealValue: d.dealValue }),
    ...(d.currency !== undefined && { currency: d.currency.toUpperCase() }),
    ...(d.notes !== undefined && { notes: d.notes || null }),
  };
  if (Object.keys(data).length === 0) {
    return NextResponse.json({ lead });
  }

  const changed = Object.keys(data).filter(
    (k) => (lead as Record<string, unknown>)[k] !== (data as Record<string, unknown>)[k],
  );

  const updated = await prisma.lead.update({ where: { id: lead.id }, data });

  if (changed.length > 0) {
    await appendTimeline(lead.id, {
      event: "Details Updated",
      details: changed.join(", "),
      meta: { fields: changed, by: session.user.email ?? session.user.id },
    });
    await prisma.auditLog.create({
      data: {
        actorId: session.user.id,
        action: "lead.updated",
        entity: "Lead",
        entityId: lead.id,
        before: Object.fromEntries(
          changed.map((k) => [k, (lead as Record<string, unknown>)[k]]),
        ) as Prisma.InputJsonValue,
        after: Object.fromEntries(
          changed.map((k) => [k, (data as Record<string, unknown>)[k]]),
        ) as Prisma.InputJsonValue,
      },
    });
  }

  return NextResponse.json({ lead: updated });
}
