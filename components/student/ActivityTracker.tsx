"use client";

import { useEffect } from "react";

type Props = {
  token: string;
  page: "dashboard" | "meeting";
  meetingId?: string;
};

type UaData = {
  getHighEntropyValues?: (hints: string[]) => Promise<{ model?: string }>;
};

function randomVisitId(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(36).padStart(2, "0")).join("");
}

// Ochrona przed podwójnym wywołaniem efektu (React Strict Mode w dev).
let lastKey = "";
let lastAt = 0;

// Niewidoczny komponent: zgłasza wejście na stronę i czas jej oglądania.
// Dane widzi wyłącznie nauczyciel.
export function ActivityTracker({ token, page, meetingId }: Props) {
  useEffect(() => {
    const key = `${token}:${page}:${meetingId ?? ""}`;
    const now = Date.now();
    if (key === lastKey && now - lastAt < 2000) return;
    lastKey = key;
    lastAt = now;

    const visitId = randomVisitId();
    let visibleSince: number | null =
      document.visibilityState === "visible" ? Date.now() : null;
    let accumulated = 0;
    let started = false;
    let disposed = false;

    function seconds(): number {
      const live = visibleSince ? Date.now() - visibleSince : 0;
      return Math.round((accumulated + live) / 1000);
    }

    function send(payload: Record<string, unknown>) {
      const body = JSON.stringify({ token, visitId, ...payload });
      if (payload.kind === "ping" && navigator.sendBeacon) {
        navigator.sendBeacon(
          "/api/student/track",
          new Blob([body], { type: "application/json" }),
        );
        return;
      }
      void fetch("/api/student/track", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        keepalive: true,
      }).catch(() => {});
    }

    function flush() {
      if (started) send({ kind: "ping", duration: seconds() });
    }

    function onVisibility() {
      if (document.visibilityState === "hidden") {
        if (visibleSince) accumulated += Date.now() - visibleSince;
        visibleSince = null;
        flush();
      } else {
        visibleSince = Date.now();
      }
    }

    async function start() {
      let model: string | undefined;
      try {
        const uaData = (navigator as Navigator & { userAgentData?: UaData })
          .userAgentData;
        const high = await uaData?.getHighEntropyValues?.(["model"]);
        model = high?.model || undefined;
      } catch {
        model = undefined;
      }
      if (disposed) return;

      const params = new URLSearchParams(window.location.search);
      let referrer: string | null = null;
      try {
        if (document.referrer) {
          const ref = new URL(document.referrer);
          if (ref.origin !== window.location.origin) referrer = ref.host;
        }
      } catch {
        referrer = null;
      }

      send({
        kind: "view",
        page,
        meetingId,
        src: params.get("src"),
        referrer,
        hints: {
          screen: `${window.screen.width}x${window.screen.height}`,
          tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
          lang: navigator.language,
          model,
          touch: navigator.maxTouchPoints > 1,
        },
      });
      started = true;
    }

    void start();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", flush);
    const heartbeat = window.setInterval(() => {
      if (document.visibilityState === "visible") flush();
    }, 60_000);

    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", flush);
      window.clearInterval(heartbeat);
      if (visibleSince) accumulated += Date.now() - visibleSince;
      visibleSince = null;
      flush();
    };
  }, [token, page, meetingId]);

  return null;
}
