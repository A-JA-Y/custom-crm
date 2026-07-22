"use client";

import { useEffect, useState } from "react";
import type { LeadSource } from "@prisma/client";
import { KanbanSquare, Search, Table2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { KanbanBoard } from "@/components/kanban/kanban-board";
import { LeadsTable } from "@/components/table/leads-table";
import { PipelineStats } from "@/components/leads/pipeline-stats";
import { LeadFormModal } from "@/components/leads/lead-form-modal";
import { Input } from "@/components/ui/input";
import { useLeadStore, type LeadRow } from "@/stores/lead-store";

type View = "board" | "table";

const SOURCE_OPTIONS: { value: LeadSource | ""; label: string }[] = [
  { value: "", label: "All sources" },
  { value: "FACEBOOK_LEAD_AD", label: "Facebook Lead Ad" },
  { value: "MANUAL", label: "Manual" },
  { value: "WEBSITE", label: "Website" },
  { value: "CSV_IMPORT", label: "CSV import" },
  { value: "REFERRAL", label: "Referral" },
];

export function LeadsView({ initialLeads }: { initialLeads: LeadRow[] }) {
  const setLeads = useLeadStore((s) => s.setLeads);
  const total = useLeadStore((s) => s.leads.length);
  const query = useLeadStore((s) => s.query);
  const setQuery = useLeadStore((s) => s.setQuery);
  const sourceFilter = useLeadStore((s) => s.sourceFilter);
  const setSourceFilter = useLeadStore((s) => s.setSourceFilter);
  const [view, setView] = useState<View>("board");

  // Reseed whenever the server sends fresh data (navigation / refresh).
  useEffect(() => {
    setLeads(initialLeads);
  }, [initialLeads, setLeads]);

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold">Leads</h1>
          <p className="text-sm text-muted-foreground">
            {total} {total === 1 ? "lead" : "leads"} in the pipeline
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <LeadFormModal />

          <div className="inline-flex items-center rounded-lg border bg-muted/40 p-0.5">
            <ViewButton
              active={view === "board"}
              onClick={() => setView("board")}
              icon={<KanbanSquare className="h-4 w-4" aria-hidden />}
              label="Board"
            />
            <ViewButton
              active={view === "table"}
              onClick={() => setView("table")}
              icon={<Table2 className="h-4 w-4" aria-hidden />}
              label="Table"
            />
          </div>
        </div>
      </header>

      <PipelineStats />

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search
            className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name, phone, email, campaign…"
            className="w-72 pl-8"
            aria-label="Search leads"
          />
        </div>
        <select
          value={sourceFilter}
          onChange={(e) => setSourceFilter(e.target.value as LeadSource | "")}
          className="rounded-md border bg-background px-2 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label="Filter by source"
        >
          {SOURCE_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </div>

      {view === "board" ? <KanbanBoard /> : <LeadsTable />}
    </div>
  );
}

function ViewButton({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
        active
          ? "bg-background shadow-sm"
          : "text-muted-foreground hover:text-foreground",
      )}
      aria-pressed={active}
    >
      {icon}
      {label}
    </button>
  );
}
