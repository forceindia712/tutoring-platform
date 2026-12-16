import { NextRequest, NextResponse } from "next/server";
import {
  findStudentByToken,
  getMaterialById,
  getMeetingForStudent,
  getStudentInfoForStudent,
} from "@/lib/data/student";
import {
  ID_RE,
  TOKEN_RE,
  recordEvent,
  resolveDeviceId,
  setDeviceCookie,
} from "@/lib/server/analytics";
import type { MaterialType, StudentEventType } from "@/lib/types";

export const dynamic = "force-dynamic";

function safeUrl(value: string | null | undefined): URL | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url : null;
  } catch {
    return null;
  }
}

// Przekierowanie na zewnętrzny link (spotkanie, materiał, praca domowa) z
// zapisaniem kliknięcia. Uczeń/rodzic dostaje zwykły redirect 302.
export async function GET(
  request: NextRequest,
  ctx: { params: Promise<{ token: string; kind: string; id: string }> },
) {
  const { token, kind, id } = await ctx.params;
  const back = (path: string) =>
    NextResponse.redirect(new URL(path, request.url), 302);

  if (!TOKEN_RE.test(token) || !ID_RE.test(id)) return back("/");

  let student;
  try {
    student = await findStudentByToken(token);
  } catch {
    return back("/");
  }
  if (!student) return back("/");

  let target: URL | null = null;
  let type: StudentEventType = "material_open";
  let meetingId: string | null = null;
  let materialId: string | null = null;
  let materialType: MaterialType | null = null;
  let title: string | null = null;

  try {
    if (kind === "meeting") {
      const meeting = await getMeetingForStudent(student.id, id);
      target = safeUrl(meeting?.meeting_url);
      type = "meeting_link_click";
      meetingId = meeting?.id ?? null;
      title = meeting ? `Spotkanie #${meeting.meeting_number}` : null;
    } else if (kind === "material") {
      const material = await getMaterialById(id);
      const meeting = material
        ? await getMeetingForStudent(student.id, material.meeting_id)
        : null;
      if (material && meeting) {
        target = safeUrl(material.url);
        type = material.type === "homework" ? "homework_open" : "material_open";
        meetingId = meeting.id;
        materialId = material.id;
        materialType = material.type;
        title = material.title;
      }
    } else if (kind === "info") {
      const info = await getStudentInfoForStudent(student.id, id);
      target = safeUrl(info?.url);
      type = "info_link_click";
      title = info?.title ?? null;
    }
  } catch (error) {
    console.error("go: lookup failed", error);
  }

  if (!target) return back(`/s/${token}`);

  const deviceId = resolveDeviceId(request);
  try {
    await recordEvent({
      request,
      deviceId,
      studentId: student.id,
      role: student.role,
      type,
      meetingId,
      materialId,
      materialType,
      title,
    });
  } catch (error) {
    console.error("go: record failed", error);
  }

  return setDeviceCookie(NextResponse.redirect(target, 302), deviceId);
}
