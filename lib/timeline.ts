import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export type TimelineEvent = {
  event: string; // "Lead Created" | "Status Changed" | "Call Ended" | …
  details?: string; // human-readable line for the timeline UI
  meta?: unknown; // structured extras (from/to status, callSid, actor, …)
};

type DbClient = Prisma.TransactionClient | typeof prisma;

/**
 * Appends to Lead.timeline ATOMICALLY via Postgres jsonb concatenation.
 * Pass the transaction client (tx) to make the append part of a larger
 * transaction; defaults to the global client for standalone appends.
 *
 * Never read-modify-write this column — concurrent webhook + UI writes
 * would silently drop events. `timeline || $entry::jsonb` is race-free.
 */
export async function appendTimeline(
  leadId: string,
  evt: TimelineEvent,
  client: DbClient = prisma,
) {
  const entry = JSON.stringify([
    { ...evt, timestamp: new Date().toISOString() },
  ]);

  await client.$executeRaw`
    UPDATE "Lead"
    SET "timeline" = "timeline" || ${entry}::jsonb,
        "updatedAt" = now()
    WHERE "id" = ${leadId}
  `;
}