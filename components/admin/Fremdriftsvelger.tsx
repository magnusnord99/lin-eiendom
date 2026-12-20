"use client";

import { useRef, useState } from "react";
import { gjenstaendeTimer } from "@/lib/oppgave";

const timerFormat = new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 1 });

// Skyver for hvor mye av oppgaven som er gjort. Teksten følger skyveren mens den dras,
// og verdien lagres når den slippes. Gi den en `key` med prosenten fra tjeneren, så den
// viser den lagrede verdien når siden hentes på nytt.
export default function Fremdriftsvelger({
  tittel,
  estimerteTimer,
  prosentFerdig,
  onLagre,
}: {
  tittel: string;
  estimerteTimer: number | null;
  prosentFerdig: number;
  onLagre: (prosent: number) => void;
}) {
  const [verdi, setVerdi] = useState(prosentFerdig);
  const lagret = useRef(prosentFerdig);
  const igjen = gjenstaendeTimer({ estimerteTimer, prosentFerdig: verdi });
  // Kortet kan dras. Det slås av mens skyveren brukes, ellers dras kortet i stedet.
  const kortDrag = (el: HTMLElement, paa: boolean) => el.closest("[draggable]")?.setAttribute("draggable", paa ? "true" : "false");
  const lagre = (el: HTMLInputElement) => {
    kortDrag(el, true);
    const ny = Number(el.value);
    if (ny === lagret.current) return;
    lagret.current = ny;
    onLagre(ny);
  };
  return (
    <label className="flex items-center gap-2 text-xs text-[var(--muted)]">
      <input
        type="range"
        min={0}
        max={100}
        step={5}
        value={verdi}
        aria-label={`Prosent ferdig for «${tittel}»`}
        onChange={(e) => setVerdi(Number(e.target.value))}
        onPointerDown={(e) => kortDrag(e.currentTarget, false)}
        onPointerUp={(e) => lagre(e.currentTarget)}
        onPointerCancel={(e) => lagre(e.currentTarget)}
        onKeyUp={(e) => lagre(e.currentTarget)}
        onBlur={(e) => lagre(e.currentTarget)}
        className="flex-1 min-w-0 h-6 accent-[var(--primary)] cursor-pointer"
      />
      <span className="shrink-0 tabular-nums">
        {verdi} % ferdig{igjen != null ? ` · ${timerFormat.format(igjen)} t igjen` : ""}
      </span>
    </label>
  );
}
