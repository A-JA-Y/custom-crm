"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  BadgeCheck,
  Facebook,
  Loader2,
  RadioTower,
  RefreshCw,
  Target,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type AccountView = {
  fbName: string | null;
  grantedScopes: string[];
  tokenExpiresAt: string | null;
  pageId: string | null;
  pageName: string | null;
  webhookSubscribed: boolean;
  pixelId: string | null;
  hasCapiToken: boolean;
};

type PageOption = { id: string; name: string };

async function postJson<T>(url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  const json = (await res.json().catch(() => null)) as
    | (T & { error?: string })
    | null;
  if (!res.ok) throw new Error(json?.error ?? `Request failed (${res.status})`);
  return json as T;
}

/**
 * Settings → Integrations. Three steps, each independent:
 *   1. pick + connect a Facebook Page (stores the Page token server-side),
 *   2. subscribe the Page to leadgen webhooks,
 *   3. save Pixel ID + CAPI token for conversion events.
 */
export function IntegrationsSettings({
  account,
  envCapiConfigured,
}: {
  account: AccountView | null;
  envCapiConfigured: boolean;
}) {
  const router = useRouter();

  const [pages, setPages] = useState<PageOption[] | null>(null);
  const [selectedPage, setSelectedPage] = useState("");
  const [loadingPages, setLoadingPages] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [subscribing, setSubscribing] = useState(false);

  const [pixelId, setPixelId] = useState(account?.pixelId ?? "");
  const [capiToken, setCapiToken] = useState("");
  const [savingCapi, setSavingCapi] = useState(false);

  if (!account) {
    return (
      <section className="rounded-lg border bg-card p-5 text-sm text-muted-foreground">
        No connected Facebook account yet. Sign out and sign back in with
        Facebook — the login stores your (encrypted) access token and creates
        the connection this page configures.
      </section>
    );
  }

  const loadPages = async () => {
    setLoadingPages(true);
    try {
      const res = await postJsonSafeGet();
      setPages(res.pages);
      if (res.pages.length === 0) {
        toast.info("Meta returned no Pages for your account");
      } else {
        setSelectedPage(res.pages[0].id);
      }
    } catch (err) {
      toast.error("Couldn't load Pages", {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setLoadingPages(false);
    }
  };

  // GET with the same error shape as postJson.
  const postJsonSafeGet = async (): Promise<{ pages: PageOption[] }> => {
    const res = await fetch("/api/settings/facebook/pages");
    const json = (await res.json().catch(() => null)) as {
      pages?: PageOption[];
      error?: string;
    } | null;
    if (!res.ok) {
      throw new Error(json?.error ?? `Request failed (${res.status})`);
    }
    return { pages: json?.pages ?? [] };
  };

  const connectPage = async () => {
    if (!selectedPage) return;
    setConnecting(true);
    try {
      const res = await postJson<{ pageName: string }>(
        "/api/settings/facebook/connect-page",
        { pageId: selectedPage },
      );
      toast.success(`Connected "${res.pageName}"`);
      router.refresh();
    } catch (err) {
      toast.error("Couldn't connect Page", {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setConnecting(false);
    }
  };

  const subscribeWebhook = async () => {
    setSubscribing(true);
    try {
      await postJson("/api/settings/facebook/subscribe-webhook");
      toast.success("Webhook subscribed — new leads will flow in");
      router.refresh();
    } catch (err) {
      toast.error("Couldn't subscribe webhooks", {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSubscribing(false);
    }
  };

  const saveCapi = async () => {
    setSavingCapi(true);
    try {
      await postJson("/api/settings/capi", { pixelId, capiToken });
      toast.success("Conversions API config saved");
      setCapiToken("");
      router.refresh();
    } catch (err) {
      toast.error("Couldn't save CAPI config", {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSavingCapi(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* ---------------- Facebook account ---------------- */}
      <section className="space-y-3 rounded-lg border bg-card p-5">
        <h2 className="flex items-center gap-2 text-sm font-medium">
          <Facebook className="h-4 w-4" aria-hidden />
          Facebook account
        </h2>
        <dl className="space-y-2 text-sm">
          <Row label="Connected as" value={account.fbName ?? "—"} />
          <Row
            label="Token expires"
            value={
              account.tokenExpiresAt
                ? new Date(account.tokenExpiresAt).toLocaleDateString()
                : "unknown (refreshed on every sign-in)"
            }
          />
          <Row
            label="Granted scopes"
            value={
              account.grantedScopes.length
                ? account.grantedScopes.join(", ")
                : "—"
            }
          />
        </dl>
        <p className="text-xs text-muted-foreground">
          Listing Pages requires the <code>pages_show_list</code> permission;
          webhook subscription needs <code>pages_manage_metadata</code>. If a
          step below fails with a permission error, re-login after enabling
          business scopes (README §7.3).
        </p>
      </section>

      {/* ---------------- Page connection ---------------- */}
      <section className="space-y-3 rounded-lg border bg-card p-5">
        <h2 className="flex items-center gap-2 text-sm font-medium">
          <BadgeCheck className="h-4 w-4" aria-hidden />
          Lead source Page
        </h2>

        {account.pageId ? (
          <p className="text-sm">
            Connected to{" "}
            <span className="font-medium">{account.pageName}</span>{" "}
            <span className="text-muted-foreground">({account.pageId})</span>
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">
            No Page connected yet — incoming lead webhooks can&apos;t be
            resolved until you connect one.
          </p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={loadPages}
            disabled={loadingPages}
            className="gap-1.5"
          >
            {loadingPages ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            ) : (
              <RefreshCw className="h-4 w-4" aria-hidden />
            )}
            {pages ? "Reload Pages" : "Load my Pages"}
          </Button>

          {pages && pages.length > 0 && (
            <>
              <select
                value={selectedPage}
                onChange={(e) => setSelectedPage(e.target.value)}
                className="rounded-md border bg-background px-2 py-1.5 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                aria-label="Facebook Page"
              >
                {pages.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
              <Button
                size="sm"
                onClick={connectPage}
                disabled={connecting || !selectedPage}
                className="gap-1.5"
              >
                {connecting && (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                )}
                Connect Page
              </Button>
            </>
          )}
        </div>
      </section>

      {/* ---------------- Webhook subscription ---------------- */}
      <section className="space-y-3 rounded-lg border bg-card p-5">
        <h2 className="flex items-center gap-2 text-sm font-medium">
          <RadioTower className="h-4 w-4" aria-hidden />
          Lead webhooks
        </h2>
        <p className="text-sm">
          {account.webhookSubscribed ? (
            <span className="text-emerald-600 dark:text-emerald-400">
              Subscribed — Meta delivers new leads for{" "}
              {account.pageName ?? "your Page"} automatically.
            </span>
          ) : (
            <span className="text-muted-foreground">
              Not subscribed. Connect a Page, make sure your webhook Callback
              URL is verified in the Meta App Dashboard (README §7.4), then
              subscribe.
            </span>
          )}
        </p>
        <Button
          size="sm"
          variant={account.webhookSubscribed ? "outline" : "default"}
          onClick={subscribeWebhook}
          disabled={subscribing || !account.pageId}
          className="gap-1.5"
        >
          {subscribing && (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          )}
          {account.webhookSubscribed ? "Re-subscribe" : "Subscribe webhooks"}
        </Button>
      </section>

      {/* ---------------- Conversions API ---------------- */}
      <section className="space-y-3 rounded-lg border bg-card p-5">
        <h2 className="flex items-center gap-2 text-sm font-medium">
          <Target className="h-4 w-4" aria-hidden />
          Meta Conversions API
        </h2>

        {envCapiConfigured && (
          <p className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs">
            META_PIXEL_ID / META_CAPI_TOKEN are set in the environment and take
            precedence over what you save here.
          </p>
        )}

        <div className="grid gap-3 sm:max-w-md">
          <div className="space-y-1.5">
            <Label htmlFor="pixel-id">Pixel / dataset ID</Label>
            <Input
              id="pixel-id"
              value={pixelId}
              onChange={(e) => setPixelId(e.target.value)}
              placeholder="e.g. 1234567890123456"
              inputMode="numeric"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="capi-token">
              Conversions API access token
              {account.hasCapiToken && (
                <span className="ml-1 font-normal text-muted-foreground">
                  (saved — leave blank to keep)
                </span>
              )}
            </Label>
            <Input
              id="capi-token"
              type="password"
              value={capiToken}
              onChange={(e) => setCapiToken(e.target.value)}
              placeholder={account.hasCapiToken ? "••••••••" : "EAAB…"}
              autoComplete="off"
            />
          </div>
          <div>
            <Button
              size="sm"
              onClick={saveCapi}
              disabled={savingCapi || !pixelId}
              className="gap-1.5"
            >
              {savingCapi && (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              )}
              Save CAPI config
            </Button>
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          Generate the token in Events Manager → your dataset → Settings →
          Conversions API → Generate access token (README §7.5). The token is
          stored AES-256-GCM encrypted.
        </p>
      </section>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="shrink-0 text-muted-foreground">{label}</dt>
      <dd className="break-words text-right font-medium">{value}</dd>
    </div>
  );
}
