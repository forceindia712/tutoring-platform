"use client";

import { useEffect, useState } from "react";
import { Button, ErrorNote, Input } from "@/components/ui";
import { ensureParentToken } from "@/lib/firebase/clientDb";
import type { Student } from "@/lib/types";

function LinkRow({
  title,
  hint,
  url,
  ready,
  buttonLabel,
}: {
  title: string;
  hint: string;
  url: string;
  ready: boolean;
  buttonLabel: string;
}) {
  const [copied, setCopied] = useState(false);

  async function copyLink() {
    if (!ready) return;
    await navigator.clipboard.writeText(url);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  return (
    <div>
      <p className="text-xs font-medium uppercase tracking-wider text-zinc-500">
        {title}
      </p>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <Input
          readOnly
          value={ready ? url : "…"}
          aria-label={title}
          className="bg-white font-mono text-xs"
        />
        <Button
          type="button"
          variant="secondary"
          size="md"
          onClick={copyLink}
          disabled={!ready}
          className="shrink-0"
        >
          {copied ? "Skopiowano ✓" : buttonLabel}
        </Button>
      </div>
      <p className="mt-2 text-xs leading-5 text-zinc-500">{hint}</p>
    </div>
  );
}

export function StudentLink({ student }: { student: Student }) {
  const [origin, setOrigin] = useState("");
  const [parentToken, setParentToken] = useState(
    student.parent_access_token ?? null,
  );
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      if (active) setOrigin(window.location.origin);
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, []);

  async function createParentLink() {
    setCreating(true);
    setError(null);
    try {
      setParentToken(await ensureParentToken(student.id));
    } catch {
      setError("Nie udało się utworzyć linku rodzica.");
    } finally {
      setCreating(false);
    }
  }

  return (
    <div className="space-y-5 rounded-xl border border-zinc-200 bg-zinc-50 p-4">
      <LinkRow
        title="Indywidualny link ucznia"
        hint="Wyślij ten link uczniowi — od razu zobaczy swoje spotkania."
        url={`${origin}/s/${student.student_access_token}`}
        ready={Boolean(origin)}
        buttonLabel="Kopiuj link ucznia"
      />

      <div className="border-t border-zinc-200 pt-5">
        {parentToken ? (
          <LinkRow
            title="Indywidualny link rodzica"
            hint="Osobny link tylko dla rodzica — dzięki temu widzisz w aktywności, kto otworzył panel. Powiadomienia do rodzica używają go automatycznie."
            url={`${origin}/s/${parentToken}`}
            ready={Boolean(origin)}
            buttonLabel="Kopiuj link rodzica"
          />
        ) : (
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-zinc-500">
              Indywidualny link rodzica
            </p>
            <p className="mt-2 text-xs leading-5 text-zinc-500">
              Ten uczeń nie ma jeszcze osobnego linku dla rodzica.
            </p>
            <Button
              type="button"
              variant="secondary"
              size="md"
              className="mt-3"
              onClick={() => void createParentLink()}
              disabled={creating}
            >
              {creating ? "Tworzenie…" : "Utwórz link rodzica"}
            </Button>
            {error ? (
              <div className="mt-3">
                <ErrorNote>{error}</ErrorNote>
              </div>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}
