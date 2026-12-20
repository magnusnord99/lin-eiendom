"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, FolderInput, Paperclip } from "lucide-react";
import { hentVedleggPaaNyttAction } from "./actions";
import TilDokumenter, { type Arkivvalg } from "./TilDokumenter";

// Filendelsen som et lite merke, f.eks. «PDF».
function filtype(navn: string): string {
  const punkt = navn.lastIndexOf(".");
  const endelse = punkt > 0 ? navn.slice(punkt + 1) : "";
  return endelse.length > 0 && endelse.length <= 4 ? endelse : "";
}

export type Lagring = { eiendomId: number; tittel: string; mappe: string | null; bilde: boolean };
export type VistVedlegg = {
  id: number;
  filnavn: string;
  mimeType: string;
  storrelse: string;
  lagret: boolean;
  // Innebygde bilder (logoer o.l.) kan ikke legges i dokumenter.
  kanArkiveres: boolean;
  lagringer: Lagring[];
};

const lagringTekst = (l: Lagring) => (l.bilde ? `${l.tittel} › Bilder` : `${l.tittel}${l.mappe ? ` › ${l.mappe.replace(/\//g, " › ")}` : ""}`);
const lagringLenke = (l: Lagring) => `/admin/boliger/${l.eiendomId}/${l.bilde ? "bilder" : "dokumenter"}`;

export default function VedleggListe({ vedlegg, arkiv }: { vedlegg: VistVedlegg[]; arkiv?: Arkivvalg | null }) {
  const router = useRouter();
  const [henter, setHenter] = useState<number | null>(null);
  const [feil, setFeil] = useState("");
  const [arkiverer, setArkiverer] = useState<VistVedlegg[] | null>(null);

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

  const kanArkiveres = arkiv ? vedlegg.filter((v) => v.kanArkiveres) : [];
  const ikkeLagret = kanArkiveres.filter((v) => v.lagringer.length === 0);

  return (
    <div className="mt-4">
      {kanArkiveres.length > 1 && (
        <div className="flex items-center justify-between gap-3 mb-2 text-sm">
          <span className="text-[var(--muted)]">{vedlegg.length} vedlegg</span>
          <button
            type="button"
            onClick={() => setArkiverer(ikkeLagret.length > 0 ? ikkeLagret : kanArkiveres)}
            className="inline-flex items-center gap-1.5 font-medium text-[var(--accent)] hover:underline"
          >
            <FolderInput className="w-4 h-4" aria-hidden="true" />
            {ikkeLagret.length > 0 && ikkeLagret.length < kanArkiveres.length ? `Lagre de ${ikkeLagret.length} andre i dokumenter` : "Lagre alle i dokumenter"}
          </button>
        </div>
      )}
      <ul className="grid grid-cols-1 sm:grid-cols-[repeat(auto-fill,minmax(16rem,1fr))] gap-2">
        {vedlegg.map((v) => (
          <li key={v.id} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] min-w-0">
            <div className="flex items-center gap-3 pl-3 pr-1 py-2">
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
              {arkiv && v.kanArkiveres && (
                <button
                  type="button"
                  onClick={() => setArkiverer([v])}
                  aria-label={`Lagre ${v.filnavn} i dokumenter`}
                  title="Lagre i dokumenter"
                  className="shrink-0 inline-flex items-center justify-center w-10 h-10 rounded-lg text-[var(--accent)] hover:bg-[var(--card)]"
                >
                  <FolderInput className="w-5 h-5" aria-hidden="true" />
                </button>
              )}
            </div>
            {v.lagringer.length > 0 && (
              <div className="flex flex-wrap gap-x-3 gap-y-1 px-3 pb-2 -mt-0.5 text-xs">
                {v.lagringer.map((l, i) => (
                  <Link key={i} href={lagringLenke(l)} className="inline-flex items-center gap-1 text-green-700 dark:text-green-400 hover:underline min-w-0">
                    <Check className="w-3.5 h-3.5 shrink-0" strokeWidth={2.5} aria-hidden="true" />
                    <span className="truncate">Lagret i {lagringTekst(l)}</span>
                  </Link>
                ))}
              </div>
            )}
          </li>
        ))}
      </ul>
      {feil && <p className="text-red-600 dark:text-red-400 text-sm mt-2">{feil}</p>}
      {arkiverer && arkiv && <TilDokumenter filer={arkiverer} arkiv={arkiv} onLukk={() => setArkiverer(null)} />}
    </div>
  );
}
