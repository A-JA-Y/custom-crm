import type { LeadStatus } from "@prisma/client";

/**
 * Client → server status/position persist. Shared by the Kanban board and the
 * table so both go through the same validated endpoint (and the same CAPI /
 * timeline side effects fire server-side).
 */
export async function persistLeadStatus(input: {
  leadId: string;
  status: LeadStatus;
  position?: number;
}): Promise<void> {
  const res = await fetch("/api/leads/update-status", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as {
      error?: string;
    } | null;
    throw new Error(body?.error ?? `Update failed (${res.status})`);
  }
}
