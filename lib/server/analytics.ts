import "server-only";

import { createHash, createHmac } from "node:crypto";
import { FieldValue, Timestamp } from "firebase-admin/firestore";
import type { NextRequest, NextResponse } from "next/server";
import { getAdminFirestore } from "@/lib/firebase/admin";
import type { AccessRole, MaterialType, StudentEventType } from "@/lib/types";

// Dane analityczne widzi wyłącznie nauczyciel (reguły Firestore + panel /admin).
// Dokumenty wygasają po 120 dniach – wymaga polityki TTL na polu `expire_at`
// w kolekcjach student_events i student_devices (Firestore → TTL).
export const RETENTION_DAYS = 120;
export const DEVICE_COOKIE = "zl_did";

const DEVICE_ID_RE = /^[0-9a-f]{32}$/;

function expireAt(): Timestamp {
  return Timestamp.fromMillis(Date.now() + RETENTION_DAYS * 86_400_000);
}

function randomDeviceId(): string {
  return globalThis.crypto.randomUUID().replace(/-/g, "");
}

export function resolveDeviceId(request: NextRequest): string {
  const existing = request.cookies.get(DEVICE_COOKIE)?.value ?? "";
  return DEVICE_ID_RE.test(existing) ? existing : randomDeviceId();
}

export function setDeviceCookie<T extends NextResponse>(
  response: T,
  deviceId: string,
): T {
  response.cookies.set(DEVICE_COOKIE, deviceId, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 365,
    path: "/",
  });
  return response;
}

// ----- User-Agent -----

export type ParsedUa = {
  browser: string;
  os: string;
  deviceType: "mobile" | "tablet" | "desktop";
  model: string | null;
};

