import {
  addDoc,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  query,
  limit,
  serverTimestamp,
  Timestamp,
  updateDoc,
  where,
} from "firebase/firestore";
import type { DocumentData, QueryDocumentSnapshot } from "firebase/firestore";
import { getFirestoreClient } from "@/lib/firebase/client";
import { hydrateFromFirestore } from "@/lib/firebase/convert";
import { normalizedFullName } from "@/lib/names";
import { generateAccessToken } from "@/lib/token";
import type {
  Material,
  Meeting,
  NotificationAttempt,
  NotificationState,
  Student,
  StudentDevice,
  StudentEvent,
  StudentInfo,
} from "@/lib/types";

function db() {
  return getFirestoreClient();
}

function hydrate<T>(snapshot: QueryDocumentSnapshot<DocumentData>): T {
  return hydrateFromFirestore<T>(snapshot);
}

export type StudentInput = {
  first_name: string;
  last_name: string;
  email: string | null;
  phone: string | null;
  parent_name: string | null;
  parent_email: string | null;
  parent_phone: string | null;
  notes: string | null;
};

export async function listStudents(): Promise<Student[]> {
  const snapshot = await getDocs(collection(db(), "students"));
  return snapshot.docs.map((item) => hydrate<Student>(item));
}

export async function getStudent(studentId: string): Promise<Student | null> {
  const snapshot = await getDoc(doc(db(), "students", studentId));
  return snapshot.exists() ? hydrate<Student>(snapshot) : null;
}

export async function createStudent(input: StudentInput): Promise<Student> {
  const accessToken = generateAccessToken();
  const parentToken = generateAccessToken();
  const createdRef = await addDoc(collection(db(), "students"), {
    first_name: input.first_name,
    last_name: input.last_name,
    email: input.email,
    phone: input.phone,
    parent_name: input.parent_name,
    parent_email: input.parent_email,
    parent_phone: input.parent_phone,
    notes: input.notes,
    student_access_token: accessToken,
    parent_access_token: parentToken,
    search_name: normalizedFullName(input.first_name, input.last_name),
    created_at: serverTimestamp(),
  });
  return {
    id: createdRef.id,
    ...input,
    student_access_token: accessToken,
    parent_access_token: parentToken,
    created_at: new Date().toISOString(),
  };
}

export async function updateStudent(
  studentId: string,
  input: StudentInput,
): Promise<void> {
  await updateDoc(doc(db(), "students", studentId), {
    first_name: input.first_name,
    last_name: input.last_name,
    email: input.email,
    phone: input.phone,
    parent_name: input.parent_name,
    parent_email: input.parent_email,
    parent_phone: input.parent_phone,
    notes: input.notes,
    search_name: normalizedFullName(input.first_name, input.last_name),
  });
}

export async function deleteStudent(studentId: string): Promise<void> {
  const meetingsSnapshot = await getDocs(
    query(
      collection(db(), "meetings"),
      where("student_id", "==", studentId),
    ),
  );

  for (const meetingSnapshot of meetingsSnapshot.docs) {
    const materialsSnapshot = await getDocs(
      query(
        collection(db(), "materials"),
        where("meeting_id", "==", meetingSnapshot.id),
      ),
    );
    for (const materialSnapshot of materialsSnapshot.docs) {
      await deleteDoc(doc(db(), "materials", materialSnapshot.id));
    }
    for (const name of [
      "notification_states",
      "notification_attempts",
      "student_events",
    ]) {
      const logs = await getDocs(
        query(
          collection(db(), name),
          where("meeting_id", "==", meetingSnapshot.id),
        ),
      );
      for (const log of logs.docs) {
        await deleteDoc(doc(db(), name, log.id));
      }
    }
    await deleteDoc(doc(db(), "meetings", meetingSnapshot.id));
  }

  const infosSnapshot = await getDocs(
    query(
      collection(db(), "student_infos"),
      where("student_id", "==", studentId),
    ),
  );
  for (const infoSnapshot of infosSnapshot.docs) {
    await deleteDoc(doc(db(), "student_infos", infoSnapshot.id));
  }

  for (const name of ["student_events", "student_devices"]) {
    const logs = await getDocs(
      query(collection(db(), name), where("student_id", "==", studentId)),
    );
    for (const log of logs.docs) {
      await deleteDoc(doc(db(), name, log.id));
    }
  }

  await deleteDoc(doc(db(), "students", studentId));
}

