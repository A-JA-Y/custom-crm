import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { z } from "zod";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { appendTimeline } from "@/lib/timeline";
import { generateFollowUpDrafts } from "@/lib/ai/draft";

export const runtime = "nodejs";
export const maxDuration = 60; // LLM calls can take a while on long histories

const BodySchema = z.object({
  leadId: z.string().min(1),
  // The agent's steering instruction, e.g. "Ask them if they prefer a
  // morning or evening demo slot".
  context: z.string().max(500).optional().default(""),
});

export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const parsed = BodySchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid request body", issues: parsed.error.flatten() },
      { status: 400 },
    );
  }
  const { leadId, context } = parsed.data;

  const lead = await prisma.lead.findUnique({ where: { id: leadId } });
  if (!lead) {
    return NextResponse.json({ error: "Lead not found" }, { status: 404 });
  }

  try {
    const drafts = await generateFollowUpDrafts({
      lead,
      instruction: context,
      agentName: session.user.name ?? session.user.email ?? "Your agent",
    });

    // Persist both drafts so they're auditable and reusable later.
    const [emailDraft, whatsappDraft] = await prisma.$transaction([
      prisma.aiDraft.create({
        data: {
          leadId,
          userId: session.user.id,
          channel: "EMAIL",
          userPrompt: context || null,
          content: `Subject: ${drafts.email.subject}\n\n${drafts.email.body}`,
          model: drafts.model,
        },
      }),
      prisma.aiDraft.create({
        data: {
          leadId,
          userId: session.user.id,
          channel: "WHATSAPP",
          userPrompt: context || null,
          content: drafts.whatsapp,
          model: drafts.model,
        },
      }),
    ]);

    // Recorded so the NEXT generation's "past history" includes this one —
    // the model won't repeat itself across follow-ups.
    await appendTimeline(leadId, {
      event: "AI Draft Generated",
      details: context
        ? `"${context.slice(0, 120)}${context.length > 120 ? "…" : ""}"`
        : "Follow-up drafts (email + WhatsApp)",
      meta: {
        model: drafts.model,
        draftIds: [emailDraft.id, whatsappDraft.id],
        agentId: session.user.id,
        agent: session.user.email,
      },
    });

    return NextResponse.json({
      ...drafts,
      draftIds: { email: emailDraft.id, whatsapp: whatsappDraft.id },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Generation failed";
    console.error("[ai-draft]", message);

    const isConfig = /API_KEY is not set/.test(message);
    return NextResponse.json(
      {
        error: isConfig
          ? "AI drafting isn't configured on the server"
          : "Couldn't generate drafts — try again",
      },
      { status: isConfig ? 503 : 502 },
    );
  }
}