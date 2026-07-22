import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { z } from "zod";
import { LeadStatus } from "@prisma/client";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { appendTimeline } from "@/lib/timeline";
import { queueLeadStatusEvent, drainCapiOutbox } from "@/lib/meta/capi";

export const runtime = "nodejs";

const BodySchema = z.object({
  leadId: z.string().min(1),
  status: z.nativeEnum(LeadStatus),
  // Kanban ordering within the destination column (midpoint of neighbors,
  // computed client-side). Omitted for table-driven status changes.
  position: z.number().finite().optional(),
});

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = BodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid request body", issues: parsed.error.flatten() },
      { status: 400 },
    );
  }
  const { leadId, status, position } = parsed.data;

  const lead = await prisma.lead.findUnique({ where: { id: leadId } });
  if (!lead) {
    return NextResponse.json({ error: "Lead not found" }, { status: 404 });
  }

  const statusChanged = lead.status !== status;
  if (!statusChanged && position === undefined) {
    return NextResponse.json({ lead }); // no-op drag back to the same spot
  }

  // Status + position + timeline entry commit or roll back together.
  const updated = await prisma.$transaction(async (tx) => {
    const u = await tx.lead.update({
      where: { id: leadId },
      data: {
        status,
        ...(position !== undefined && { position }),
      },
    });

    if (statusChanged) {
      await appendTimeline(
        leadId,
        {
          event: "Status Changed",
          details: `${lead.status} → ${status}`,
          meta: {
            from: lead.status,
            to: status,
            by: session.user.email ?? session.user.id,
          },
        },
        tx,
      );

      // OUTBOX: the CapiEvent row commits (or rolls back) WITH the status
      // change — a conversion can never be lost to a Meta outage. Delivery
      // happens post-commit below and via /api/cron/capi as backstop.
      await queueLeadStatusEvent(tx, u, { previousStatus: lead.status });
    }

    return u;
  });

  if (statusChanged) {
    // Post-commit and fire-and-forget: Meta's latency or a CAPI failure must
    // never block (or roll back) the user's drag. Anything this attempt
    // doesn't deliver stays PENDING for the cron worker to retry.
    void drainCapiOutbox().catch((err) =>
      console.error("[capi] drain failed:", err),
    );
  }

  // Phase 4: broadcast("lead.updated", updated) via the SSE broadcaster here.

  return NextResponse.json({ lead: updated });
}