// Uczniowie sprzed wprowadzenia linku rodzica nie mają parent_access_token.
export async function ensureParentToken(studentId: string): Promise<string> {
  const token = generateAccessToken();
  await updateDoc(doc(db(), "students", studentId), {
    parent_access_token: token,
  });
  return token;
}

// ----- Analityka (tylko odczyt przez nauczyciela) -----

// Zastępuje TTL Firestore: usuwa logi po terminie `expire_at` (120 dni).
// Wywoływane przy otwarciu zakładki „Aktywność”; błędy są ignorowane.
export async function purgeExpiredAnalytics(): Promise<void> {
  const now = Timestamp.now();
  for (const name of ["student_events", "student_devices"]) {
    const expired = await getDocs(
      query(
        collection(db(), name),
        where("expire_at", "<", now),
        limit(200),
      ),
    );
    for (const item of expired.docs) {
      await deleteDoc(doc(db(), name, item.id));
    }
  }
}

export async function listStudentEvents(
  studentId: string,
): Promise<StudentEvent[]> {
  const snapshot = await getDocs(
    query(
      collection(db(), "student_events"),
      where("student_id", "==", studentId),
    ),
  );
  return snapshot.docs
    .map((item) => hydrate<StudentEvent>(item))
    .sort((a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? ""));
}

export async function listMeetingEvents(
  meetingId: string,
): Promise<StudentEvent[]> {
  const snapshot = await getDocs(
    query(
      collection(db(), "student_events"),
      where("meeting_id", "==", meetingId),
    ),
  );
  return snapshot.docs
    .map((item) => hydrate<StudentEvent>(item))
    .sort((a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? ""));
}

export async function listStudentDevices(
  studentId: string,
): Promise<StudentDevice[]> {
  const snapshot = await getDocs(
    query(
      collection(db(), "student_devices"),
      where("student_id", "==", studentId),
    ),
  );
  return snapshot.docs
    .map((item) => hydrate<StudentDevice>(item))
    .sort((a, b) => (a.first_seen ?? "").localeCompare(b.first_seen ?? ""));
}

export async function updateStudentDevice(
  deviceDocId: string,
  input: Pick<StudentDevice, "owner" | "label">,
): Promise<void> {
  await updateDoc(doc(db(), "student_devices", deviceDocId), input);
}

export async function listStudentSummaries(): Promise<
  Array<Pick<Student, "id" | "first_name" | "last_name">>
> {
  const students = await listStudents();
  return students.map(({ id, first_name, last_name }) => ({
    id,
    first_name,
    last_name,
  }));
}

export type MeetingInput = {
  student_id: string;
  meeting_number: number;
  meeting_date: string;
  meeting_time: string;
  meeting_url: string | null;
  meeting_location: string | null;
  instructions: string | null;
  notes: string | null;
};

async function meetingsOfStudent(studentId: string): Promise<Meeting[]> {
  const snapshot = await getDocs(
    query(collection(db(), "meetings"), where("student_id", "==", studentId)),
  );
  return snapshot.docs.map((item) => hydrate<Meeting>(item));
}

export async function meetingNumberExists(
  studentId: string,
  number: number,
  excludeMeetingId?: string,
): Promise<boolean> {
  const meetings = await meetingsOfStudent(studentId);
  return meetings.some(
    (meeting) =>
      meeting.meeting_number === number && meeting.id !== excludeMeetingId,
  );
}

export async function createMeeting(input: MeetingInput): Promise<string> {
  if (await meetingNumberExists(input.student_id, input.meeting_number)) {
    throw new Error("Ten numer spotkania jest już zajęty dla tego ucznia.");
  }
  const createdRef = await addDoc(collection(db(), "meetings"), {
    ...input,
    created_at: serverTimestamp(),
  });
  return createdRef.id;
}

export async function updateMeeting(
  meetingId: string,
  input: MeetingInput,
): Promise<void> {
  if (
    await meetingNumberExists(
      input.student_id,
      input.meeting_number,
      meetingId,
    )
  ) {
    throw new Error("Ten numer spotkania jest już zajęty dla tego ucznia.");
  }
  await updateDoc(doc(db(), "meetings", meetingId), {
    ...input,
    updated_at: serverTimestamp(),
  });
}

