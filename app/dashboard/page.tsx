import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { LeadsView } from "@/components/leads/leads-view";
import { SiteHeader } from "@/components/site-header";

export const dynamic = "force-dynamic"; // board must reflect the live DB

export default async function LeadsPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/api/auth/signin");

  const leads = await prisma.lead.findMany({
    orderBy: [{ position: "asc" }, { createdAt: "desc" }],
  });

  return (
    <div className="min-h-screen bg-muted/20">
      <SiteHeader user={session.user} />
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        <LeadsView initialLeads={leads} />
      </main>
    </div>
  );
}
