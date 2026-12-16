"use client";

import { useEffect, useState } from "react";
import { Card } from "@/components/ui";
import {
  ROLE_LABELS,
  describeEvent,
  formatDuration,
  formatTimestamp,
} from "@/lib/analytics-format";
import { listMeetingEvents } from "@/lib/firebase/clientDb";
import type { StudentEvent } from "@/lib/types";

function Status({
  label,
  events,
}: {
  label: string;
  events: StudentEvent[];
}) {
  const last = events[0];
  return (
    <p className="text-sm text-zinc-700">
      <span className={last ? "text-green-700" : "text-zinc-400"}>
        {last ? "●" : "○"}
      </span>{" "}
      {label}
      {last
        ? `: ${events.length}× (ostatnio ${formatTimestamp(last.created_at)}, ${ROLE_LABELS[last.role].toLowerCase()})`
        : ": nie"}
    </p>
  );
}

// Podsumowanie, co uczeń/rodzic zrobił przy konkretnym spotkaniu.
export function MeetingActivity({ meetingId }: { meetingId: string }) {
  const [events, setEvents] = useState<StudentEvent[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    listMeetingEvents(meetingId)
      .then((result) => {
        if (active) setEvents(result);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [meetingId]);

  const pageViews = (events ?? []).filter((e) => e.type === "page_view");
  const joins = (events ?? []).filter((e) => e.type === "meeting_link_click");
  const homework = (events ?? []).filter((e) => e.type === "homework_open");
  const materials = (events ?? []).filter((e) => e.type === "material_open");
  const readSeconds = pageViews.reduce((sum, e) => sum + (e.duration_s ?? 0), 0);

  return (
    <Card className="p-5">
      <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
        Aktywność
      </p>
      {failed ? (
        <p className="mt-2 text-sm text-red-600">Nie udało się pobrać danych.</p>
      ) : events === null ? (
        <p className="mt-2 text-sm text-zinc-500">Wczytywanie…</p>
      ) : (
        <div className="mt-3 space-y-1.5">
          <Status label="Strona spotkania otwarta" events={pageViews} />
          <Status label="Kliknięto „Dołącz do spotkania”" events={joins} />
          <Status label="Praca domowa otwarta" events={homework} />
          <Status label="Materiały otwarte" events={materials} />
          {readSeconds > 0 ? (
            <p className="text-xs text-zinc-500">
              Łączny czas na stronie: {formatDuration(readSeconds)}
            </p>
          ) : null}
          {events.length > 0 ? (
            <ul className="mt-3 space-y-1.5 border-t border-zinc-100 pt-3">
              {events.slice(0, 8).map((event) => (
                <li key={event.id} className="text-xs leading-5 text-zinc-600">
                  <span className="text-zinc-400">
                    {formatTimestamp(event.created_at)}
                  </span>{" "}
                  {ROLE_LABELS[event.role]} —{" "}
                  {describeEvent(event, () => "")}
                  {event.duration_s ? ` · ${formatDuration(event.duration_s)}` : ""}
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      )}
    </Card>
  );
}
