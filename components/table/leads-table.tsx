"use client";

import { useState } from "react";
import Link from "next/link";
import type { LeadStatus } from "@prisma/client";
import { toast } from "sonner";
import { cn, formatCurrency } from "@/lib/utils";
import { LEAD_STATUS_ORDER, LEAD_STATUS_META } from "@/lib/leads/status";
import { persistLeadStatus } from "@/lib/leads/persist";
import { matchesLeadFilter, useLeadStore } from "@/stores/lead-store";

/**
 * Table view of the same pipeline. The status <select> is the table-native way
 * to advance a lead — it persists through the same endpoint as Kanban drags.
 */
export function LeadsTable() {
  const allLeads = useLeadStore((s) => s.leads);
  const query = useLeadStore((s) => s.query);
  const sourceFilter = useLeadStore((s) => s.sourceFilter);
  const moveLead = useLeadStore((s) => s.moveLead);
  const rollback = useLeadStore((s) => s.rollback);
  const [savingId, setSavingId] = useState<string | null>(null);

  const leads = allLeads.filter((l) =>
    matchesLeadFilter(l, query, sourceFilter),
  );

  const changeStatus = async (leadId: string, status: LeadStatus) => {
    const lead = leads.find((l) => l.id === leadId);
    if (!lead || lead.status === status) return;

    setSavingId(leadId);
    const snapshot = moveLead(leadId, status, lead.position);
    try {
      await persistLeadStatus({ leadId, status });
    } catch (err) {
      rollback(snapshot);
      toast.error("Couldn't update status", {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSavingId(null);
    }
  };

  if (leads.length === 0) {
    return (
      <p className="rounded-lg border border-dashed p-10 text-center text-sm text-muted-foreground">
        {allLeads.length === 0
          ? "No leads yet. They'll appear here as your Facebook Lead Ads come in."
          : "No leads match the current search or filter."}
      </p>
    );
  }

  return (
    <div className="overflow-x-auto rounded-lg border">
      <table className="w-full text-sm">
        <thead className="border-b bg-muted/50 text-left text-xs uppercase text-muted-foreground">
          <tr>
            <th className="px-4 py-3 font-medium">Name</th>
            <th className="px-4 py-3 font-medium">Contact</th>
            <th className="px-4 py-3 font-medium">Campaign</th>
            <th className="px-4 py-3 font-medium">Value</th>
            <th className="px-4 py-3 font-medium">Status</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {leads.map((lead) => {
            const meta = LEAD_STATUS_META[lead.status];
            return (
              <tr key={lead.id} className="hover:bg-muted/30">
                <td className="px-4 py-3">
                  <Link
                    href={`/leads/${lead.id}`}
                    className="font-medium hover:underline"
                  >
                    {lead.fullName ?? "Unnamed lead"}
                  </Link>
                </td>
                <td className="px-4 py-3 text-muted-foreground">
                  <div className="flex flex-col">
                    {lead.phone && <span>{lead.phone}</span>}
                    {lead.email && (
                      <span className="truncate">{lead.email}</span>
                    )}
                    {!lead.phone && !lead.email && <span>—</span>}
                  </div>
                </td>
                <td className="px-4 py-3 text-muted-foreground">
                  {lead.campaignName ?? "—"}
                </td>
                <td className="px-4 py-3 tabular-nums">
                  {lead.dealValue != null
                    ? formatCurrency(lead.dealValue, lead.currency ?? "INR")
                    : "—"}
                </td>
                <td className="px-4 py-3">
                  <div className="flex items-center gap-2">
                    <span
                      className={cn("h-2 w-2 rounded-full", meta.dot)}
                      aria-hidden
                    />
                    <select
                      value={lead.status}
                      disabled={savingId === lead.id}
                      onChange={(e) =>
                        changeStatus(lead.id, e.target.value as LeadStatus)
                      }
                      className="rounded-md border bg-background px-2 py-1 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
                    >
                      {LEAD_STATUS_ORDER.map((s) => (
                        <option key={s} value={s}>
                          {LEAD_STATUS_META[s].label}
                        </option>
                      ))}
                    </select>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
