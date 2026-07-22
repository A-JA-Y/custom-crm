import type { LeadStatus } from "@prisma/client";

/** Pipeline order — drives Kanban columns and the table's status select. */
export const LEAD_STATUS_ORDER: LeadStatus[] = [
  "NEW",
  "CONTACTED",
  "QUALIFIED",
  "PROPOSAL",
  "WON",
  "LOST",
];

/**
 * Color encodes stage temperature: cool (incoming) → warm (in play) →
 * green (won) / red (lost). Dots reuse the same hue everywhere so a status
 * is recognizable at a glance across board, table, and detail views.
 */
export const LEAD_STATUS_META: Record<
  LeadStatus,
  { label: string; dot: string }
> = {
  NEW: { label: "New", dot: "bg-sky-500" },
  CONTACTED: { label: "Contacted", dot: "bg-amber-500" },
  QUALIFIED: { label: "Qualified", dot: "bg-violet-500" },
  PROPOSAL: { label: "Proposal", dot: "bg-orange-500" },
  WON: { label: "Won", dot: "bg-emerald-500" },
  LOST: { label: "Lost", dot: "bg-rose-500" },
};