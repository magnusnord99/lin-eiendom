"use client";

import { useEffect, useRef, useState } from "react";

export type Valg = { tekst: string; ikon?: React.ReactNode; farlig?: boolean; href?: string; nyFane?: boolean; velg?: () => void };

// Holder menyen innenfor skjermen: skyves inn fra venstre kant, og siden rulles om den stikker ut nederst.
function plasser(liste: HTMLUListElement | null) {
  if (!liste) return;
  const utenfor = 8 - liste.getBoundingClientRect().left;
  if (utenfor > 0) liste.style.translate = `${utenfor}px 0`;
  liste.scrollIntoView({ block: "nearest", inline: "nearest" });
}

// Knapp med en liten meny. Lukkes ved valg, klikk utenfor og Escape.
export default function Meny({ label, className, innhold, valg, side = "right" }: { label?: string; className: string; innhold: React.ReactNode; valg: Valg[]; side?: "left" | "right" }) {
  const [apen, setApen] = useState(false);
  const rot = useRef<HTMLDivElement>(null);
  const knapp = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!apen) return;
    const klikk = (e: PointerEvent) => {
      if (!rot.current?.contains(e.target as Node)) setApen(false);
    };
    const tast = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setApen(false);
      knapp.current?.focus();
    };
    document.addEventListener("pointerdown", klikk);
    document.addEventListener("keydown", tast);
    return () => {
      document.removeEventListener("pointerdown", klikk);
      document.removeEventListener("keydown", tast);
    };
  }, [apen]);

  const radKlasse = (farlig?: boolean) =>
    `w-full flex items-center gap-3 px-4 py-2.5 text-sm text-left hover:bg-[var(--surface)] focus-visible:bg-[var(--surface)] outline-none ${farlig ? "text-red-600 dark:text-red-400" : "text-[var(--foreground)]"}`;

  return (
    <div ref={rot} className="relative shrink-0">
      <button ref={knapp} type="button" aria-label={label} aria-expanded={apen} onClick={() => setApen(!apen)} className={className}>
        {innhold}
      </button>
      {apen && (
        <ul ref={plasser} className={`absolute z-30 top-full mt-1 ${side === "right" ? "right-0" : "left-0"} whitespace-nowrap scroll-mb-4 py-1 rounded-lg border border-[var(--border)] bg-[var(--card)] shadow-lg`}>
          {valg.map((v) => (
            <li key={v.tekst}>
              {v.href ? (
                <a href={v.href} target={v.nyFane ? "_blank" : undefined} rel={v.nyFane ? "noopener" : undefined} onClick={() => setApen(false)} className={radKlasse(v.farlig)}>
                  {v.ikon}
                  {v.tekst}
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setApen(false);
                    v.velg?.();
                  }}
                  className={radKlasse(v.farlig)}
                >
                  {v.ikon}
                  {v.tekst}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
