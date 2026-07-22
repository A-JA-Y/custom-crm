"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import type { LeadStatus } from "@prisma/client";
import { Phone, Mail, GripVertical } from "lucide-react";
import { toast } from "sonner";
import { cn, formatCurrency } from "@/lib/utils";
import { LEAD_STATUS_ORDER, LEAD_STATUS_META } from "@/lib/leads/status";
import { persistLeadStatus } from "@/lib/leads/persist";
import {
  matchesLeadFilter,
  useLeadStore,
  type LeadRow,
} from "@/stores/lead-store";

/**
 * Native HTML5 drag-and-drop Kanban. Dragging a card to another column changes
 * its status; the move is applied optimistically to the store, then persisted.
 * On failure we roll back to the pre-drag snapshot and surface a toast.
 */
export function KanbanBoard() {
  const leads = useLeadStore((s) => s.leads);
  const query = useLeadStore((s) => s.query);
  const sourceFilter = useLeadStore((s) => s.sourceFilter);
  const moveLead = useLeadStore((s) => s.moveLead);
  const rollback = useLeadStore((s) => s.rollback);

  const [dragId, setDragId] = useState<string | null>(null);
  const [overStatus, setOverStatus] = useState<LeadStatus | null>(null);

  const columns = useMemo(() => {
    const byStatus = new Map<LeadStatus, LeadRow[]>();
    for (const status of LEAD_STATUS_ORDER) byStatus.set(status, []);
    for (const lead of leads) {
      if (!matchesLeadFilter(lead, query, sourceFilter)) continue;
      byStatus.get(lead.status)?.push(lead);
    }
    for (const list of byStatus.values()) {
      list.sort((a, b) => a.position - b.position);
    }
    return byStatus;
  }, [leads, query, sourceFilter]);

  const onDrop = async (status: LeadStatus) => {
    const leadId = dragId;
    setDragId(null);
    setOverStatus(null);
    if (!leadId) return;

    const lead = leads.find((l) => l.id === leadId);
    if (!lead || lead.status === status) return;

    // Append to the end of the destination column.
    const dest = columns.get(status) ?? [];
    const position = dest.length
      ? Math.max(...dest.map((l) => l.position)) + 1
      : 0;

    const snapshot = moveLead(leadId, status, position);
    try {
      await persistLeadStatus({ leadId, status, position });
    } catch (err) {
      rollback(snapshot);
      toast.error("Couldn't move lead", {
        description: err instanceof Error ? err.message : undefined,
      });
    }
  };

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
      {LEAD_STATUS_ORDER.map((status) => {
        const meta = LEAD_STATUS_META[status];
        const items = columns.get(status) ?? [];
        return (
          <div
            key={status}
            onDragOver={(e) => {
              e.preventDefault();
              setOverStatus(status);
            }}
            onDragLeave={() => setOverStatus((s) => (s === status ? null : s))}
            onDrop={() => onDrop(status)}
            className={cn(
              "flex min-h-[8rem] flex-col gap-2 rounded-lg border bg-muted/30 p-2 transition-colors",
              overStatus === status && "border-primary bg-muted",
            )}
          >
            <div className="flex items-center justify-between px-1 pb-1">
              <div className="flex items-center gap-1.5 text-sm font-medium">
                <span
                  className={cn("h-2 w-2 rounded-full", meta.dot)}
                  aria-hidden
                />
                {meta.label}
              </div>
              <span className="rounded-full bg-background px-2 text-xs tabular-nums text-muted-foreground">
                {items.length}
              </span>
            </div>

            {items.map((lead) => (
              <article
                key={lead.id}
                draggable
                onDragStart={() => setDragId(lead.id)}
                onDragEnd={() => setDragId(null)}
                className={cn(
                  "group cursor-grab rounded-md border bg-background p-3 shadow-sm active:cursor-grabbing",
                  dragId === lead.id && "opacity-50",
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <Link
                    href={`/leads/${lead.id}`}
                    className="text-sm font-medium hover:underline"
                  >
                    {lead.fullName ?? "Unnamed lead"}
                  </Link>
                  <GripVertical
                    className="h-4 w-4 shrink-0 text-muted-foreground/40"
                    aria-hidden
                  />
                </div>

                {lead.campaignName && (
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    {lead.campaignName}
                  </p>
                )}

                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                  {lead.phone && (
                    <span className="flex items-center gap-1">
                      <Phone className="h-3 w-3" aria-hidden />
                      {lead.phone}
                    </span>
                  )}
                  {lead.email && (
                    <span className="flex items-center gap-1 truncate">
                      <Mail className="h-3 w-3 shrink-0" aria-hidden />
                      <span className="truncate">{lead.email}</span>
                    </span>
                  )}
                </div>

                {lead.dealValue != null && (
                  <p className="mt-2 text-xs font-medium">
                    {formatCurrency(lead.dealValue, lead.currency ?? "INR")}
                  </p>
                )}
              </article>
            ))}
          </div>
        );
      })}
    </div>
  );
}
