# Custom CRM

A CRM for **Facebook Lead Ads**: capture leads the instant they submit a Meta
Lead Ad, work them through a Kanban / table pipeline, click‑to‑call over Twilio,
generate AI follow‑up drafts, and fire **Meta Conversions API** events
automatically as deals advance.

> This README is a complete, from‑scratch setup guide. It walks you through
> **every** API key and token you need, where to click to get it, how to wire
> the app together, and what work remains to make it fully production‑ready.

---

## Table of contents

1. [What you get](#1-what-you-get)
2. [Tech stack](#2-tech-stack)
3. [How it fits together](#3-how-it-fits-together)
4. [Prerequisites](#4-prerequisites)
5. [Quick start (TL;DR)](#5-quick-start-tldr)
6. [Environment variables — full reference](#6-environment-variables--full-reference)
7. [Getting every credential (step by step)](#7-getting-every-credential-step-by-step)
   - [7.1 PostgreSQL database](#71-postgresql-database--database_url)
   - [7.2 App secrets](#72-app-secrets--nextauth_secret--encryption_key)
   - [7.3 Facebook / Meta app + Login](#73-facebook--meta-app--login)
   - [7.4 Meta webhook (lead ingestion)](#74-meta-webhook--lead-ingestion)
   - [7.5 Meta Pixel + Conversions API](#75-meta-pixel--conversions-api)
   - [7.6 Twilio Voice (click‑to‑call)](#76-twilio-voice-click-to-call)
   - [7.7 AI provider (Anthropic / OpenAI)](#77-ai-provider-anthropic--openai)
8. [Database setup](#8-database-setup)
9. [Running locally](#9-running-locally)
10. [Exposing your machine for webhooks (ngrok)](#10-exposing-your-machine-for-webhooks-ngrok)
11. [Testing each feature](#11-testing-each-feature)
12. [Deploying to production](#12-deploying-to-production)
13. [Feature status & future ideas](#13-feature-status--future-ideas)
14. [Troubleshooting](#14-troubleshooting)
15. [Security notes](#15-security-notes)

---

## 1. What you get

| Area | What it does |
| --- | --- |
| **Lead ingestion** | `POST /api/webhooks/facebook` verifies Meta's signature, fetches the full lead from the Graph API, and upserts idempotently on `fbLeadgenId`. |
| **Settings → Integrations** | Self‑serve setup at `/settings`: pick a Facebook Page (its token is stored encrypted), one‑click **Subscribe webhooks**, and save Pixel ID + CAPI token — no env vars needed for CAPI. |
| **Pipeline** | Kanban board (drag‑and‑drop) + table view, both optimistic with rollback on failure, plus a live KPI row, search (name/phone/email/campaign), and a source filter. |
| **Manual leads** | **Add lead** on the dashboard and **Edit** on the lead page (name, phone, email, deal value, notes) via `POST /api/leads` / `PATCH /api/leads/[id]`. |
| **Click‑to‑call** | Browser softphone via Twilio; the server dials the lead's number of record — the browser only sends a `leadId`. |
| **AI follow‑ups** | One structured LLM call → matched email + WhatsApp drafts, persisted to the `AiDraft` table. Nothing sends automatically. |
| **Conversions API** | Stage changes write a **transactional outbox** (`CapiEvent`) in the same transaction as the status change, then a worker delivers to Meta with retries + replay (`/api/cron/capi`). `WON` sends `value`/`currency` when a deal value is set. |
| **Timeline & audit** | Append‑only, race‑free `jsonb` timeline per lead; audit log rows written for lead edits, page connection, and CAPI config changes. |

## 2. Tech stack

- **Next.js 14** (App Router) · **TypeScript** · **Tailwind CSS** + shadcn/ui
- **Prisma** ORM · **PostgreSQL**
- **NextAuth** (Facebook Login, database sessions)
- **Twilio Voice SDK** · **Anthropic / OpenAI** SDKs · **Zustand**

## 3. How it fits together

```
Facebook Lead Ad  ──webhook──▶  /api/webhooks/facebook ──▶  Graph API fetch ──▶  Lead (DB)
                                                                                   │
Agent signs in (Facebook) ──▶ NextAuth ──▶ session + encrypted tokens              ▼
                                                                          Kanban / Table UI
Drag lead to new stage ──▶ /api/leads/update-status ──▶ timeline + Meta Conversions API
Click "call" ──▶ Twilio token ──▶ browser dials ──▶ /api/twilio/voice ──▶ status callbacks ──▶ timeline
Click "Generate follow‑up" ──▶ /api/ai/generate-draft ──▶ Anthropic/OpenAI ──▶ email + WhatsApp drafts
```

## 4. Prerequisites

- **Node.js 18.18+** (Node 20 LTS recommended) and npm
- A **PostgreSQL** database (local or hosted)
- Accounts you'll create along the way: **Meta for Developers**, **Twilio**,
  and **Anthropic** (or **OpenAI**)
- **ngrok** (or any tunnel) for receiving webhooks during local development

---

## 5. Quick start (TL;DR)

```bash
# 1. install
npm install

# 2. configure
cp .env.example .env
#   then fill in .env — see section 6 & 7

# 3. generate secrets (paste into .env)
openssl rand -base64 32   # NEXTAUTH_SECRET
openssl rand -hex 32      # ENCRYPTION_KEY

# 4. create the database tables
npm run db:push

# 5. run
npm run dev                # http://localhost:3000
```

Auth works with just a Facebook App ID/Secret + `email,public_profile`. Twilio,
AI, webhooks, and CAPI are each independently optional — set them up when you
want that feature.

---

## 6. Environment variables — full reference

Copy `.env.example` → `.env`. Everything below lives in `.env`.

| Variable | Required for | Notes |
| --- | --- | --- |
| `DATABASE_URL` | **Everything** | PostgreSQL connection string. |
| `APP_URL` | Twilio, webhooks | Public base URL. `http://localhost:3000` in dev; your ngrok/https URL when receiving callbacks. |
| `NEXTAUTH_URL` | Auth | Must equal the URL you browse to (e.g. `http://localhost:3000`). |
| `NEXTAUTH_SECRET` | Auth | Random 32‑byte secret. |
| `ENCRYPTION_KEY` | Auth, CAPI | 32‑byte key (64 hex chars) for AES‑256‑GCM token encryption. |
| `FACEBOOK_CLIENT_ID` | Auth | Meta App ID. |
| `FACEBOOK_CLIENT_SECRET` | Auth | Meta App Secret. |
| `FACEBOOK_LOGIN_CONFIG_ID` | Business login | Only for "Facebook Login for Business" apps. Leave blank otherwise. |
| `FACEBOOK_SCOPES` | Business features | Extra scopes, comma‑separated. Defaults to `email,public_profile`. |
| `FACEBOOK_WEBHOOK_VERIFY_TOKEN` | Webhooks | Any string you invent; you paste the same value into Meta. |
| `META_GRAPH_VERSION` | Meta calls | Defaults to `v20.0`. |
| `META_PIXEL_ID` | CAPI | Your Pixel / dataset ID. |
| `META_CAPI_TOKEN` | CAPI | Conversions API access token from Events Manager. |
| `META_CAPI_TEST_EVENT_CODE` | CAPI (testing) | Shows events under Events Manager → Test Events. |
| `TWILIO_ACCOUNT_SID` | Calling | From the Twilio Console dashboard. |
| `TWILIO_AUTH_TOKEN` | Calling | Used to validate Twilio webhook signatures. |
| `TWILIO_API_KEY_SID` | Calling | API Key SID (for signing browser access tokens). |
| `TWILIO_API_KEY_SECRET` | Calling | API Key secret (shown once). |
| `TWILIO_TWIML_APP_SID` | Calling | TwiML App SID (points Voice at `/api/twilio/voice`). |
| `TWILIO_CALLER_ID` | Calling | Verified Twilio number in E.164 (e.g. `+14155551234`). |
| `TWILIO_VALIDATE_WEBHOOKS` | Calling | `true` in prod. `false` skips signature checks (local only). |
| `CRON_SECRET` | CAPI worker | Protects `/api/cron/capi` (`Authorization: Bearer …`). Vercel Cron sends it automatically. Blank = open (dev only). |
| `AI_PROVIDER` | AI drafts | `anthropic` (default) or `openai`. |
| `ANTHROPIC_API_KEY` | AI drafts | If provider = anthropic. |
| `AI_MODEL` | AI drafts | Anthropic model id (default `claude-sonnet-4-6`). |
| `OPENAI_API_KEY` | AI drafts | If provider = openai. |
| `AI_MODEL_OPENAI` | AI drafts | OpenAI model id (default `gpt-4o-mini`). |

---

## 7. Getting every credential (step by step)

### 7.1 PostgreSQL database → `DATABASE_URL`

Pick **one**:

**Option A — Local Postgres**
1. Install Postgres (macOS: `brew install postgresql@16`; Windows: the EDB
   installer; Linux: your package manager) and start it.
2. Create a database:
   ```bash
   createdb custom_crm
   ```
3. Your URL:
   ```
   DATABASE_URL="postgresql://<user>:<password>@localhost:5432/custom_crm?schema=public"
   ```

**Option B — Hosted (free tiers)** — Neon, Supabase, or Railway.
1. Create a project at [neon.tech](https://neon.tech) (or supabase.com /
   railway.app).
2. Copy the **connection string** it gives you (Neon: "Connection Details" →
   `postgresql://…`). For Supabase use the **Connection Pooling** string for
   the app and the direct string for migrations.
3. Paste it as `DATABASE_URL`. Make sure it ends with `?sslmode=require` if the
   provider requires SSL (Neon does).

### 7.2 App secrets → `NEXTAUTH_SECRET` + `ENCRYPTION_KEY`

Generate both and paste into `.env`:

```bash
openssl rand -base64 32   # → NEXTAUTH_SECRET
openssl rand -hex 32      # → ENCRYPTION_KEY  (must be 64 hex chars)
```

No OpenSSL (Windows without Git Bash)? Use Node:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"  # NEXTAUTH_SECRET
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"     # ENCRYPTION_KEY
```

> `ENCRYPTION_KEY` encrypts stored Facebook/CAPI tokens. **Never change it
> after data exists** — previously encrypted tokens become unreadable.

### 7.3 Facebook / Meta app + Login

This gives you `FACEBOOK_CLIENT_ID` and `FACEBOOK_CLIENT_SECRET` and makes
"Sign in with Facebook" work.

1. Go to **[developers.facebook.com](https://developers.facebook.com/)** →
   **My Apps** → **Create App**.
2. **Use case**: choose **"Authenticate and request data from users with
   Facebook Login"** (or "Other" → **Business** if you plan to use Lead Ads /
   Ads permissions later).
3. After creation, open **App settings → Basic**:
   - **App ID** → `FACEBOOK_CLIENT_ID`
   - **App Secret** (click *Show*) → `FACEBOOK_CLIENT_SECRET`
   - Set **App Domains** to `localhost` (dev) and later your real domain.
4. Add the **Facebook Login** product (left sidebar → **Add Product** →
   Facebook Login → **Set up**).
5. **Facebook Login → Settings**: under **Valid OAuth Redirect URIs** add
   **exactly**:
   ```
   http://localhost:3000/api/auth/callback/facebook
   ```
   Add your production URL too when you deploy:
   ```
   https://yourdomain.com/api/auth/callback/facebook
   ```
   Save changes. *(This exact‑match requirement is the #1 cause of the
   "URL Blocked / redirect failed" error.)*
6. Set `.env`:
   ```
   FACEBOOK_CLIENT_ID="..."
   FACEBOOK_CLIENT_SECRET="..."
   NEXTAUTH_URL="http://localhost:3000"
   ```
7. **Dev mode note:** while the app is in *Development* mode, only people with a
   **role** on the app can log in. Add testers under **App Roles → Roles**, or
   switch the app to **Live** once ready.

**Business permissions (advanced, optional).** Lead retrieval and Ads features
need `pages_show_list`, `pages_manage_ads`, `ads_management`, and
`leads_retrieval`. These require **App Review + Business Verification**, and for
Business‑type apps must be requested via **Facebook Login for Business**:

- Create a configuration under **Facebook Login for Business → Configurations**,
  copy its **Configuration ID** → `FACEBOOK_LOGIN_CONFIG_ID`.
- *Or*, for a classic app you're testing with an admin account, add the scopes
  explicitly:
  ```
  FACEBOOK_SCOPES="email,public_profile,pages_show_list,pages_manage_metadata,pages_manage_ads,ads_management,leads_retrieval"
  ```
  (`pages_manage_metadata` is what the Settings page's **Subscribe webhooks**
  button needs.)
  > Don't request these before you're approved — Facebook returns
  > **"Invalid Scopes"** and the whole login fails. The app defaults to the safe
  > `email,public_profile` for this reason.

### 7.4 Meta webhook → lead ingestion

Delivers new leads to `POST /api/webhooks/facebook`.

1. Invent a random string and set it as `FACEBOOK_WEBHOOK_VERIFY_TOKEN` in
   `.env` (e.g. `openssl rand -hex 16`).
2. Make your app reachable over HTTPS (see [section 10](#10-exposing-your-machine-for-webhooks-ngrok)
   for ngrok) and set `APP_URL` to that URL.
3. In the App Dashboard → **Add Product → Webhooks** (or **Messenger/Webhooks**)
   → choose object **Page**.
4. **Callback URL**: `https://<APP_URL>/api/webhooks/facebook`
   **Verify token**: the same `FACEBOOK_WEBHOOK_VERIFY_TOKEN`.
   Click **Verify and Save** — Meta calls your `GET` handler; it must echo the
   challenge (it will, if the token matches).
5. Under the Page object, **Subscribe** to the **`leadgen`** field.
6. Connect your Page **inside the app**: sign in, open **Settings**
   (`/settings`) → **Load my Pages** → pick the Page → **Connect Page** →
   **Subscribe webhooks**. This stores the Page access token (encrypted) —
   which is what lets the webhook ingester fetch full lead data — and calls
   `POST /{page-id}/subscribed_apps` for you.

> Listing Pages needs `pages_show_list` and subscribing needs
> `pages_manage_metadata` (see 7.3 — business scopes require App Review, or an
> admin/tester role on the app during development). While waiting on review,
> use the [Lead Ads Testing Tool](https://developers.facebook.com/tools/lead-ads-testing)
> to fire test webhooks.

### 7.5 Meta Pixel + Conversions API

Sends server‑side conversion events when leads change stage.

1. Open **[Meta Events Manager](https://business.facebook.com/events_manager)**.
2. Select (or create) your **Pixel / Dataset**. Copy its **ID** →
   `META_PIXEL_ID`.
3. In the dataset → **Settings → Conversions API → Generate access token**.
   Copy it → `META_CAPI_TOKEN`.
4. (Testing) **Test Events** tab → copy the **Test Event Code** →
   `META_CAPI_TEST_EVENT_CODE`. Events then appear live in that tab so you can
   confirm delivery. Remove it in production.

> **Env vars are optional here:** you can instead paste the Pixel ID + CAPI
> token in **Settings → Integrations** inside the app — they're stored
> AES‑256‑GCM encrypted per connected account. If both are set, the env vars
> win.

**How delivery works (outbox):** a stage change writes a `CapiEvent` row in
the *same database transaction* as the status update, so a conversion is never
lost to a Meta outage. Delivery is attempted immediately after commit, and
`GET /api/cron/capi` retries anything still pending (up to 5 attempts;
`?replay=1` re-queues FAILED events). `vercel.json` schedules it daily on
Vercel (Hobby-plan crons are limited to once per day — on Pro you can raise it
to `*/5 * * * *`); for tighter retries, point any external scheduler at that
URL with `Authorization: Bearer $CRON_SECRET`.

### 7.6 Twilio Voice (click‑to‑call)

You need five values + a phone number.

1. Sign up at **[twilio.com](https://www.twilio.com/try-twilio)** and open the
   **[Console](https://console.twilio.com/)**.
2. **Account SID** and **Auth Token** are on the Console dashboard →
   `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`.
3. **Buy a phone number** with **Voice** capability: **Phone Numbers → Manage →
   Buy a number**. Copy it in E.164 → `TWILIO_CALLER_ID` (e.g. `+14155551234`).
   *(Trial accounts can only call verified numbers.)*
4. **Create an API Key**: **Account → API keys & tokens → Create API key**
   (Standard). Copy the **SID** → `TWILIO_API_KEY_SID` and the **Secret**
   (shown once!) → `TWILIO_API_KEY_SECRET`.
5. **Create a TwiML App**: **Voice → TwiML → TwiML Apps → Create new**.
   - **Voice Request URL**: `https://<APP_URL>/api/twilio/voice` (method
     **POST**). This must be an HTTPS URL Twilio can reach (ngrok in dev).
   - Save, then copy the **TwiML App SID** → `TWILIO_TWIML_APP_SID`.
6. Set `TWILIO_VALIDATE_WEBHOOKS="true"` for real use. Only set `false` for
   quick local experiments (it disables signature verification).

> The browser never sends a phone number — it sends a `leadId`, and the server
> dials the lead's stored number. Keep it that way.

### 7.7 AI provider (Anthropic / OpenAI)

Pick one.

**Anthropic (default)**
1. Go to **[console.anthropic.com](https://console.anthropic.com/)** → **API
   Keys → Create Key**. Copy → `ANTHROPIC_API_KEY`.
2. `.env`:
   ```
   AI_PROVIDER="anthropic"
   AI_MODEL="claude-sonnet-4-6"
   ```

**OpenAI**
1. Go to **[platform.openai.com](https://platform.openai.com/api-keys)** →
   **Create new secret key**. Copy → `OPENAI_API_KEY`.
2. `.env`:
   ```
   AI_PROVIDER="openai"
   AI_MODEL_OPENAI="gpt-4o-mini"
   ```

---

## 8. Database setup

With `DATABASE_URL` set:

```bash
# Fast path — push the schema straight to the DB (no migration history):
npm run db:push

# Or, for tracked migrations (recommended for real deployments):
npm run db:migrate       # prompts for a migration name

# Inspect data any time:
npm run db:studio
```

`prisma generate` runs automatically on `npm install` and `npm run build`.

## 9. Running locally

```bash
npm run dev
```

Open **http://localhost:3000**. You'll land on the marketing page → **Sign in
with Facebook** → the **/dashboard** pipeline.

Useful scripts:

| Script | Purpose |
| --- | --- |
| `npm run dev` | Dev server |
| `npm run build` | `prisma generate` + production build |
| `npm run start` | Run the production build |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint |
| `npm run db:push` / `db:migrate` / `db:studio` | Prisma helpers |

## 10. Exposing your machine for webhooks (ngrok)

Meta and Twilio must reach your machine over HTTPS.

```bash
npx ngrok http 3000
```

Copy the `https://xxxx.ngrok-free.app` URL, then:

- Set `APP_URL` **and** `NEXTAUTH_URL` to it (restart `npm run dev` after).
- Use it in the Meta webhook Callback URL and the Twilio TwiML Voice URL.
- Add `https://xxxx.ngrok-free.app/api/auth/callback/facebook` to the app's
  Valid OAuth Redirect URIs.

> The free ngrok URL changes each run — update the three places above whenever
> it does, or use a reserved domain.

## 11. Testing each feature

- **Auth** — sign in; you should land on `/dashboard` and see your avatar in the
  header.
- **Settings** — open `/settings`: connect your Page, subscribe webhooks, and
  save the Pixel/CAPI config. Each step surfaces the exact Meta error if a
  permission is missing.
- **Leads** — use Meta's
  [Lead Ads Testing Tool](https://developers.facebook.com/tools/lead-ads-testing)
  to submit a test lead; it should appear on the board within seconds. Or click
  **Add lead** to create one manually.
- **Pipeline** — drag a card between columns (or change the table's status
  select). The KPI row updates instantly; a `Status Changed` timeline entry is
  written. Try the search box and source filter above the board.
- **Calling** — open a lead with a phone number, click the phone icon, allow the
  mic. The call is logged and the timeline records start/end.
- **AI drafts** — on a lead, click **Generate follow‑up**, add an instruction,
  generate, then copy or open in WhatsApp/email.
- **CAPI** — move a lead to *Contacted/Qualified/Proposal/Won* and watch
  **Events Manager → Test Events** for the event. Check delivery state any time
  with `GET /api/cron/capi` (returns `{sent, failed, remaining}`), or inspect
  the `CapiEvent` table in `npm run db:studio`.

## 12. Deploying to production

The app deploys cleanly to **Vercel**:

1. Push to GitHub and import the repo in Vercel.
2. Add **all** `.env` values as Vercel environment variables. Set `APP_URL` and
   `NEXTAUTH_URL` to your production URL (e.g. `https://crm.yourdomain.com`).
3. Point `DATABASE_URL` at a production Postgres (Neon/Supabase/RDS). Run
   migrations against it: `npx prisma migrate deploy`.
4. Update the Meta redirect URI, Meta webhook callback URL, and Twilio Voice URL
   to the production domain.
5. Set `TWILIO_VALIDATE_WEBHOOKS="true"` and switch the Meta app to **Live**.
6. Set `CRON_SECRET` — `vercel.json` already schedules the CAPI outbox worker
   (`/api/cron/capi`, daily; every 5 min needs Vercel Pro) and Vercel Cron
   authenticates with that secret automatically. On other hosts, schedule
   `curl -H "Authorization: Bearer $CRON_SECRET" https://yourdomain.com/api/cron/capi`
   yourself.

---

## 13. Feature status & future ideas

**Done — shipped in this codebase:**

- ✅ **Settings → Integrations page** (`/settings`) — list your Facebook Pages
  (`GET /me/accounts`), connect one (Page token stored encrypted on
  `ConnectedFacebookAccount`), one‑click **Subscribe webhooks**
  (`POST /{page-id}/subscribed_apps`), and per‑account **Pixel ID + CAPI
  token** (encrypted) so CAPI works without env vars.
- ✅ **CAPI outbox worker** — status changes write a `CapiEvent` PENDING row in
  the same transaction; delivery is post‑commit with up to 5 retries, plus the
  `/api/cron/capi` drain/replay endpoint scheduled by `vercel.json`.
- ✅ **Manual lead + edit UI** — **Add lead** modal on the dashboard
  (`POST /api/leads`) and **Edit** on the lead page
  (`PATCH /api/leads/[id]`), with timeline + audit‑log entries.
- ✅ **AI draft persistence** — both generated drafts are saved to `AiDraft`
  (channel, prompt, model) and referenced from the timeline.
- ✅ **Search & filters** — instant search across name/phone/email/campaign/ad
  plus a source filter, shared by the board and table views.
- ✅ **Purchase value on WON** — CAPI events for `WON` include
  `value`/`currency` when the lead has a deal value.

**Future ideas (not blocking production use):**

1. **Roles & ownership** — enforce `UserRole` (ADMIN/MANAGER/AGENT) and lead
   `ownerId` in queries and mutations (assignment, "my leads" filter,
   admin‑only settings). The schema fields already exist; manual leads are
   auto‑owned by their creator.
2. **Realtime updates** — broadcast `lead.updated` / `call.updated` over SSE or
   WebSockets (the API routes have `// Phase 4/5: broadcast(...)` markers) so
   multiple agents see changes live.
3. **Server‑side pagination** — the pipeline currently loads all leads at once
   (fine into the thousands; the Kanban needs them anyway). Beyond that, add
   cursor pagination to the table view — the schema indexes support it.
4. **Tests & CI** — unit‑test `lib/crypto`, `lib/timeline`, the CAPI
   hashing/mapping, and webhook signature verification; add a CI workflow
   running `typecheck` + `build`.
5. **Observability & rate limiting** — structured logging + error reporting
   (Sentry) and rate‑limit the public webhook and AI endpoints.
6. **Draft "sent" tracking** — flip `AiDraft.sent` when the agent opens
   WhatsApp/email with a draft.

## 14. Troubleshooting

**Sign‑in fails _before_ the Facebook dialog**

| Error | Cause | Fix |
| --- | --- | --- |
| "Invalid Scopes: pages_manage_ads…" | Requesting business scopes without approval | Keep the default scopes; add them only after App Review (see 7.3). |
| "URL Blocked: redirect failed" | Redirect URI not whitelisted / `NEXTAUTH_URL` mismatch | Add the exact `…/api/auth/callback/facebook` URL; match `NEXTAUTH_URL` to the browsed URL. |
| "Invalid App ID" | `FACEBOOK_CLIENT_ID` unset/wrong | Set it from App settings → Basic. |
| "App not active" | App in Dev mode + non‑role user | Add the user as a tester or set the app Live. |

**Sign‑in fails _after_ Facebook (redirects back, then errors)** — almost always
the database isn't migrated. Run `npm run db:push`. Also confirm `DATABASE_URL`
is reachable and `NEXTAUTH_SECRET` is set.

**Twilio call won't start** — check `TWILIO_*` values, that the TwiML App Voice
URL points at `https://<APP_URL>/api/twilio/voice`, that `APP_URL` is your
ngrok/https URL, and (trial accounts) that the destination number is verified.

**AI drafts return 503** — the provider key isn't set (`ANTHROPIC_API_KEY` or
`OPENAI_API_KEY`) for the selected `AI_PROVIDER`.

**Webhook verification fails** — `FACEBOOK_WEBHOOK_VERIFY_TOKEN` in `.env` must
match what you typed in the Meta webhook config, and `APP_URL` must be the
public HTTPS URL.

## 15. Security notes

- Facebook and CAPI tokens are stored **AES‑256‑GCM encrypted** via
  `lib/crypto.ts` — never in plaintext. Keep `ENCRYPTION_KEY` secret and stable.
- Twilio and Meta webhooks are **signature‑verified** (`X-Twilio-Signature`,
  `X-Hub-Signature-256`). Keep `TWILIO_VALIDATE_WEBHOOKS="true"` in production.
- The browser dialer can't dial arbitrary numbers — it only sends a `leadId`;
  the server resolves the number.
- Never commit `.env` (it's git‑ignored). Rotate any secret that leaks.
