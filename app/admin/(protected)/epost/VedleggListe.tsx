"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Paperclip } from "lucide-react";
import { hentVedleggPaaNyttAction } from "./actions";

export type VistVedlegg = { id: number; filnavn: string; storrelse: string; lagret: boolean };

export default function VedleggListe({ vedlegg }: { vedlegg: VistVedlegg[] }) {
  const router = useRouter();
  const [henter, setHenter] = useState<number | null>(null);
  const [feil, setFeil] = useState("");

  async function hentPaaNytt(id: number) {
    setHenter(id);
    setFeil("");
    try {
      const resultat = await hentVedleggPaaNyttAction(id);
      if (resultat.ok) router.refresh();
      else setFeil(resultat.feilmelding);
    } catch {
      setFeil("Noe gikk galt. Prøv igjen.");
    } finally {
      setHenter(null);
    }
  }

  return (
    <div className="mt-4">
      <ul className="flex flex-wrap gap-2">
        {vedlegg.map((v) => (
          <li key={v.id} className="inline-flex items-center gap-2 px-3 py-1.5 rounded-md border border-[var(--border)] bg-[var(--surface)] text-sm max-w-full">
            <Paperclip className="w-3.5 h-3.5 shrink-0 text-[var(--muted)]" aria-hidden="true" />
            {v.lagret ? (
              <a href={`/api/epost/vedlegg/${v.id}`} className="truncate text-[var(--primary-text)] hover:underline">
                {v.filnavn}
              </a>
            ) : (
              <span className="truncate text-[var(--foreground)]">{v.filnavn}</span>
            )}
            <span className="text-xs text-[var(--muted)] whitespace-nowrap">{v.storrelse}</span>
            {!v.lagret && (
              <button
                type="button"
                disabled={henter != null}
                onClick={() => hentPaaNytt(v.id)}
                className="text-xs font-semibold text-[var(--primary-text)] hover:underline disabled:opacity-50 whitespace-nowrap"
              >
                {henter === v.id ? "Henter..." : "Ikke lagret · hent på nytt"}
              </button>
            )}
          </li>
        ))}
      </ul>
      {feil && <p className="text-red-600 dark:text-red-400 text-sm mt-2">{feil}</p>}
    </div>
  );
}
