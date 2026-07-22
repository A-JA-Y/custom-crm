import Link from "next/link";
import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import {
  Sparkles,
  KanbanSquare,
  PhoneCall,
  Bot,
  BarChart3,
} from "lucide-react";
import { authOptions } from "@/lib/auth";
import { Button } from "@/components/ui/button";

export const dynamic = "force-dynamic";

const FEATURES = [
  {
    icon: KanbanSquare,
    title: "Visual pipeline",
    body: "Drag leads across a Kanban board or work them in a table — both optimistic and always in sync.",
  },
  {
    icon: PhoneCall,
    title: "Click-to-call",
    body: "Call leads from the browser over Twilio. Every call is logged to the lead's timeline automatically.",
  },
  {
    icon: Bot,
    title: "AI follow-ups",
    body: "Generate matched email + WhatsApp drafts in one click. You stay in control — nothing sends itself.",
  },
  {
    icon: BarChart3,
    title: "Auto conversions",
    body: "Stage changes fire Meta Conversions API events, so your ad optimization learns from real outcomes.",
  },
];

export default async function Home() {
  const session = await getServerSession(authOptions);
  if (session) redirect("/dashboard");

  return (
    <main className="relative flex min-h-screen flex-col">
      {/* soft backdrop */}
      <div
        className="pointer-events-none absolute inset-0 -z-10 bg-gradient-to-b from-muted/40 to-background"
        aria-hidden
      />

      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-6 py-6">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 items-center justify-center rounded-md bg-primary text-primary-foreground">
            <Sparkles className="h-4 w-4" aria-hidden />
          </span>
          <span className="text-sm font-semibold tracking-tight">
            Custom CRM
          </span>
        </div>
        <Button asChild variant="ghost" size="sm">
          <Link href="/api/auth/signin?callbackUrl=/dashboard">Sign in</Link>
        </Button>
      </header>

      <section className="mx-auto flex w-full max-w-3xl flex-col items-center gap-6 px-6 py-16 text-center sm:py-24">
        <span className="inline-flex items-center gap-1.5 rounded-full border bg-background px-3 py-1 text-xs font-medium text-muted-foreground">
          <Sparkles className="h-3.5 w-3.5" aria-hidden />
          Facebook Lead Ads → closed deals
        </span>
        <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">
          Turn ad leads into revenue, faster
        </h1>
        <p className="max-w-xl text-lg text-muted-foreground">
          Capture Facebook Lead Ads the moment they submit, work them through
          your pipeline, call and follow up — and fire Meta conversions
          automatically as deals progress.
        </p>
        <div className="flex flex-col items-center gap-3">
          <Button asChild size="lg">
            <Link href="/api/auth/signin?callbackUrl=/dashboard">
              Sign in with Facebook
            </Link>
          </Button>
          <p className="text-xs text-muted-foreground">
            Business permissions are requested on sign-in.
          </p>
        </div>
      </section>

      <section className="mx-auto grid w-full max-w-5xl grid-cols-1 gap-4 px-6 pb-24 sm:grid-cols-2 lg:grid-cols-4">
        {FEATURES.map((f) => (
          <div key={f.title} className="rounded-xl border bg-card p-5 text-left">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-muted text-foreground">
              <f.icon className="h-5 w-5" aria-hidden />
            </span>
            <h3 className="mt-3 text-sm font-semibold">{f.title}</h3>
            <p className="mt-1 text-sm text-muted-foreground">{f.body}</p>
          </div>
        ))}
      </section>
    </main>
  );
}
