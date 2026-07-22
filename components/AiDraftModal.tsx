"use client";

import { useState } from "react";
import { Copy, Loader2, Mail, MessageCircle, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

type Drafts = {
  email: { subject: string; body: string };
  whatsapp: string;
};

async function copyText(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`${what} copied`);
  } catch {
    toast.error("Couldn't copy — select the text and copy manually");
  }
}

/**
 * Drafts are suggestions: the agent edits in place, then copies or hands off
 * to WhatsApp/email themselves. Nothing is ever sent automatically.
 */
export function AiDraftModal({
  leadId,
  phone,
  email,
}: {
  leadId: string;
  phone: string | null;
  email: string | null;
}) {
  const [open, setOpen] = useState(false);
  const [instruction, setInstruction] = useState("");
  const [loading, setLoading] = useState(false);
  const [drafts, setDrafts] = useState<Drafts | null>(null);

  const generate = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/ai/generate-draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ leadId, context: instruction }),
      });
      const body = (await res.json()) as Drafts & { error?: string };
      if (!res.ok) throw new Error(body.error ?? `Request failed (${res.status})`);
      setDrafts({ email: body.email, whatsapp: body.whatsapp });
    } catch (err) {
      toast.error("Draft generation failed", {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setLoading(false);
    }
  };

  // wa.me wants digits only, country code included, NO plus sign:
  // https://wa.me/919876543210?text=...
  const waHref =
    phone && drafts
      ? `https://wa.me/${phone.replace(/\D/g, "")}?text=${encodeURIComponent(drafts.whatsapp)}`
      : null;

  const mailHref =
    email && drafts
      ? `mailto:${email}?subject=${encodeURIComponent(drafts.email.subject)}&body=${encodeURIComponent(drafts.email.body)}`
      : null;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="gap-1.5">
          <Sparkles className="h-4 w-4" aria-hidden />
          Generate Follow-up
        </Button>
      </DialogTrigger>

      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>AI follow-up drafts</DialogTitle>
          <DialogDescription>
            Steer the drafts, edit them in place, then copy or open in
            WhatsApp/email. Nothing sends automatically.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <Label htmlFor="draft-instruction">What should this message do?</Label>
          <Textarea
            id="draft-instruction"
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            placeholder='e.g. "Ask them if they prefer a morning or evening demo slot"'
            rows={2}
            maxLength={500}
            disabled={loading}
          />
          <Button onClick={generate} disabled={loading} className="gap-1.5">
            {loading ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            ) : (
              <Sparkles className="h-4 w-4" aria-hidden />
            )}
            {drafts ? "Regenerate" : "Generate drafts"}
          </Button>
        </div>

        {drafts && (
          <div className="space-y-6 pt-2">
            {/* ---------------- Email ---------------- */}
            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="flex items-center gap-1.5">
                  <Mail className="h-4 w-4" aria-hidden />
                  Email draft
                </Label>
                <div className="flex gap-1.5">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 gap-1"
                    onClick={() =>
                      copyText(
                        `Subject: ${drafts.email.subject}\n\n${drafts.email.body}`,
                        "Email",
                      )
                    }
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden />
                    Copy
                  </Button>
                  {mailHref && (
                    <Button asChild variant="ghost" size="sm" className="h-7">
                      <a href={mailHref}>Open in email</a>
                    </Button>
                  )}
                </div>
              </div>
              <Input
                value={drafts.email.subject}
                onChange={(e) =>
                  setDrafts({
                    ...drafts,
                    email: { ...drafts.email, subject: e.target.value },
                  })
                }
                aria-label="Email subject"
              />
              <Textarea
                value={drafts.email.body}
                onChange={(e) =>
                  setDrafts({
                    ...drafts,
                    email: { ...drafts.email, body: e.target.value },
                  })
                }
                rows={8}
                aria-label="Email body"
              />
            </section>

            {/* ---------------- WhatsApp ---------------- */}
            <section className="space-y-2">
              <div className="flex items-center justify-between">
                <Label className="flex items-center gap-1.5">
                  <MessageCircle className="h-4 w-4" aria-hidden />
                  WhatsApp draft
                </Label>
                <div className="flex gap-1.5">
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 gap-1"
                    onClick={() => copyText(drafts.whatsapp, "WhatsApp message")}
                  >
                    <Copy className="h-3.5 w-3.5" aria-hidden />
                    Copy
                  </Button>
                  {waHref && (
                    <Button asChild size="sm" className="h-7">
                      <a href={waHref} target="_blank" rel="noopener noreferrer">
                        Open in WhatsApp
                      </a>
                    </Button>
                  )}
                </div>
              </div>
              <Textarea
                value={drafts.whatsapp}
                onChange={(e) =>
                  setDrafts({ ...drafts, whatsapp: e.target.value })
                }
                rows={5}
                aria-label="WhatsApp message"
              />
              <p className="text-right text-xs text-muted-foreground tabular-nums">
                {drafts.whatsapp.length} chars
              </p>
            </section>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}