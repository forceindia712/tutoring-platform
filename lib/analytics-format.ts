import type {
  AccessRole,
  DeviceOwner,
  StudentDevice,
  StudentEvent,
} from "@/lib/types";

export const ROLE_LABELS: Record<AccessRole, string> = {
  student: "Link ucznia",
  parent: "Link rodzica",
};

export const OWNER_LABELS: Record<DeviceOwner, string> = {
  unknown: "Nieoznaczone",
  student: "Uczeń",
  parent: "Rodzic",
  teacher: "Nauczyciel (test)",
  other: "Inne",
};

const WARSAW = "Europe/Warsaw";

export function formatTimestamp(iso: string | null | undefined): string {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("pl-PL", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: WARSAW,
  }).format(date);
}

export function formatDuration(seconds: number | null | undefined): string {
  const total = Math.round(seconds ?? 0);
  if (total <= 0) return "";
  if (total < 60) return `${total} s`;
  const minutes = Math.floor(total / 60);
  const rest = total % 60;
  return rest ? `${minutes} min ${rest} s` : `${minutes} min`;
}

export function deviceName(device: StudentDevice | undefined | null): string {
  if (!device) return "Nieznane urządzenie";
  const kind =
    device.model ??
    (device.device_type === "desktop" ? "Komputer" : device.device_type) ??
    "Urządzenie";
  const base = `${kind} · ${device.os ?? "?"} · ${device.browser ?? "?"}`;
  return device.label ? `${device.label} (${base})` : base;
}

export function describeEvent(
  event: StudentEvent,
  meetingLabel: (meetingId: string | null | undefined) => string,
): string {
  const meeting = meetingLabel(event.meeting_id);
  const title = event.title ? `„${event.title}”` : "";
  switch (event.type) {
    case "page_view":
      return event.page === "meeting"
        ? `Otwarto stronę spotkania${meeting ? ` ${meeting}` : ""}`
        : "Wejście na listę spotkań";
    case "lookup_login":
      return "Logowanie przez wpisanie imienia i nazwiska";
    case "meeting_link_click":
      return `Kliknięto „Dołącz do spotkania”${meeting ? ` (${meeting})` : ""}`;
    case "homework_open":
      return `Otwarto pracę domową ${title}${meeting ? ` (${meeting})` : ""}`.trim();
    case "material_open":
      return `Otwarto materiał ${title}${meeting ? ` (${meeting})` : ""}`.trim();
    case "info_link_click":
      return `Kliknięto link informacyjny ${title}`.trim();
    default:
      return event.type;
  }
}
