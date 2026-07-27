import type { NextAuthOptions } from "next-auth";
import type { Adapter, AdapterAccount } from "next-auth/adapters";
import FacebookProvider from "next-auth/providers/facebook";
import { PrismaAdapter } from "@next-auth/prisma-adapter";
import { prisma } from "@/lib/prisma";
import { encrypt } from "@/lib/crypto";

const GRAPH_VERSION = process.env.META_GRAPH_VERSION ?? "v20.0";
const GRAPH = `https://graph.facebook.com/${GRAPH_VERSION}`;

/**
 * Scopes requested at login.
 *
 * IMPORTANT: `email` + `public_profile` are the only permissions that work for
 * everyone out of the box. The business permissions this CRM ultimately needs
 * (pages_show_list, pages_manage_ads, ads_management, leads_retrieval) require
 * App Review + Business Verification, and for Business-type Meta apps they must
 * be requested via a Facebook Login for Business `config_id` — sending them in
 * a plain `scope` list triggers Facebook's "Invalid Scopes" error and the whole
 * login fails.
 *
 * So we default to the safe minimal set and make the business scopes OPT-IN:
 *   • FACEBOOK_SCOPES="email,public_profile,pages_show_list,..."  (override), or
 *   • FACEBOOK_LOGIN_CONFIG_ID=...  (the correct path for Business apps).
 *
 * PHASE 2 HEADS-UP: add "pages_manage_metadata" before building the webhook
 * subscription flow — POST /{page-id}/subscribed_apps requires it.
 */
const DEFAULT_SCOPES = "email,public_profile";
// `|| ` (not `??`) so an empty FACEBOOK_SCOPES="" in .env falls back too.
export const FACEBOOK_SCOPES =
  process.env.FACEBOOK_SCOPES?.trim() || DEFAULT_SCOPES;

const REQUIRED_BUSINESS_SCOPES = [
  "pages_show_list",
  "pages_manage_metadata", // POST /{page-id}/subscribed_apps (Settings → Subscribe webhooks)
  "pages_manage_ads",
  "ads_management",
  "leads_retrieval",
];

type LongLivedToken = {
  access_token: string;
  token_type: string;
  expires_in?: number; // seconds (~5,184,000 ≈ 60 days); sometimes omitted
};

/** Exchange the ~2h short-lived user token for a ~60-day long-lived one. */
async function exchangeForLongLivedToken(
  shortLivedToken: string,
): Promise<LongLivedToken> {
  const url = new URL(`${GRAPH}/oauth/access_token`);
  url.searchParams.set("grant_type", "fb_exchange_token");
  url.searchParams.set("client_id", process.env.FACEBOOK_CLIENT_ID!);
  url.searchParams.set("client_secret", process.env.FACEBOOK_CLIENT_SECRET!);
  url.searchParams.set("fb_exchange_token", shortLivedToken);

  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) {
    throw new Error(
      `Long-lived token exchange failed (${res.status}): ${await res.text()}`,
    );
  }
  return res.json() as Promise<LongLivedToken>;
}

/** What the user ACTUALLY granted (they can untick scopes in the FB dialog). */
async function fetchGrantedScopes(accessToken: string): Promise<string[]> {
  const res = await fetch(
    `${GRAPH}/me/permissions?access_token=${encodeURIComponent(accessToken)}`,
    { cache: "no-store" },
  );
  if (!res.ok) return [];
  const body = (await res.json()) as {
    data?: { permission: string; status: string }[];
  };
  return (body.data ?? [])
    .filter((p) => p.status === "granted")
    .map((p) => p.permission);
}

const prismaAdapter = PrismaAdapter(prisma);

/**
 * Facebook echoes non-standard OAuth params back in its token response —
 * `auth_type: "rerequest"` from our authorization params — and next-auth
 * spreads the ENTIRE token payload into the account object it hands the
 * adapter. Prisma's strict validation then rejects the unknown column and the
 * whole sign-in dies with `error=Callback` (user row created, account row
 * never linked). Pass through only the columns the Account model has.
 */
const ACCOUNT_COLUMNS = new Set([
  "userId",
  "type",
  "provider",
  "providerAccountId",
  "refresh_token",
  "access_token",
  "expires_at",
  "token_type",
  "scope",
  "id_token",
  "session_state",
]);

