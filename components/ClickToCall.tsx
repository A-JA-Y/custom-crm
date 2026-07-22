"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Device, type Call } from "@twilio/voice-sdk";
import { Mic, MicOff, Phone, PhoneOff } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/**
 * One Device for the whole tab, created lazily on the first call and reused
 * by every ClickToCall instance — multiple Devices fight over the mic and
 * burn token requests. Token refresh rides the SDK's tokenWillExpire event.
 */
let devicePromise: Promise<Device> | null = null;

async function fetchToken(): Promise<string> {
  const res = await fetch("/api/twilio/token");
  if (!res.ok) throw new Error("Couldn't get a calling token");
  const { token } = (await res.json()) as { token: string };
  return token;
}

async function getDevice(): Promise<Device> {
  if (!devicePromise) {
    devicePromise = (async () => {
      const device = new Device(await fetchToken(), { logLevel: "error" });
      device.on("tokenWillExpire", async () => {
        try {
          device.updateToken(await fetchToken());
        } catch {
          console.error("[twilio] token refresh failed");
        }
      });
      device.on("error", (err) => console.error("[twilio] device error:", err));
      return device;
    })().catch((err) => {
      devicePromise = null; // allow a retry on the next click
      throw err;
    });
  }
  return devicePromise;
}

type CallState = "idle" | "dialing" | "connected" | "ended";

function formatClock(totalSec: number): string {
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export function ClickToCall({
  leadId,
  phone,
}: {
  leadId: string;
  phone: string | null;
}) {
  const router = useRouter();
  const [state, setState] = useState<CallState>("idle");
  const [seconds, setSeconds] = useState(0);
  const [muted, setMuted] = useState(false);

  const callRef = useRef<Call | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopTimer = () => {
    if (timerRef.current) clearInterval(timerRef.current);
    timerRef.current = null;
  };

  // Hang up if the component unmounts mid-call (navigation away).
  useEffect(() => {
    return () => {
      callRef.current?.disconnect();
      stopTimer();
    };
  }, []);

  const endCall = () => {
    stopTimer();
    callRef.current = null;
    setMuted(false);
    setState("ended");
    // Twilio's status callback has written the CallLog + timeline entry by
    // now (or will within a second) — re-pull the server-rendered timeline.
    setTimeout(() => {
      setState("idle");
      setSeconds(0);
      router.refresh();
    }, 1200);
  };

  const startCall = async () => {
    setState("dialing");
    setSeconds(0);
    try {
      const device = await getDevice();
      // Only the leadId crosses the wire — the server dials the lead's
      // number of record (see /api/twilio/voice).
      const call = await device.connect({ params: { leadId } });
      callRef.current = call;

      call.on("accept", () => {
        setState("connected");
        timerRef.current = setInterval(() => setSeconds((s) => s + 1), 1000);
      });
      call.on("disconnect", endCall);
      call.on("cancel", endCall);
      call.on("error", (err) => {
        toast.error("Call failed", { description: err.message });
        endCall();
      });
    } catch (err) {
      setState("idle");
      toast.error("Couldn't start the call", {
        description:
          err instanceof Error && /Permission|NotAllowed/i.test(err.message)
            ? "Allow microphone access and try again."
            : err instanceof Error
              ? err.message
              : "Check your connection and try again.",
      });
    }
  };

  const toggleMute = () => {
    const call = callRef.current;
    if (!call) return;
    const next = !muted;
    call.mute(next);
    setMuted(next);
  };

  if (!phone) return null;

  if (state === "idle") {
    return (
      <Button
        variant="ghost"
        size="icon"
        className="h-8 w-8"
        onClick={startCall}
        aria-label={`Call ${phone}`}
        title={`Call ${phone}`}
      >
        <Phone className="h-4 w-4" aria-hidden />
      </Button>
    );
  }

  const label =
    state === "dialing"
      ? "Dialing…"
      : state === "connected"
        ? formatClock(seconds)
        : "Call ended";

  return (
    <div className="inline-flex items-center gap-2 rounded-full border bg-muted/50 py-1 pl-3 pr-1">
      <span
        className={cn(
          "h-2 w-2 rounded-full",
          state === "dialing" && "animate-pulse bg-amber-500",
          state === "connected" && "bg-emerald-500",
          state === "ended" && "bg-muted-foreground",
        )}
        aria-hidden
      />
      <span className="text-xs font-medium tabular-nums">{label}</span>

      {state === "connected" && (
        <Button
          variant="ghost"
          size="icon"
          className="h-7 w-7"
          onClick={toggleMute}
          aria-label={muted ? "Unmute" : "Mute"}
        >
          {muted ? (
            <MicOff className="h-3.5 w-3.5" aria-hidden />
          ) : (
            <Mic className="h-3.5 w-3.5" aria-hidden />
          )}
        </Button>
      )}

      {state !== "ended" && (
        <Button
          variant="destructive"
          size="icon"
          className="h-7 w-7 rounded-full"
          onClick={() => callRef.current?.disconnect()}
          aria-label="Hang up"
        >
          <PhoneOff className="h-3.5 w-3.5" aria-hidden />
        </Button>
      )}
    </div>
  );
}