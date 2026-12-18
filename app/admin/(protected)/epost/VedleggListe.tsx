"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Paperclip } from "lucide-react";
import { hentVedleggPaaNyttAction } from "./actions";

// Filendelsen som et lite merke, f.eks. «PDF».
function filtype(navn: string): string {
  const punkt = navn.lastIndexOf(".");
  const endelse = punkt > 0 ? navn.slice(punkt + 1) : "";
  return endelse.length > 0 && endelse.length <= 4 ? endelse : "";
}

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
      <ul className="grid grid-cols-1 sm:grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-2">
        {vedlegg.map((v) => (
          <li key={v.id} className="flex items-center gap-3 px-3 py-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] min-w-0">
            <span className="shrink-0 w-8 h-8 rounded-md bg-[var(--card)] border border-[var(--border)] flex items-center justify-center text-[0.6rem] font-bold uppercase text-[var(--muted)]" aria-hidden="true">
              {filtype(v.filnavn) || <Paperclip className="w-3.5 h-3.5" />}
            </span>
            <span className="min-w-0 flex-1">
              {v.lagret ? (
                <a href={`/api/epost/vedlegg/${v.id}`} className="block truncate text-sm text-[var(--accent)] hover:underline" title={v.filnavn}>
                  {v.filnavn}
                </a>
              ) : (
                <span className="block truncate text-sm text-[var(--foreground)]" title={v.filnavn}>{v.filnavn}</span>
              )}
              <span className="block text-xs text-[var(--muted)]">
                {v.storrelse}
                {!v.lagret && (
                  <>
                    {" · "}
                    <button
                      type="button"
                      disabled={henter != null}
                      onClick={() => hentPaaNytt(v.id)}
                      className="font-semibold text-[var(--accent)] hover:underline disabled:opacity-50"
                    >
                      {henter === v.id ? "Henter..." : "Ikke lagret – hent på nytt"}
                    </button>
                  </>
                )}
              </span>
            </span>
          </li>
        ))}
      </ul>
      {feil && <p className="text-red-600 dark:text-red-400 text-sm mt-2">{feil}</p>}
    </div>
  );
}
