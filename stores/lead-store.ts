import { create } from "zustand";
import type { Lead, LeadSource, LeadStatus } from "@prisma/client";

/**
 * Client-side pipeline state. Seeded from the server-rendered leads, then
 * mutated OPTIMISTICALLY on drag/select — the UI updates instantly and the
 * status change is persisted in the background. `rollback` restores the prior
 * snapshot if the request fails.
 */

// Prisma's `Lead` carries Date objects; over the RSC boundary they arrive as
// Dates already, so we reuse the type directly.
export type LeadRow = Lead;

type LeadState = {
  leads: LeadRow[];
  /** Free-text filter over name / phone / email / campaign (empty = all). */
  query: string;
  /** Source filter ("" = all sources). */
  sourceFilter: LeadSource | "";
  setLeads: (leads: LeadRow[]) => void;
  setQuery: (query: string) => void;
  setSourceFilter: (source: LeadSource | "") => void;
  /** Optimistically move a lead; returns a snapshot for rollback. */
  moveLead: (
    leadId: string,
    status: LeadStatus,
    position: number,
  ) => LeadRow[];
  /** Restore a snapshot captured before an optimistic move. */
  rollback: (snapshot: LeadRow[]) => void;
  upsertLead: (lead: LeadRow) => void;
};

/** Board + table share this predicate so both views filter identically. */
export function matchesLeadFilter(
  lead: LeadRow,
  query: string,
  source: LeadSource | "",
): boolean {
  if (source && lead.source !== source) return false;
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [lead.fullName, lead.phone, lead.email, lead.campaignName, lead.adName]
    .filter(Boolean)
    .some((v) => (v as string).toLowerCase().includes(q));
}

export const useLeadStore = create<LeadState>((set, get) => ({
  leads: [],
  query: "",
  sourceFilter: "",

  setLeads: (leads) => set({ leads }),
  setQuery: (query) => set({ query }),
  setSourceFilter: (sourceFilter) => set({ sourceFilter }),

  moveLead: (leadId, status, position) => {
    const snapshot = get().leads;
    set({
      leads: snapshot.map((l) =>
        l.id === leadId ? { ...l, status, position } : l,
      ),
    });
    return snapshot;
  },

  rollback: (snapshot) => set({ leads: snapshot }),

  upsertLead: (lead) =>
    set((state) => {
      const exists = state.leads.some((l) => l.id === lead.id);
      return {
        leads: exists
          ? state.leads.map((l) => (l.id === lead.id ? lead : l))
          : [lead, ...state.leads],
      };
    }),
}));
