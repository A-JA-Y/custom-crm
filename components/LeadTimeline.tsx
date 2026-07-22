import {
  ArrowRight,
  Bot,
  Circle,
  Mail,
  MessageCircle,
  PhoneCall,
  PhoneOutgoing,
  Sparkles,
  type LucideIcon,
} from "lucide-react";
import type { LeadStatus } from "@prisma/client";
import { cn } from "@/lib/utils";
import { LEAD_STATUS_META } from "@/lib/leads/status";

/**
 * Renders Lead.timeline (the append-only jsonb array). Pure presentational —
 * works as a server component, so the page's router.refresh() after a call
 * re-renders it with fresh data.
 */

type TimelineEntry = {
  event: string;
  timestamp: string;
  details?: string;
  meta?: Record<string, unknown>;
};

const EVENT_ICON: Record<string, LucideIcon> = {
  "Lead Created": Sparkles,
  "Status Changed": ArrowRight,
  "Call Placed": PhoneOutgoing,
  "Call Ended": PhoneCall,
  "AI Draft Generated": Bot,
  "WhatsApp Sent": MessageCircle,
  "Email Sent": Mail,
};

function parseTimeline(raw: unknown): TimelineEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (e): e is TimelineEntry =>
        !!e &&
        typeof e === "object" &&
        typeof (e as TimelineEntry).event === "string" &&
        typeof (e as TimelineEntry).timestamp === "string",
    )
    .sort(
      (a, b) =>
        new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
    );
}

function StatusBadge({ status }: { status: string }) {
  const meta = LEAD_STATUS_META[status as LeadStatus];
  if (!meta) return <span className="font-medium">{status}</span>;
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border bg-background px-2 py-0.5 text-xs font-medium">
      <span className={cn("h-1.5 w-1.5 rounded-full", meta.dot)} aria-hidden />
      {meta.label}
    </span>
  );
}

function EntryBody({ entry }: { entry: TimelineEntry }) {
  // Status changes get first-class rendering: from → to as recognizable
  // status badges. Everything else falls back to the details line.
  if (
    entry.event === "Status Changed" &&
    entry.meta &&
    typeof entry.meta.from === "string" &&
    typeof entry.meta.to === "string"
  ) {
    return (
      <span className="flex flex-wrap items-center gap-1.5">
        <StatusBadge status={entry.meta.from} />
        <ArrowRight className="h-3 w-3 text-muted-foreground" aria-hidden />
        <StatusBadge status={entry.meta.to} />
      </span>
    );
  }

  if (!entry.details) return null;
  return <span className="text-sm text-muted-foreground">{entry.details}</span>;
}

export function LeadTimeline({ timeline }: { timeline: unknown }) {
  const entries = parseTimeline(timeline);

  if (entries.length === 0) {
    return (
      <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
        No activity yet — place a call or move this lead through the pipeline.
      </p>
    );
  }

  return (
    <ol className="relative ml-3 space-y-6 border-l border-border pl-6">
      {entries.map((entry, i) => {
        const Icon = EVENT_ICON[entry.event] ?? Circle;
        const at = new Date(entry.timestamp);
        const agent =
          typeof entry.meta?.agent === "string" ? entry.meta.agent : null;

        return (
          <li key={`${entry.timestamp}-${i}`} className="relative">
            <span
              className="absolute -left-[37px] flex h-6 w-6 items-center justify-center rounded-full border bg-background"
              aria-hidden
            >
              <Icon className="h-3 w-3 text-muted-foreground" />
            </span>

            <div className="flex flex-col gap-1">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <p className="text-sm font-medium leading-none">
                  {entry.event}
                </p>
                <time
                  dateTime={entry.timestamp}
                  className="text-xs text-muted-foreground/70"
                >
                  {at.toLocaleDateString(undefined, {
                    day: "numeric",
                    month: "short",
                  })}{" "}
                  ·{" "}
                  {at.toLocaleTimeString(undefined, {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </time>
              </div>

              <EntryBody entry={entry} />

              {agent && (
                <p className="text-xs text-muted-foreground/70">by {agent}</p>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}