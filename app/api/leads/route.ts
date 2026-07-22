import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { z } from "zod";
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

const BodySchema = z
  .object({
    fullName: z.string().trim().max(200).optional().default(""),
    email: z
      .string()
      .trim()
      .email("Invalid email")
      .max(320)
      .optional()
      .or(z.literal("")),
    phone: z.string().trim().max(30).optional().default(""),
    dealValue: z.number().finite().nonnegative().nullable().optional(),
    currency: z.string().trim().length(3).optional(),
    notes: z.string().trim().max(5000).optional().default(""),
  })
  .refine((d) => d.fullName || d.email || d.phone, {
    message: "Provide at least a name, email, or phone",
  });

/** Creates a MANUAL-source lead at the top of the NEW column. */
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
  const d = parsed.data;

  // Place above every existing NEW lead so it's immediately visible.
  const top = await prisma.lead.aggregate({
    where: { status: "NEW" },
    _min: { position: true },
  });
  const position = (top._min.position ?? 1) - 1;

  const lead = await prisma.lead.create({
    data: {
      fullName: d.fullName || null,
      email: d.email || null,
      phone: d.phone ? normalizePhone(d.phone) : null,
      dealValue: d.dealValue ?? null,
      ...(d.currency && { currency: d.currency.toUpperCase() }),
      notes: d.notes || null,
      source: "MANUAL",
      status: "NEW",
      position,
      ownerId: session.user.id,
    },
  });

  await appendTimeline(lead.id, {
    event: "Lead Created",
    details: `Added manually by ${session.user.name ?? session.user.email ?? "an agent"}`,
    meta: { source: "manual", by: session.user.id },
  });
  await prisma.auditLog.create({
    data: {
      actorId: session.user.id,
      action: "lead.created",
      entity: "Lead",
      entityId: lead.id,
      after: { fullName: lead.fullName, email: lead.email, phone: lead.phone },
    },
  });

  // Return the lead with the timeline entry included.
  const fresh = await prisma.lead.findUnique({ where: { id: lead.id } });
  return NextResponse.json({ lead: fresh ?? lead }, { status: 201 });
}
