import { NextRequest, NextResponse } from "next/server";
import { findStudentByToken, getMeetingForStudent } from "@/lib/data/student";
import {
  ID_RE,
  TOKEN_RE,
  VISIT_ID_RE,
  recordDuration,
  recordEvent,
  resolveDeviceId,
  setDeviceCookie,
  type ClientHints,
} from "@/lib/server/analytics";

type Body = {
  token?: unknown;
  kind?: unknown;
  visitId?: unknown;
  page?: unknown;
  meetingId?: unknown;
  src?: unknown;
  referrer?: unknown;
  duration?: unknown;
  hints?: ClientHints;
};

// Zapis wizyty na stronie ucznia/rodzica. Zawsze odpowiada 204 – analityka
// nie może wpływać na działanie strony.
export async function POST(request: NextRequest) {
  const done = () => new NextResponse(null, { status: 204 });

  let body: Body;
  try {
    body = (await request.json()) as Body;
  } catch {
    return done();
  }

  const token = typeof body.token === "string" ? body.token : "";
  const visitId = typeof body.visitId === "string" ? body.visitId : "";
  if (!TOKEN_RE.test(token) || !VISIT_ID_RE.test(visitId)) return done();

  try {
    const student = await findStudentByToken(token);
    if (!student) return done();
    const docId = `v_${visitId}`;

    if (body.kind === "ping") {
      const seconds = Number(body.duration);
      if (Number.isFinite(seconds)) {
        await recordDuration(docId, student.id, seconds);
      }
      return done();
    }

    if (body.kind !== "view") return done();
    const page = body.page === "meeting" ? "meeting" : "dashboard";
    let meetingId: string | null = null;
    if (page === "meeting") {
      const raw = typeof body.meetingId === "string" ? body.meetingId : "";
      if (!ID_RE.test(raw)) return done();
      // Zapisujemy tylko spotkania faktycznie należące do tego ucznia.
      const meeting = await getMeetingForStudent(student.id, raw);
      meetingId = meeting ? meeting.id : null;
    }

    const src =
      body.src === "email" || body.src === "sms" ? (body.src as string) : null;
    const deviceId = resolveDeviceId(request);
    await recordEvent({
      request,
      deviceId,
      studentId: student.id,
      role: student.role,
      type: "page_view",
      docId,
      page,
      meetingId,
      src,
      referrer: typeof body.referrer === "string" ? body.referrer : null,
      client: body.hints ?? {},
    });
    return setDeviceCookie(done(), deviceId);
  } catch (error) {
    console.error("track error:", error);
    return done();
  }
}