const adapter: Adapter = {
  ...prismaAdapter,
  linkAccount: (account: AdapterAccount) =>
    prismaAdapter.linkAccount!(
      Object.fromEntries(
        Object.entries(account).filter(([key]) => ACCOUNT_COLUMNS.has(key)),
      ) as AdapterAccount,
    ),
};

export const authOptions: NextAuthOptions = {
  adapter,
  session: { strategy: "database" },

  providers: [
    FacebookProvider({
      clientId: process.env.FACEBOOK_CLIENT_ID!,
      clientSecret: process.env.FACEBOOK_CLIENT_SECRET!,
      authorization: {
        // next-auth's built-in Facebook provider pins the long-deprecated
        // v11.0 login dialog, which Meta rejects on current apps. Pin it to the
        // configured Graph version instead (same one used for token exchange).
        url: `https://www.facebook.com/${GRAPH_VERSION}/dialog/oauth`,
        params: {
          // Business-type Meta apps use "Facebook Login for Business", which
          // takes a config_id (App Dashboard → Facebook Login for Business →
          // Configurations) INSTEAD of a scope list — sending business scopes
          // without one is the classic cause of "Invalid Scopes" errors.
          // Classic consumer Facebook Login still uses `scope`. Support both:
          ...(process.env.FACEBOOK_LOGIN_CONFIG_ID
            ? { config_id: process.env.FACEBOOK_LOGIN_CONFIG_ID }
            : { scope: FACEBOOK_SCOPES }),
          // Re-prompt for any permission the user previously declined:
          auth_type: "rerequest",
        },
      },
      // Also pin the token + userinfo endpoints to the same Graph version.
      token: `${GRAPH}/oauth/access_token`,
      userinfo: {
        url: `${GRAPH}/me`,
        params: { fields: "id,name,email,picture" },
      },
    }),
  ],

  events: {
    /**
     * Fires on EVERY successful sign-in (first and returning), after the
     * adapter persisted User/Account. We:
     *   1. exchange short-lived → long-lived token (rolling 60-day window,
     *      refreshed each login),
     *   2. record the scopes actually granted,
     *   3. upsert ConnectedFacebookAccount with the token ENCRYPTED.
     *
     * The adapter-stored Account.access_token stays short-lived and simply
     * ages out — the long-lived token is never persisted in plaintext.
     */
    async signIn({ user, account }) {
      if (account?.provider !== "facebook" || !account.access_token) return;

      try {
        const longLived = await exchangeForLongLivedToken(account.access_token);
        const grantedScopes = await fetchGrantedScopes(longLived.access_token);
        const tokenExpiresAt = longLived.expires_in
          ? new Date(Date.now() + longLived.expires_in * 1000)
          : null;

        // Only meaningful once business scopes are actually being requested
        // (via FACEBOOK_SCOPES or a Login-for-Business config_id) — otherwise
        // "missing" is expected and the warning is just noise.
        const requestingBusinessScopes =
          !!process.env.FACEBOOK_LOGIN_CONFIG_ID ||
          REQUIRED_BUSINESS_SCOPES.some((s) => FACEBOOK_SCOPES.includes(s));
        const missing = REQUIRED_BUSINESS_SCOPES.filter(
          (s) => !grantedScopes.includes(s),
        );
        if (requestingBusinessScopes && missing.length > 0) {
          console.warn(
            `[auth] FB user ${account.providerAccountId} signed in without: ${missing.join(", ")}. ` +
              `Lead retrieval/CAPI features will be degraded until re-consent.`,
          );
        }

        await prisma.connectedFacebookAccount.upsert({
          where: {
            userId_fbUserId: {
              userId: user.id,
              fbUserId: account.providerAccountId,
            },
          },
          create: {
            userId: user.id,
            fbUserId: account.providerAccountId,
            fbName: user.name ?? null,
            longLivedTokenEnc: encrypt(longLived.access_token),
            tokenExpiresAt,
            grantedScopes,
          },
          update: {
            longLivedTokenEnc: encrypt(longLived.access_token),
            tokenExpiresAt,
            grantedScopes,
          },
        });
      } catch (err) {
        // Never block login on the exchange — surface it and let the user
        // reconnect from Settings → Integrations.
        console.error("[auth] long-lived token exchange failed:", err);
      }
    },
  },

  callbacks: {
    // Database sessions: `user` comes from the DB — expose the id to the app.
    async session({ session, user }) {
      if (session.user) {
        session.user.id = user.id;
      }
      return session;
    },
  },
};