export async function getMeeting(meetingId: string): Promise<Meeting | null> {
  const snapshot = await getDoc(doc(db(), "meetings", meetingId));
  return snapshot.exists() ? hydrate<Meeting>(snapshot) : null;
}

export async function listMeetingsForStudent(
  studentId: string,
): Promise<Meeting[]> {
  const meetings = await meetingsOfStudent(studentId);
  return meetings.sort((a, b) =>
    `${b.meeting_date}T${b.meeting_time}`.localeCompare(
      `${a.meeting_date}T${a.meeting_time}`,
    ),
  );
}

export async function listAllMeetings(): Promise<Meeting[]> {
  const snapshot = await getDocs(collection(db(), "meetings"));
  return snapshot.docs.map((item) => hydrate<Meeting>(item));
}

export async function listMaterialsForMeeting(
  meetingId: string,
): Promise<Material[]> {
  const snapshot = await getDocs(
    query(collection(db(), "materials"), where("meeting_id", "==", meetingId)),
  );
  return snapshot.docs
    .map((item) => hydrate<Material>(item))
    .sort((a, b) => a.sort_order - b.sort_order);
}

export async function listAllMaterials(): Promise<Material[]> {
  const snapshot = await getDocs(collection(db(), "materials"));
  return snapshot.docs.map((item) => hydrate<Material>(item));
}

export type MaterialInput = {
  type: Material["type"];
  title: string;
  description: string | null;
  url: string | null;
  due_date: string | null;
  due_time: string | null;
  sort_order: number;
};

export async function createMaterial(
  meetingId: string,
  input: MaterialInput,
): Promise<void> {
  await addDoc(collection(db(), "materials"), {
    meeting_id: meetingId,
    ...input,
    created_at: serverTimestamp(),
  });
}

export async function updateMaterial(
  materialId: string,
  input: MaterialInput,
): Promise<void> {
  await updateDoc(doc(db(), "materials", materialId), {
    ...input,
    // Czyszczenie legacy pól z Firebase Storage (file_url/file_path).
    file_url: deleteField(),
    file_path: deleteField(),
  });
}

export async function deleteMaterial(materialId: string): Promise<void> {
  await deleteDoc(doc(db(), "materials", materialId));
}

export async function moveMaterial(
  materialId: string,
  nextSortOrder: number,
): Promise<void> {
  await updateDoc(doc(db(), "materials", materialId), {
    sort_order: nextSortOrder,
  });
}

export type StudentInfoInput = {
  title: string;
  content: string | null;
  url: string | null;
  url_label: string | null;
  sort_order: number;
};

export async function listStudentInfos(
  studentId: string,
): Promise<StudentInfo[]> {
  const snapshot = await getDocs(
    query(
      collection(db(), "student_infos"),
      where("student_id", "==", studentId),
    ),
  );
  return snapshot.docs
    .map((item) => hydrate<StudentInfo>(item))
    .sort((a, b) => a.sort_order - b.sort_order);
}

export async function createStudentInfo(
  studentId: string,
  input: StudentInfoInput,
): Promise<void> {
  await addDoc(collection(db(), "student_infos"), {
    student_id: studentId,
    ...input,
    created_at: serverTimestamp(),
  });
}

export async function updateStudentInfo(
  infoId: string,
  input: StudentInfoInput,
): Promise<void> {
  await updateDoc(doc(db(), "student_infos", infoId), input);
}

export async function deleteStudentInfo(infoId: string): Promise<void> {
  await deleteDoc(doc(db(), "student_infos", infoId));
}

export async function moveStudentInfo(
  infoId: string,
  nextSortOrder: number,
): Promise<void> {
  await updateDoc(doc(db(), "student_infos", infoId), {
    sort_order: nextSortOrder,
  });
}

export async function listNotificationStates(
  meetingId: string,
): Promise<NotificationState[]> {
  const snapshot = await getDocs(
    query(
      collection(db(), "notification_states"),
      where("meeting_id", "==", meetingId),
    ),
  );
  return snapshot.docs.map((item) => hydrate<NotificationState>(item));
}

export async function listNotificationAttempts(
  meetingId: string,
): Promise<NotificationAttempt[]> {
  const snapshot = await getDocs(
    query(
      collection(db(), "notification_attempts"),
      where("meeting_id", "==", meetingId),
    ),
  );
  return snapshot.docs
    .map((item) => hydrate<NotificationAttempt>(item))
    .sort((a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? ""));
}
