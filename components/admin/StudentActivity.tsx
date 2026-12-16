"use client";

import { useEffect, useState } from "react";
import { Button, Card, EmptyState, ErrorNote, Input, Select } from "@/components/ui";
import {
  OWNER_LABELS,
  ROLE_LABELS,
  describeEvent,
  deviceName,
  formatDuration,
  formatTimestamp,
} from "@/lib/analytics-format";
import {
  listStudentDevices,
  listStudentEvents,
  purgeExpiredAnalytics,
  updateStudentDevice,
} from "@/lib/firebase/clientDb";
import type {
  DeviceOwner,
  Meeting,
  StudentDevice,
  StudentEvent,
} from "@/lib/types";

const EVENT_LIMIT = 80;

type TypeFilter = "all" | "homework" | "meeting" | "views";

function DeviceRow({
  device,
  lookalike,
  onSaved,
}: {
  device: StudentDevice;
  lookalike: StudentDevice | null;
  onSaved: () => void;
}) {
  const [owner, setOwner] = useState<DeviceOwner>(device.owner ?? "unknown");
  const [label, setLabel] = useState(device.label ?? "");
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const dirty =
    owner !== (device.owner ?? "unknown") || label.trim() !== (device.label ?? "");

  async function save() {
    setSaving(true);
    setFailed(false);
    try {
      await updateStudentDevice(device.id, {
        owner,
        label: label.trim() || null,
      });
      onSaved();
    } catch {
      setFailed(true);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="rounded-lg border border-zinc-200 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="font-medium text-zinc-900">{deviceName({ ...device, label: null })}</p>
        <div className="flex flex-wrap gap-1.5">
          {device.owner === "unknown" ? (
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
              Do oznaczenia
            </span>
          ) : null}
          {(device.roles ?? []).map((role) => (
            <span
              key={role}
              className="rounded-full bg-zinc-100 px-2 py-0.5 text-xs text-zinc-600"
            >
              {ROLE_LABELS[role]}
            </span>
          ))}
        </div>
      </div>
      <p className="mt-1 text-xs leading-5 text-zinc-500">
        Pierwszy raz: {formatTimestamp(device.first_seen)} · Ostatnio:{" "}
        {formatTimestamp(device.last_seen)} · Zdarzeń: {device.event_count ?? 0}
        {device.screen ? ` · Ekran ${device.screen}` : ""}
        {device.cities?.length ? ` · ${device.cities.join(", ")}` : ""}
        {device.ip_hashes?.length
          ? ` · Sieci: ${device.ip_hashes.length}`
          : ""}
      </p>
      {lookalike ? (
        <p className="mt-1 text-xs text-amber-700">
          Wygląda jak „{deviceName(lookalike)}” — może to to samo urządzenie po
          wyczyszczeniu ciasteczek.
        </p>
      ) : null}
      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
        <Select
          value={owner}
          onChange={(event) => setOwner(event.target.value as DeviceOwner)}
          className="sm:w-48"
          aria-label="Czyje to urządzenie"
        >
          {(Object.keys(OWNER_LABELS) as DeviceOwner[]).map((key) => (
            <option key={key} value={key}>
              {OWNER_LABELS[key]}
            </option>
          ))}
        </Select>
        <Input
          value={label}
          onChange={(event) => setLabel(event.target.value)}
          placeholder="Nazwa, np. telefon Ani"
          maxLength={40}
          aria-label="Nazwa urządzenia"
        />
        <Button
          type="button"
          variant="secondary"
          size="md"
          onClick={() => void save()}
          disabled={!dirty || saving}
          className="shrink-0"
        >
          {saving ? "Zapisywanie…" : "Zapisz"}
        </Button>
      </div>
      {failed ? (
        <p className="mt-2 text-xs text-red-600">Nie udało się zapisać.</p>
      ) : null}
    </div>
  );
}

export function StudentActivity({
  studentId,
  meetings,
}: {
  studentId: string;
  meetings: Meeting[];
}) {
  const [events, setEvents] = useState<StudentEvent[]>([]);
  const [devices, setDevices] = useState<StudentDevice[]>([]);
  const [filter, setFilter] = useState<TypeFilter>("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let active = true;
    purgeExpiredAnalytics()
      .catch(() => {})
      .then(() =>
        Promise.all([
          listStudentEvents(studentId),
          listStudentDevices(studentId),
        ]),
      )
      .then(([eventsResult, devicesResult]) => {
        if (!active) return;
        setEvents(eventsResult);
        setDevices(devicesResult);
        setError(null);
        setLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setError("Nie udało się pobrać aktywności.");
        setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [studentId, reloadKey]);

  const reload = () => {
    setLoading(true);
    setReloadKey((key) => key + 1);
  };

  const deviceById = new Map(devices.map((device) => [device.device_id, device]));
  const meetingById = new Map(meetings.map((meeting) => [meeting.id, meeting]));
  const meetingLabel = (id: string | null | undefined) => {
    const meeting = id ? meetingById.get(id) : null;
    return meeting ? `#${meeting.meeting_number}` : "";
  };

  // Podejrzane: link ucznia z urządzenia rodzica i odwrotnie.
  const mismatches = events.filter((event) => {
    const owner = deviceById.get(event.device_id)?.owner;
    return (
      (event.role === "student" && owner === "parent") ||
      (event.role === "parent" && owner === "student")
    );
  });
  const unmarked = devices.filter((device) => device.owner === "unknown");

  const filtered = events.filter((event) => {
    if (filter === "all") return true;
    if (filter === "homework") return event.type === "homework_open";
    if (filter === "meeting")
      return event.type === "meeting_link_click" || event.type === "material_open";
    return event.type === "page_view" || event.type === "lookup_login";
  });

  function lookalikeOf(device: StudentDevice): StudentDevice | null {
    if (!device.soft_fp) return null;
    return (
      devices.find(
        (other) =>
          other.device_id !== device.device_id &&
          other.soft_fp === device.soft_fp &&
          (other.first_seen ?? "") < (device.first_seen ?? ""),
      ) ?? null
    );
  }

  return (
    <section>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-zinc-900">Aktywność</h2>
          <p className="mt-1 text-xs text-zinc-500">
            Widoczne tylko dla Ciebie. Dane są usuwane po 120 dniach.
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={reload}
        >
          Odśwież
        </Button>
      </div>

      {error ? (
        <div className="mt-3">
          <ErrorNote>{error}</ErrorNote>
        </div>
      ) : null}

      {loading ? (
        <p className="mt-4 text-sm text-zinc-500">Wczytywanie aktywności…</p>
      ) : events.length === 0 && devices.length === 0 ? (
        <div className="mt-4">
          <EmptyState>Brak zarejestrowanej aktywności.</EmptyState>
        </div>
      ) : (
        <div className="mt-4 space-y-6">
          {mismatches.length > 0 || unmarked.length > 0 ? (
            <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
              {mismatches.length > 0 ? (
                <p>
                  ⚠ {mismatches.length} wejść z urządzenia oznaczonego jako
                  należące do kogoś innego niż właściciel linku (ostatnie:{" "}
                  {formatTimestamp(mismatches[0].created_at)}).
                </p>
              ) : null}
              {unmarked.length > 0 ? (
                <p>
                  {unmarked.length} urządzeń czeka na oznaczenie — wskaż, czyje
                  to, żeby wykrywać wejścia osób trzecich.
                </p>
              ) : null}
            </div>
          ) : null}

          <div>
            <h3 className="text-sm font-semibold uppercase tracking-wider text-zinc-500">
              Urządzenia
            </h3>
            <div className="mt-3 space-y-3">
              {devices.length === 0 ? (
                <EmptyState>Brak urządzeń.</EmptyState>
              ) : (
                [...devices]
                  .sort((a, b) => (b.last_seen ?? "").localeCompare(a.last_seen ?? ""))
                  .map((device) => (
                    <DeviceRow
                      key={`${device.id}:${device.owner}:${device.label ?? ""}`}
                      device={device}
                      lookalike={lookalikeOf(device)}
                      onSaved={reload}
                    />
                  ))
              )}
            </div>
          </div>

          <div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-sm font-semibold uppercase tracking-wider text-zinc-500">
                Oś czasu
              </h3>
              <Select
                value={filter}
                onChange={(event) => setFilter(event.target.value as TypeFilter)}
                className="w-56"
                aria-label="Filtr zdarzeń"
              >
                <option value="all">Wszystkie zdarzenia</option>
                <option value="homework">Prace domowe</option>
                <option value="meeting">Spotkania i materiały</option>
                <option value="views">Wejścia na strony</option>
              </Select>
            </div>
            {filtered.length === 0 ? (
              <div className="mt-3">
                <EmptyState>Brak zdarzeń dla tego filtra.</EmptyState>
              </div>
            ) : (
              <Card className="mt-3 divide-y divide-zinc-100">
                {filtered.slice(0, EVENT_LIMIT).map((event) => {
                  const device = deviceById.get(event.device_id);
                  const suspicious =
                    (event.role === "student" && device?.owner === "parent") ||
                    (event.role === "parent" && device?.owner === "student");
                  return (
                    <div key={event.id} className="px-4 py-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-sm text-zinc-900">
                          {describeEvent(event, meetingLabel)}
                          {event.duration_s
                            ? ` · ${formatDuration(event.duration_s)}`
                            : ""}
                        </p>
                        <p className="text-xs text-zinc-500">
                          {formatTimestamp(event.created_at)}
                        </p>
                      </div>
                      <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-zinc-500">
                        <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-zinc-600">
                          {ROLE_LABELS[event.role]}
                        </span>
                        <span>
                          {deviceName(device)}
                          {device && device.owner !== "unknown"
                            ? ` · ${OWNER_LABELS[device.owner]}`
                            : ""}
                        </span>
                        {event.city ? <span>{event.city}</span> : null}
                        {event.src ? (
                          <span>z {event.src === "email" ? "e-maila" : "SMS-a"}</span>
                        ) : null}
                        {event.referrer ? <span>z {event.referrer}</span> : null}
                        {suspicious ? (
                          <span className="font-medium text-amber-700">
                            ⚠ inne urządzenie niż właściciel linku
                          </span>
                        ) : null}
                      </p>
                    </div>
                  );
                })}
              </Card>
            )}
            {filtered.length > EVENT_LIMIT ? (
              <p className="mt-2 text-xs text-zinc-500">
                Pokazano {EVENT_LIMIT} najnowszych z {filtered.length} zdarzeń.
              </p>
            ) : null}
          </div>
        </div>
      )}
    </section>
  );
}
