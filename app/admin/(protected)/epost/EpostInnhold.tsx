"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { byggEpostDokument, harEksterneBilder } from "@/lib/innboks/visning";

interface EpostInnholdProps {
  html: string | null;
  tekst: string | null;
  vedleggAdresse: string;
  innebygde: { id: number; contentId: string | null }[];
}

export default function EpostInnhold({ html, tekst, vedleggAdresse, innebygde }: EpostInnholdProps) {
  const ramme = useRef<HTMLIFrameElement>(null);
  const [visBilder, setVisBilder] = useState(false);
  const [hoyde, setHoyde] = useState(120);

  const dokument = useMemo(
    () => (html ? byggEpostDokument({ html, visBilder, vedleggAdresse, innebygde }) : null),
    [html, visBilder, vedleggAdresse, innebygde]
  );

  const observator = useRef<ResizeObserver | null>(null);

  // Rammen får høyden til innholdet, så e-posten ruller sammen med siden. Høyden
  // måles på nytt når innholdet endrer størrelse, for eksempel når bilder lastes.
  const vedLasting = useCallback(() => {
    const dok = ramme.current?.contentDocument;
    if (!dok?.documentElement) return;
    const maal = () => setHoyde(Math.max(60, dok.documentElement.scrollHeight));
    maal();

    observator.current?.disconnect();
    if (dok.body && typeof ResizeObserver !== "undefined") {
      observator.current = new ResizeObserver(maal);
      observator.current.observe(dok.body);
    }
  }, []);

  useEffect(() => () => observator.current?.disconnect(), []);

  if (!dokument) {
    return (
      <pre className="whitespace-pre-wrap break-words font-sans text-sm text-[var(--foreground)] leading-relaxed">
        {tekst?.trim() ? tekst : "(tom e-post)"}
      </pre>
    );
  }

  return (
    <div>
      {!visBilder && html && harEksterneBilder(html) && (
        <div className="flex flex-wrap items-center gap-3 mb-3 px-3 py-2 rounded-md bg-[var(--surface)] border border-[var(--border)] text-xs text-[var(--muted)]">
          <span>Bilder fra nettet er skjult, så avsenderen ikke ser at du har åpnet e-posten.</span>
          <button type="button" onClick={() => setVisBilder(true)} className="font-semibold text-[var(--primary-text)] hover:underline">
            Vis bilder
          </button>
        </div>
      )}
      <iframe
        ref={ramme}
        title="Innholdet i e-posten"
        // Ingen skript og ingen skjemaer. Lenker åpnes i ny fane.
        sandbox="allow-same-origin allow-popups allow-popups-to-escape-sandbox"
        srcDoc={dokument}
        onLoad={vedLasting}
        style={{ height: hoyde }}
        className="w-full rounded-md border border-[var(--border)] bg-white"
      />
    </div>
  );
}
