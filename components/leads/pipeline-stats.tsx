"use client";

import { useMemo } from "react";
import { TrendingUp, Users, Trophy, CircleDot } from "lucide-react";
import { formatCurrency } from "@/lib/utils";
import { useLeadStore } from "@/stores/lead-store";

const OPEN_STATUSES = new Set(["NEW", "CONTACTED", "QUALIFIED", "PROPOSAL"]);

/**
 * Small KPI row derived live from the client store, so it updates the instant
 * a lead is dragged or its status is changed — no refresh needed.
 */
export function PipelineStats() {
  const leads = useLeadStore((s) => s.leads);

  const stats = useMemo(() => {
    let open = 0;
    let won = 0;
    let openValue = 0;
    let wonValue = 0;
    for (const l of leads) {
      if (OPEN_STATUSES.has(l.status)) {
        open += 1;
        openValue += l.dealValue ?? 0;
      } else if (l.status === "WON") {
        won += 1;
        wonValue += l.dealValue ?? 0;
      }
    }
    return { total: leads.length, open, won, openValue, wonValue };
  }, [leads]);

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <StatTile
        icon={<Users className="h-4 w-4" aria-hidden />}
        label="Total leads"
        value={String(stats.total)}
      />
      <StatTile
        icon={<CircleDot className="h-4 w-4" aria-hidden />}
        label="In progress"
        value={String(stats.open)}
      />
      <StatTile
        icon={<TrendingUp className="h-4 w-4" aria-hidden />}
        label="Open pipeline"
        value={formatCurrency(stats.openValue)}
      />
      <StatTile
        icon={<Trophy className="h-4 w-4" aria-hidden />}
        label="Won"
        value={`${stats.won} · ${formatCurrency(stats.wonValue)}`}
      />
    </div>
  );
}

function StatTile({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-lg border bg-card p-4">
      <div className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        {icon}
        {label}
      </div>
      <p className="mt-1.5 text-2xl font-semibold tabular-nums tracking-tight">
        {value}
      </p>
    </div>
  );
}
