"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Pencil, Plus } from "lucide-react";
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
import { useLeadStore, type LeadRow } from "@/stores/lead-store";

type EditableLead = {
  id: string;
  fullName: string | null;
  email: string | null;
  phone: string | null;
  dealValue: number | null;
  currency: string | null;
  notes: string | null;
};

/**
 * Create (no `lead` prop) or edit (with `lead`) a lead's details. Creation
 * pushes the new lead into the pipeline store; edits refresh the
 * server-rendered detail page.
 */
export function LeadFormModal({ lead }: { lead?: EditableLead }) {
  const router = useRouter();
  const upsertLead = useLeadStore((s) => s.upsertLead);

  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [fullName, setFullName] = useState(lead?.fullName ?? "");
  const [email, setEmail] = useState(lead?.email ?? "");
  const [phone, setPhone] = useState(lead?.phone ?? "");
  const [dealValue, setDealValue] = useState(
    lead?.dealValue != null ? String(lead.dealValue) : "",
  );
  const [notes, setNotes] = useState(lead?.notes ?? "");

  const isEdit = !!lead;

  const save = async () => {
    const value = dealValue.trim() === "" ? null : Number(dealValue);
    if (value !== null && (!Number.isFinite(value) || value < 0)) {
      toast.error("Deal value must be a non-negative number");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch(isEdit ? `/api/leads/${lead.id}` : "/api/leads", {
        method: isEdit ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName,
          email,
          phone,
          dealValue: value,
          notes,
        }),
      });
      const body = (await res.json().catch(() => null)) as {
        lead?: LeadRow;
        error?: string;
      } | null;
      if (!res.ok) {
        throw new Error(body?.error ?? `Request failed (${res.status})`);
      }

      if (isEdit) {
        toast.success("Lead updated");
        router.refresh();
      } else {
        if (body?.lead) upsertLead(body.lead);
        toast.success("Lead added");
        setFullName("");
        setEmail("");
        setPhone("");
        setDealValue("");
        setNotes("");
      }
      setOpen(false);
    } catch (err) {
      toast.error(isEdit ? "Couldn't update lead" : "Couldn't add lead", {
        description: err instanceof Error ? err.message : undefined,
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        {isEdit ? (
          <Button variant="outline" size="sm" className="gap-1.5">
            <Pencil className="h-4 w-4" aria-hidden />
            Edit
          </Button>
        ) : (
          <Button size="sm" className="gap-1.5">
            <Plus className="h-4 w-4" aria-hidden />
            Add lead
          </Button>
        )}
      </DialogTrigger>

      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{isEdit ? "Edit lead" : "Add lead"}</DialogTitle>
          <DialogDescription>
            {isEdit
              ? "Update contact and deal details. Pipeline stage changes happen on the board."
              : "Manually add a lead to the top of the New column."}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="lead-name">Name</Label>
            <Input
              id="lead-name"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="Jane Doe"
              disabled={saving}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="lead-phone">Phone</Label>
              <Input
                id="lead-phone"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 98765 43210"
                disabled={saving}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lead-email">Email</Label>
              <Input
                id="lead-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="jane@example.com"
                disabled={saving}
              />
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lead-value">Deal value (INR)</Label>
            <Input
              id="lead-value"
              inputMode="decimal"
              value={dealValue}
              onChange={(e) => setDealValue(e.target.value)}
              placeholder="e.g. 50000"
              disabled={saving}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="lead-notes">Notes</Label>
            <Textarea
              id="lead-notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              rows={3}
              disabled={saving}
            />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setOpen(false)}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button size="sm" onClick={save} disabled={saving} className="gap-1.5">
              {saving && (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              )}
              {isEdit ? "Save changes" : "Add lead"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