export function parseUserAgent(ua: string, touch = false): ParsedUa {
  let os = "Nieznany";
  let deviceType: ParsedUa["deviceType"] = "desktop";
  let model: string | null = null;

  if (/iPhone/.test(ua)) {
    os = "iOS";
    deviceType = "mobile";
    model = "iPhone";
  } else if (/iPad/.test(ua)) {
    os = "iPadOS";
    deviceType = "tablet";
    model = "iPad";
  } else if (/Android/.test(ua)) {
    os = "Android";
    deviceType = /Mobile/.test(ua) ? "mobile" : "tablet";
    const match = /Android[^;)]*;\s*([^;)]+?)(?:\sBuild|\)|;)/.exec(ua);
    const name = match?.[1]?.trim();
    model = name && name !== "K" ? name : null;
  } else if (/CrOS/.test(ua)) {
    os = "ChromeOS";
  } else if (/Windows/.test(ua)) {
    os = "Windows";
  } else if (/Macintosh|Mac OS X/.test(ua)) {
    // iPad w trybie „strona dla komputerów” podaje się jako Mac.
    if (touch) {
      os = "iPadOS";
      deviceType = "tablet";
      model = "iPad";
    } else {
      os = "macOS";
    }
  } else if (/Linux/.test(ua)) {
    os = "Linux";
  }

  let browser = "Inna przeglądarka";
  if (/Edg(e|A|iOS)?\//.test(ua)) browser = "Edge";
  else if (/OPR\/|Opera/.test(ua)) browser = "Opera";
  else if (/SamsungBrowser/.test(ua)) browser = "Samsung Internet";
  else if (/Firefox\/|FxiOS/.test(ua)) browser = "Firefox";
  else if (/CriOS|Chrome\//.test(ua)) browser = "Chrome";
  else if (/Safari\//.test(ua)) browser = "Safari";

  return { browser, os, deviceType, model };
}

// ----- Dane żądania -----

function ipHashSalt(): string {
  return (
    process.env.ANALYTICS_SALT ??
    process.env.FIREBASE_CLIENT_EMAIL ??
    "tutoring-platform"
  );
}

export function requestMeta(request: Request) {
  const forwarded = request.headers.get("x-forwarded-for") ?? "";
  const ip =
    forwarded.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip") ||
    "";
  const rawCity = request.headers.get("x-vercel-ip-city");
  let city: string | null = null;
  if (rawCity) {
    try {
      city = decodeURIComponent(rawCity).slice(0, 60);
    } catch {
      city = rawCity.slice(0, 60);
    }
  }
  return {
    ua: (request.headers.get("user-agent") ?? "").slice(0, 400),
    ipHash: ip
      ? createHmac("sha256", ipHashSalt()).update(ip).digest("hex").slice(0, 16)
      : null,
    city,
    country: request.headers.get("x-vercel-ip-country")?.slice(0, 2) ?? null,
  };
}

function clip(value: unknown, max: number): string | null {
  return typeof value === "string" && value.trim()
    ? value.trim().slice(0, max)
    : null;
}

export type ClientHints = {
  screen?: unknown;
  tz?: unknown;
  lang?: unknown;
  model?: unknown;
  touch?: unknown;
};

export type EventInput = {
  request: Request;
  deviceId: string;
  studentId: string;
  role: AccessRole;
  type: StudentEventType;
  // Stały identyfikator dokumentu (wizyta na stronie) – pozwala dopisać czas.
  docId?: string;
  page?: "dashboard" | "meeting";
  meetingId?: string | null;
  materialId?: string | null;
  materialType?: MaterialType | null;
  title?: string | null;
  src?: string | null;
  referrer?: string | null;
  client?: ClientHints;
};

// Zapisuje zdarzenie i aktualizuje profil urządzenia. Błędy analityki nigdy
// nie mogą psuć działania strony ucznia – wywołujący łapie wyjątki.
export async function recordEvent(input: EventInput): Promise<void> {
  const db = getAdminFirestore();
  const meta = requestMeta(input.request);
  const hints = input.client ?? {};
  const parsed = parseUserAgent(meta.ua, hints.touch === true);
  const model = clip(hints.model, 60) ?? parsed.model;
  const screen = clip(hints.screen, 20);
  const tz = clip(hints.tz, 60);
  const lang = clip(hints.lang, 20);
  const softFp = createHash("sha256")
    .update(
      [
        parsed.browser,
        parsed.os,
        parsed.deviceType,
        model,
        screen,
        tz,
        lang,
      ].join("|"),
    )
    .digest("hex")
    .slice(0, 16);

  const deviceRef = db
    .collection("student_devices")
    .doc(`${input.studentId}__${input.deviceId}`);
  const deviceSnap = await deviceRef.get();
  const deviceFields = {
    browser: parsed.browser,
    os: parsed.os,
    device_type: parsed.deviceType,
    model,
    screen,
    tz,
    lang,
    soft_fp: softFp,
    last_seen: FieldValue.serverTimestamp(),
    expire_at: expireAt(),
    event_count: FieldValue.increment(1),
    roles: FieldValue.arrayUnion(input.role),
    ...(meta.city ? { cities: FieldValue.arrayUnion(meta.city) } : {}),
    ...(meta.ipHash ? { ip_hashes: FieldValue.arrayUnion(meta.ipHash) } : {}),
  };
  if (deviceSnap.exists) {
    await deviceRef.update(deviceFields);
  } else {
    await deviceRef.set({
      student_id: input.studentId,
      device_id: input.deviceId,
      owner: "unknown",
      label: null,
      first_seen: FieldValue.serverTimestamp(),
      ...deviceFields,
      event_count: 1,
      roles: [input.role],
      cities: meta.city ? [meta.city] : [],
      ip_hashes: meta.ipHash ? [meta.ipHash] : [],
    });
  }

  const eventData = {
    student_id: input.studentId,
    role: input.role,
    type: input.type,
    device_id: input.deviceId,
    page: input.page ?? null,
    meeting_id: input.meetingId ?? null,
    material_id: input.materialId ?? null,
    material_type: input.materialType ?? null,
    title: clip(input.title, 120),
    src: clip(input.src, 20),
    referrer: clip(input.referrer, 100),
    ip_hash: meta.ipHash,
    city: meta.city,
    country: meta.country,
    duration_s: input.type === "page_view" ? 0 : null,
    created_at: FieldValue.serverTimestamp(),
    last_seen_at: FieldValue.serverTimestamp(),
    expire_at: expireAt(),
  };
  const events = db.collection("student_events");
  if (input.docId) {
    await events.doc(input.docId).set(eventData);
  } else {
    await events.add(eventData);
  }
}

// Dopisuje czas spędzony na stronie do istniejącej wizyty (tego samego ucznia).
export async function recordDuration(
  docId: string,
  studentId: string,
  seconds: number,
): Promise<void> {
  const ref = getAdminFirestore().collection("student_events").doc(docId);
  const snap = await ref.get();
  if (!snap.exists || snap.data()?.student_id !== studentId) return;
  const current = Number(snap.data()?.duration_s ?? 0);
  const next = Math.min(Math.max(Math.round(seconds), 0), 6 * 3600);
  if (next <= current) return;
  await ref.update({
    duration_s: next,
    last_seen_at: FieldValue.serverTimestamp(),
  });
}

export const VISIT_ID_RE = /^[a-z0-9]{16,32}$/;
export const TOKEN_RE = /^[a-zA-Z0-9]{6,40}$/;
export const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
