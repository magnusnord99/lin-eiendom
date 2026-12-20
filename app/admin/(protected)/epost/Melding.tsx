"use client";

import { useState } from "react";
import Link from "next/link";
import { Forward, Reply, ReplyAll, TriangleAlert } from "lucide-react";
import EpostInnhold from "./EpostInnhold";
import VedleggListe, { type VistVedlegg } from "./VedleggListe";
import type { Arkivvalg } from "./TilDokumenter";

export type VistMelding = {
  id: number;
  fraNavn: string | null;
  fraAdresse: string;
  initialer: string;
  farge: string;
  til: string[];
  kopi: string[];
  svarTil: string | null;
  tid: string;
  kortTid: string;
  utdrag: string;
  html: string | null;
  tekst: string | null;
  ubekreftet: boolean;
  innebygde: { id: number; contentId: string | null }[];
  vedlegg: VistVedlegg[];
};

// Én e-post i samtalen. Lukkede e-poster viser bare avsender og første linje,
// og innholdet hentes ikke før de åpnes.
export default function Melding({ m, apenFraStart, vedleggAdresse, arkiv }: { m: VistMelding; apenFraStart: boolean; vedleggAdresse: string; arkiv?: Arkivvalg | null }) {
  const [apen, setApen] = useState(apenFraStart);
  const [detaljer, setDetaljer] = useState(false);
  const navn = m.fraNavn ?? m.fraAdresse;
  const mottakere = [...m.til, ...m.kopi];

  return (
    <article className="border-b border-[var(--border)] last:border-b-0">
      <button
        type="button"
        onClick={() => setApen(!apen)}
        aria-expanded={apen}
        className="w-full flex items-start gap-3 px-4 md:px-6 py-3 text-left hover:bg-[var(--surface)]/60"
      >
        <span
          className="shrink-0 w-10 h-10 rounded-full flex items-center justify-center text-white text-sm font-semibold"
          style={{ background: m.farge }}
          aria-hidden="true"
        >
          {m.initialer}
        </span>
        <span className="flex-1 min-w-0">
          <span className="flex items-baseline gap-2">
            <span className="flex-1 min-w-0 truncate font-semibold text-[var(--foreground)]">{navn}</span>
            <span className="shrink-0 text-xs text-[var(--muted)]">{apen ? m.tid : m.kortTid}</span>
          </span>
          {apen ? (
            <span className="block text-sm text-[var(--muted)] break-words">
              {m.fraNavn && <span className="block truncate">{m.fraAdresse}</span>}
              {detaljer || mottakere.length <= 3 ? (
                <span className="block">
                  Til: {m.til.length > 0 ? m.til.join(", ") : "(skjult mottaker)"}
                  {m.kopi.length > 0 && <> · Kopi: {m.kopi.join(", ")}</>}
                </span>
              ) : (
                // Mange mottakere: de to første og antallet, som i Mail.
                <span className="flex gap-1 min-w-0">
                  <span className="truncate">Til: {mottakere.slice(0, 2).join(", ")}</span>
                  <span className="shrink-0">og {mottakere.length - 2} til</span>
                  <span
                    role="button"
                    tabIndex={0}
                    onClick={(e) => {
                      e.stopPropagation();
                      setDetaljer(true);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        e.stopPropagation();
                        setDetaljer(true);
                      }
                    }}
                    className="shrink-0 ml-1 text-[var(--accent)]"
                  >
                    Detaljer
                  </span>
                </span>
              )}
              {m.svarTil && m.svarTil.toLowerCase() !== m.fraAdresse && <span className="block">Svar til: {m.svarTil}</span>}
            </span>
          ) : (
            <span className="block text-sm text-[var(--muted)] truncate">{m.utdrag || (mottakere.length > 0 ? `Til: ${mottakere.join(", ")}` : "")}</span>
          )}
        </span>
      </button>

      {apen && (
        <div className="px-4 md:px-6 pb-5 md:pl-[4.75rem]">
          {m.ubekreftet && (
            <p className="flex items-start gap-2 mb-4 px-3 py-2 rounded-lg text-sm bg-amber-50 text-amber-900 border border-amber-200 dark:bg-amber-400/10 dark:text-amber-200 dark:border-amber-400/30">
              <TriangleAlert className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
              Avsenderen kunne ikke bekreftes. E-posten kan være sendt av noen andre enn den gir seg ut for.
            </p>
          )}
          <EpostInnhold html={m.html} tekst={m.tekst} vedleggAdresse={vedleggAdresse} innebygde={m.innebygde} />
          {m.vedlegg.length > 0 && <VedleggListe vedlegg={m.vedlegg} arkiv={arkiv} />}
          <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm">
            <Link href={`/admin/epost/ny?svar=${m.id}&type=svar`} className="inline-flex items-center gap-1.5 text-[var(--accent)] hover:underline">
              <Reply className="w-4 h-4" aria-hidden="true" /> Svar
            </Link>
            {mottakere.length > 1 && (
              <Link href={`/admin/epost/ny?svar=${m.id}&type=svarAlle`} className="inline-flex items-center gap-1.5 text-[var(--accent)] hover:underline">
                <ReplyAll className="w-4 h-4" aria-hidden="true" /> Svar alle
              </Link>
            )}
            <Link href={`/admin/epost/ny?svar=${m.id}&type=videresend`} className="inline-flex items-center gap-1.5 text-[var(--accent)] hover:underline">
              <Forward className="w-4 h-4" aria-hidden="true" /> Videresend
            </Link>
          </div>
        </div>
      )}
    </article>
  );
}
