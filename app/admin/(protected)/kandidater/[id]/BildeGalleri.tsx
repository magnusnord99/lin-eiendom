"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";

const VIS_I_STRIPE = 8;

// Annonsebildene: en stripe med miniatyrer, og en fullskjermvisning man kan bla i.
export default function BildeGalleri({ bilder }: { bilder: string[] }) {
  const [aapen, setAapen] = useState<number | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const antall = bilder.length;

  const bla = useCallback(
    (steg: number) => setAapen((i) => (i == null ? i : (i + steg + antall) % antall)),
    [antall],
  );

  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (aapen != null && !el.open) el.showModal();
    if (aapen == null && el.open) el.close();
  }, [aapen]);

  useEffect(() => {
    if (aapen == null) return;
    function tast(e: KeyboardEvent) {
      if (e.key === "ArrowLeft") bla(-1);
      if (e.key === "ArrowRight") bla(1);
    }
    window.addEventListener("keydown", tast);
    return () => window.removeEventListener("keydown", tast);
  }, [aapen, bla]);

  if (antall === 0) return null;
  const knapp = "absolute p-2 rounded-full bg-black/50 text-white hover:bg-black/70 transition-colors";

  return (
    <>
      <div className="flex gap-2 mt-4 overflow-x-auto pb-1">
        {bilder.slice(0, VIS_I_STRIPE).map((url, i) => {
          const flere = i === VIS_I_STRIPE - 1 ? antall - VIS_I_STRIPE : 0;
          return (
            <button
              key={url}
              type="button"
              onClick={() => setAapen(i)}
              aria-label={`Vis bilde ${i + 1} av ${antall}`}
              className="relative shrink-0 rounded-md overflow-hidden border border-[var(--border)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]"
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- annonsebilder vises direkte fra FINN */}
              <img src={url} alt="" loading="lazy" className="h-24 w-36 object-cover" />
              {flere > 0 && (
                <span className="absolute inset-0 flex items-center justify-center bg-black/55 text-white text-sm font-semibold">+{flere}</span>
              )}
            </button>
          );
        })}
      </div>

      <dialog
        ref={dialog}
        aria-label="Bilder av boligen"
        onClose={() => setAapen(null)}
        onClick={(e) => e.target === e.currentTarget && setAapen(null)}
        className="m-0 w-screen h-screen max-w-none max-h-none bg-black/90 backdrop:bg-black/60 p-0"
      >
        {aapen != null && (
          <div className="relative w-full h-full flex items-center justify-center" onClick={(e) => e.target === e.currentTarget && setAapen(null)}>
            {/* eslint-disable-next-line @next/next/no-img-element -- annonsebilder vises direkte fra FINN */}
            <img src={bilder[aapen]} alt={`Bilde ${aapen + 1} av ${antall}`} className="max-w-[92vw] max-h-[86vh] object-contain rounded-md" />
            <button type="button" onClick={() => setAapen(null)} aria-label="Lukk" className={`${knapp} top-4 right-4`}>
              <X className="w-6 h-6" aria-hidden="true" />
            </button>
            {antall > 1 && (
              <>
                <button type="button" onClick={() => bla(-1)} aria-label="Forrige bilde" className={`${knapp} left-4 top-1/2 -translate-y-1/2`}>
                  <ChevronLeft className="w-7 h-7" aria-hidden="true" />
                </button>
                <button type="button" onClick={() => bla(1)} aria-label="Neste bilde" className={`${knapp} right-4 top-1/2 -translate-y-1/2`}>
                  <ChevronRight className="w-7 h-7" aria-hidden="true" />
                </button>
              </>
            )}
            <p className="absolute bottom-4 left-1/2 -translate-x-1/2 text-white/90 text-sm tabular-nums" aria-live="polite">
              {aapen + 1} / {antall}
              <a href={bilder[aapen]} target="_blank" rel="noopener noreferrer" className="ml-4 underline hover:text-white">Åpne i ny fane</a>
            </p>
          </div>
        )}
      </dialog>
    </>
  );
}
