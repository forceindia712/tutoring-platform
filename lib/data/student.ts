import "server-only";

import { getAdminFirestore } from "@/lib/firebase/admin";
import { hydrateFromFirestore } from "@/lib/firebase/convert";
import type {
  AccessRole,
  Material,
  Meeting,
  StudentInfo,
  StudentSummary,
} from "@/lib/types";

export type StudentAccess = StudentSummary & { role: AccessRole };

// Token może być linkiem ucznia albo osobnym linkiem rodzica.
export async function findStudentByToken(
  token: string,
): Promise<StudentAccess | null> {
  const db = getAdminFirestore();
  const fields: Array<[string, AccessRole]> = [
    ["student_access_token", "student"],
    ["parent_access_token", "parent"],
  ];
  for (const [field, role] of fields) {
    const snapshot = await db
      .collection("students")
      .where(field, "==", token)
      .limit(1)
      .get();
    if (snapshot.empty) continue;
    const data = snapshot.docs[0].data();
    return {
      id: snapshot.docs[0].id,
      first_name: String(data.first_name ?? ""),
      last_name: String(data.last_name ?? ""),
      role,
    };
  }
  return null;
}

export async function getMaterialById(
  materialId: string,
): Promise<Material | null> {
  const snapshot = await getAdminFirestore()
    .collection("materials")
    .doc(materialId)
    .get();
  return snapshot.exists ? hydrateFromFirestore<Material>(snapshot) : null;
}

export async function getStudentInfoForStudent(
  studentId: string,
  infoId: string,
): Promise<StudentInfo | null> {
  const snapshot = await getAdminFirestore()
    .collection("student_infos")
    .doc(infoId)
    .get();
  if (!snapshot.exists) return null;
  const info = hydrateFromFirestore<StudentInfo>(snapshot);
  return info.student_id === studentId ? info : null;
}

export async function getStudentMeetings(
  studentId: string,
): Promise<Meeting[]> {
  const snapshot = await getAdminFirestore()
    .collection("meetings")
    .where("student_id", "==", studentId)
    .get();

  return snapshot.docs
    .map((meetingSnapshot) =>
      hydrateFromFirestore<Meeting>(meetingSnapshot),
    )
    .sort((a, b) =>
      `${b.meeting_date}T${b.meeting_time}`.localeCompare(
        `${a.meeting_date}T${a.meeting_time}`,
      ),
    );
}

export async function getMeetingForStudent(
  studentId: string,
  meetingId: string,
): Promise<Meeting | null> {
  const snapshot = await getAdminFirestore()
    .collection("meetings")
    .doc(meetingId)
    .get();

  if (!snapshot.exists) return null;
  const meeting = hydrateFromFirestore<Meeting>(snapshot);
  return meeting.student_id === studentId ? meeting : null;
}

export async function getMaterialsForMeeting(
  meetingId: string,
): Promise<Material[]> {
  const snapshot = await getAdminFirestore()
    .collection("materials")
    .where("meeting_id", "==", meetingId)
    .get();

  return snapshot.docs
    .map((materialSnapshot) =>
      hydrateFromFirestore<Material>(materialSnapshot),
    )
    .sort((a, b) => a.sort_order - b.sort_order);
}

export async function getStudentInfos(
  studentId: string,
): Promise<StudentInfo[]> {
  const snapshot = await getAdminFirestore()
    .collection("student_infos")
    .where("student_id", "==", studentId)
    .get();

  return snapshot.docs
    .map((infoSnapshot) => hydrateFromFirestore<StudentInfo>(infoSnapshot))
    .sort((a, b) => a.sort_order - b.sort_order);
}

export { normalizeName, normalizedFullName } from "@/lib/names";
