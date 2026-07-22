import { getServerSession } from "next-auth";
import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { cn, formatCurrency } from "@/lib/utils";
import { LEAD_STATUS_META } from "@/lib/leads/status";
import { ClickToCall } from "@/components/ClickToCall";
import { LeadTimeline } from "@/components/LeadTimeline";
import { AiDraftModal } from "@/components/AiDraftModal";
import { LeadFormModal } from "@/components/leads/lead-form-modal";
import { SiteHeader } from "@/components/site-header";

export const dynamic = "force-dynamic";

const SOURCE_LABEL: Record<string, string> = {
  FACEBOOK_LEAD_AD: "Facebook Lead Ad",
  WEBSITE: "Website",
  MANUAL: "Manual",
  CSV_IMPORT: "CSV import",
  REFERRAL: "Referral",
};

export default async function LeadDetailPage({
  params,
}: {
  params: { id: string };
}) {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/api/auth/signin");

  const lead = await prisma.lead.findUnique({ where: { id: params.id } });
  if (!lead) notFound();

  const meta = LEAD_STATUS_META[lead.status];

  return (
    <div className="min-h-screen bg-muted/20">
      <SiteHeader user={session.user} />

      <main className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6">
        <Link
          href="/dashboard"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden />
          Back to pipeline
        </Link>

        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-semibold tracking-tight">
                {lead.fullName ?? "Unnamed lead"}
              </h1>
              <span className="inline-flex items-center gap-1.5 rounded-full border bg-background px-2.5 py-0.5 text-xs font-medium">
                <span
                  className={cn("h-2 w-2 rounded-full", meta.dot)}
                  aria-hidden
                />
                {meta.label}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
              {lead.phone && (
                <span className="flex items-center gap-1">
                  {lead.phone}
                  <ClickToCall leadId={lead.id} phone={lead.phone} />
                </span>
              )}
              {lead.email && <span>{lead.email}</span>}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <LeadFormModal
              lead={{
                id: lead.id,
                fullName: lead.fullName,
                email: lead.email,
                phone: lead.phone,
                dealValue: lead.dealValue,
                currency: lead.currency,
                notes: lead.notes,
              }}
            />
            <AiDraftModal
              leadId={lead.id}
              phone={lead.phone}
              email={lead.email}
            />
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-[20rem_1fr]">
          {/* -------- Details card -------- */}
          <aside className="h-fit space-y-4 rounded-lg border bg-card p-5">
            <h2 className="text-sm font-medium">Details</h2>
            <dl className="space-y-3 text-sm">
              <Detail label="Source" value={SOURCE_LABEL[lead.source] ?? lead.source} />
              <Detail label="Campaign" value={lead.campaignName} />
              <Detail label="Ad" value={lead.adName} />
              <Detail
                label="Deal value"
                value={
                  lead.dealValue != null
                    ? formatCurrency(lead.dealValue, lead.currency ?? "INR")
                    : null
                }
              />
              <Detail
                label="Created"
                value={new Date(lead.createdAt).toLocaleDateString(undefined, {
                  day: "numeric",
                  month: "short",
                  year: "numeric",
                })}
              />
            </dl>
            {lead.notes && (
              <div className="border-t pt-3">
                <dt className="text-xs font-medium text-muted-foreground">
                  Notes
                </dt>
                <dd className="mt-1 whitespace-pre-wrap text-sm">
                  {lead.notes}
                </dd>
              </div>
            )}
          </aside>

          {/* -------- Timeline -------- */}
          <section className="space-y-4 rounded-lg border bg-card p-5">
            <h2 className="text-sm font-medium">Activity</h2>
            <LeadTimeline timeline={lead.timeline} />
          </section>
        </div>
      </main>
    </div>
  );
}

function Detail({
  label,
  value,
}: {
  label: string;
  value: string | null | undefined;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="text-right font-medium">{value ?? "—"}</dd>
    </div>
  );
}
