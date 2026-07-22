import Anthropic from "@anthropic-ai/sdk";
import OpenAI from "openai";
import { z } from "zod";
import type { Lead } from "@prisma/client";

/**
 * One LLM call → both drafts, as strict JSON. A single structured call keeps
 * the email and WhatsApp message consistent with each other (same intent,
 * same facts) and halves latency/cost versus two calls.
 *
 * Provider: AI_PROVIDER=anthropic|openai.
 * Models:   AI_MODEL (Anthropic, default claude-sonnet-4-6) /
 *           AI_MODEL_OPENAI (default gpt-4o-mini).
 * Current Anthropic model ids: https://docs.claude.com/en/api/overview
 */

const DraftSchema = z.object({
  email: z.object({
    subject: z.string().min(1).max(200),
    body: z.string().min(1),
  }),
  whatsapp: z.string().min(1).max(1500),
});

export type DraftResult = z.infer<typeof DraftSchema> & { model: string };

// ---------------------------------------------------------------------------
// Prompt construction
// ---------------------------------------------------------------------------

const SYSTEM_PROMPT = `You draft follow-up messages for a CRM agent working inbound leads from ad campaigns (real estate, local services, SaaS). Write like a capable human agent: specific, warm, brief, never pushy. No marketing clichés ("hope this finds you well", "just checking in"). Never invent facts — if a detail is not in the lead data provided, do not claim it.

Return ONLY a JSON object — no markdown fences, no commentary:
{"email":{"subject":string,"body":string},"whatsapp":string}

Email: 90–150 words, plain text (no markdown), personalized to the lead and the campaign they came from, exactly one clear next step, sign off with the agent's name.
WhatsApp: under 450 characters, conversational, at most one emoji, WhatsApp formatting only (*bold*, _italic_), one question or call to action, no links unless the instruction asks for one.
Write in the language of the agent's instruction (default English; Hinglish is fine if the instruction uses it).`;

type TimelineEntry = { event: string; timestamp: string; details?: string };

function historyLines(timeline: unknown, limit = 8): string[] {
  if (!Array.isArray(timeline)) return [];
  return timeline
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
    )
    .slice(0, limit)
    .map((e) => {
      const at = new Date(e.timestamp).toLocaleString("en-IN", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      });
      return `- ${at} — ${e.event}${e.details ? `: ${e.details}` : ""}`;
    });
}

function buildUserPrompt(
  lead: Lead,
  instruction: string,
  agentName: string,
): string {
  const history = historyLines(lead.timeline);
  return [
    "LEAD",
    `Name: ${lead.fullName ?? "unknown"}`,
    `Campaign: ${lead.campaignName ?? "unknown"} | Ad: ${lead.adName ?? "unknown"}`,
    `Pipeline status: ${lead.status}`,
    `Has phone: ${lead.phone ? "yes" : "no"} | Has email: ${lead.email ? "yes" : "no"}`,
    "",
    "RECENT HISTORY (newest first)",
    history.length ? history.join("\n") : "- (no activity yet)",
    "",
    "AGENT INSTRUCTION",
    instruction.trim() || "Write a friendly first follow-up for this lead.",
    "",
    `AGENT NAME: ${agentName}`,
    "",
    "Generate the JSON now.",
  ].join("\n");
}

// ---------------------------------------------------------------------------
// Providers
// ---------------------------------------------------------------------------

async function callAnthropic(user: string): Promise<{ text: string; model: string }> {
  if (!process.env.ANTHROPIC_API_KEY) {
    throw new Error("ANTHROPIC_API_KEY is not set");
  }
  const model = process.env.AI_MODEL ?? "claude-sonnet-4-6";
  const client = new Anthropic();
  const msg = await client.messages.create({
    model,
    max_tokens: 1000,
    system: SYSTEM_PROMPT,
    messages: [{ role: "user", content: user }],
  });
  const text = msg.content
    .map((block) => (block.type === "text" ? block.text : ""))
    .join("");
  return { text, model };
}

async function callOpenAI(user: string): Promise<{ text: string; model: string }> {
  if (!process.env.OPENAI_API_KEY) {
    throw new Error("OPENAI_API_KEY is not set");
  }
  const model = process.env.AI_MODEL_OPENAI ?? "gpt-4o-mini";
  const client = new OpenAI();
  const res = await client.chat.completions.create({
    model,
    max_tokens: 1000,
    messages: [
      { role: "system", content: SYSTEM_PROMPT },
      { role: "user", content: user },
    ],
  });
  return { text: res.choices[0]?.message?.content ?? "", model };
}

// ---------------------------------------------------------------------------
// Parsing — tolerate fenced or preambled output, then validate strictly
// ---------------------------------------------------------------------------

function extractDraftJson(raw: string): z.infer<typeof DraftSchema> {
  const cleaned = raw.replace(/```json|```/g, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end <= start) {
    throw new Error("Model response contained no JSON object");
  }
  const parsed = JSON.parse(cleaned.slice(start, end + 1));
  return DraftSchema.parse(parsed);
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export async function generateFollowUpDrafts(opts: {
  lead: Lead;
  instruction: string;
  agentName: string;
}): Promise<DraftResult> {
  const user = buildUserPrompt(opts.lead, opts.instruction, opts.agentName);

  const provider = (process.env.AI_PROVIDER ?? "anthropic").toLowerCase();
  const { text, model } =
    provider === "openai" ? await callOpenAI(user) : await callAnthropic(user);

  return { ...extractDraftJson(text), model };
}