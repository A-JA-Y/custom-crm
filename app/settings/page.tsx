import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { getFbAccountForUser } from "@/lib/meta/pages";
import { SiteHeader } from "@/components/site-header";
import { IntegrationsSettings } from "@/components/settings/integrations";

export const dynamic = "force-dynamic";

export default async function SettingsPage() {
  const session = await getServerSession(authOptions);
  if (!session) redirect("/api/auth/signin");

  const account = await getFbAccountForUser(session.user.id);

  return (
    <div className="min-h-screen bg-muted/20">
      <SiteHeader user={session.user} />
      <main className="mx-auto max-w-3xl space-y-6 px-4 py-6 sm:px-6">
        <header>
          <h1 className="text-xl font-semibold">Settings — Integrations</h1>
          <p className="text-sm text-muted-foreground">
            Connect your Facebook Page for lead ingestion and configure the
            Conversions API.
          </p>
        </header>

        <IntegrationsSettings
          account={
            account
              ? {
                  fbName: account.fbName,
                  grantedScopes: account.grantedScopes,
                  tokenExpiresAt:
                    account.tokenExpiresAt?.toISOString() ?? null,
                  pageId: account.pageId,
                  pageName: account.pageName,
                  webhookSubscribed: account.webhookSubscribed,
                  pixelId: account.pixelId,
                  hasCapiToken: !!account.capiAccessTokenEnc,
                }
              : null
          }
          envCapiConfigured={
            !!(process.env.META_PIXEL_ID && process.env.META_CAPI_TOKEN)
          }
        />
      </main>
    </div>
  );
}
