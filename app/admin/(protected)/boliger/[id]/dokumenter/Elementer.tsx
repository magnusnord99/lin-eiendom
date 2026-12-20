"use client";

import { useState } from "react";
import { Download, EllipsisVertical, ExternalLink, File as FilIkon, FileImage, FileSpreadsheet, FileText, Folder, FolderInput, Tag, Trash2 } from "lucide-react";
import { VISBARE_BILDETYPER, kanVises } from "@/lib/dokument";
import { mappenavn } from "@/lib/dokumentmappe";
import Meny from "./Meny";
import { flertall, formaterDato, formaterStorrelse, kategoriLabel, type Dok } from "./felles";

// Én fil eller mappe, som kort i rutenettet eller rad i listen.

export type Dra = Pick<React.HTMLAttributes<HTMLElement>, "onDragStart" | "onDragEnd" | "onDragOver" | "onDragLeave" | "onDrop">;

// Kolonnene i listen. Må stemme med overskriftene.
export const KOLONNER = "sm:grid sm:grid-cols-[minmax(0,1fr)_7rem_6rem_2.25rem] sm:gap-4";
const menyknapp = "p-2 rounded-md text-[var(--muted)] hover:text-[var(--foreground)] hover:bg-[var(--border)]";
const ikon = "w-4 h-4 shrink-0";
// Eldre bilder mangler forhåndsbilde. Små originaler vises da i stedet.
const MAKS_ORIGINAL = 3_000_000;

function Filikon({ mimeType, className }: { mimeType: string; className: string }) {
  const Ikon = mimeType.startsWith("image/") ? FileImage : /sheet|excel|csv/.test(mimeType) ? FileSpreadsheet : /pdf|word|text|rtf/.test(mimeType) ? FileText : FilIkon;
  const farge = mimeType === "application/pdf" ? "text-red-600 dark:text-red-400" : /sheet|excel|csv/.test(mimeType) ? "text-green-700 dark:text-green-400" : "text-[var(--secondary)]";
  return <Ikon className={`${className} ${farge}`} aria-hidden />;
}

function Forhandsvisning({ dok }: { dok: Dok }) {
  const [feilet, setFeilet] = useState(false);
  // Feiler bildet før siden er klar, kommer det ingen onError.
  const sjekk = (bilde: HTMLImageElement | null) => {
    if (bilde?.complete && bilde.currentSrc !== "" && bilde.naturalWidth === 0) setFeilet(true);
  };
  const kilde = dok.harMiniatyr ? "mini=1" : VISBARE_BILDETYPER.includes(dok.mimeType) && dok.storrelse <= MAKS_ORIGINAL ? "vis=1" : null;
  return (
    <div className="h-28 sm:h-32 bg-[var(--surface)] rounded-t-lg overflow-hidden flex items-center justify-center">
      {kilde && !feilet ? (
        // eslint-disable-next-line @next/next/no-img-element -- bildet ligger bak innlogging og kan ikke gå gjennom bildeoptimaliseringen
        <img src={`/api/dokumenter/${dok.id}?${kilde}`} alt="" loading="lazy" draggable={false} ref={sjekk} onError={() => setFeilet(true)} className="w-full h-full object-cover" />
      ) : (
        <Filikon mimeType={dok.mimeType} className="w-10 h-10" />
      )}
    </div>
  );
}

type FilProps = { dok: Dok; rutenett: boolean; visMappe: boolean; opptatt: boolean; dra: Dra; onFlytt: () => void; onEndre: () => void; onSlett: () => void };

export function Fil({ dok, rutenett, visMappe, opptatt, dra, onFlytt, onEndre, onSlett }: FilProps) {
  const apnes = kanVises(dok.mimeType);
  const lenke = apnes ? { href: `/api/dokumenter/${dok.id}?vis=1`, target: "_blank", rel: "noopener" } : { href: `/api/dokumenter/${dok.id}` };
  const detaljer = [visMappe && dok.mappe, kategoriLabel(dok.kategori), dok.delprosjektNavn, dok.opplastetAvNavn].filter(Boolean).join(" · ");
  const meny = (
    <Meny
      label={`Valg for ${dok.navn}`}
      className={menyknapp}
      innhold={<EllipsisVertical className="w-5 h-5" aria-hidden />}
      valg={[
        ...(apnes ? [{ tekst: "Åpne", ikon: <ExternalLink className={ikon} aria-hidden />, href: `/api/dokumenter/${dok.id}?vis=1`, nyFane: true }] : []),
        { tekst: "Last ned", ikon: <Download className={ikon} aria-hidden />, href: `/api/dokumenter/${dok.id}` },
        { tekst: "Flytt til", ikon: <FolderInput className={ikon} aria-hidden />, velg: onFlytt },
        { tekst: "Kategori og delprosjekt", ikon: <Tag className={ikon} aria-hidden />, velg: onEndre },
        { tekst: "Slett", ikon: <Trash2 className={ikon} aria-hidden />, farlig: true, velg: onSlett },
      ]}
    />
  );

  if (rutenett) {
    return (
      <li draggable {...dra} title={dok.navn} className={`relative rounded-lg border border-[var(--border)] hover:border-[var(--primary-text)] transition-colors ${opptatt ? "opacity-50" : ""}`}>
        <a {...lenke} draggable={false} className="block rounded-lg">
          <Forhandsvisning dok={dok} />
          <div className="pl-3 pr-11 py-2.5">
            <p className="text-sm font-medium text-[var(--foreground)] truncate">{dok.navn}</p>
            <p className="text-xs text-[var(--muted)] truncate">{visMappe && dok.mappe ? dok.mappe : `${kategoriLabel(dok.kategori)} · ${formaterDato(dok.opprettet)}`}</p>
          </div>
        </a>
        <div className="absolute bottom-2 right-1">{meny}</div>
      </li>
    );
  }
  return (
    <li draggable {...dra} className={`flex items-center gap-2 ${KOLONNER} px-2 rounded-md hover:bg-[var(--surface)] ${opptatt ? "opacity-50" : ""}`}>
      <a {...lenke} draggable={false} className="flex-1 min-w-0 flex items-center gap-3 py-2.5 group">
        <Filikon mimeType={dok.mimeType} className="w-5 h-5 shrink-0" />
        <span className="min-w-0">
          <span className="block text-sm font-medium text-[var(--foreground)] group-hover:underline break-words">{dok.navn}</span>
          <span className="block text-xs text-[var(--muted)]">
            {detaljer}
            <span className="sm:hidden"> · {formaterDato(dok.opprettet)} · {formaterStorrelse(dok.storrelse)}</span>
          </span>
        </span>
      </a>
      <span className="hidden sm:block text-sm text-[var(--muted)]">{formaterDato(dok.opprettet)}</span>
      <span className="hidden sm:block text-sm text-[var(--muted)] text-right tabular-nums">{formaterStorrelse(dok.storrelse)}</span>
      {meny}
    </li>
  );
}

type MappeProps = { sti: string; antall: number; visSti: boolean; rutenett: boolean; over: boolean; opptatt: boolean; dra: Dra; onApne: () => void; onFlytt: () => void; onSlett: () => void };

export function Mappe({ sti, antall, visSti, rutenett, over, opptatt, dra, onApne, onFlytt, onSlett }: MappeProps) {
  const navn = mappenavn(sti);
  return (
    <li
      draggable
      {...dra}
      title={navn}
      className={`flex items-center gap-2 px-2 transition-colors ${rutenett ? "rounded-lg border" : `rounded-md ${KOLONNER}`} ${
        over ? "bg-blue-100 dark:bg-blue-400/20 border-[var(--primary-text)] ring-2 ring-[var(--primary-text)]" : "border-[var(--border)] hover:bg-[var(--surface)]"
      } ${opptatt ? "opacity-50" : ""}`}
    >
      <button type="button" onClick={onApne} className={`flex-1 min-w-0 flex items-center gap-3 py-2.5 text-left ${rutenett ? "pl-1" : ""}`}>
        <Folder className="w-5 h-5 shrink-0 text-[var(--primary-text)] fill-current" aria-hidden />
        <span className="min-w-0">
          <span className={`block text-sm font-medium text-[var(--foreground)] ${rutenett ? "truncate" : "break-words"}`}>{navn}</span>
          <span className="block text-xs text-[var(--muted)] truncate">{visSti ? sti : antall === 0 ? "Tom" : flertall(antall, "fil", "filer")}</span>
        </span>
      </button>
      {!rutenett && <><span className="hidden sm:block" /><span className="hidden sm:block" /></>}
      <Meny
        label={`Valg for mappen ${navn}`}
        className={menyknapp}
        innhold={<EllipsisVertical className="w-5 h-5" aria-hidden />}
        valg={[
          { tekst: "Åpne", ikon: <Folder className={ikon} aria-hidden />, velg: onApne },
          { tekst: "Flytt til", ikon: <FolderInput className={ikon} aria-hidden />, velg: onFlytt },
          { tekst: "Slett mappe", ikon: <Trash2 className={ikon} aria-hidden />, farlig: true, velg: onSlett },
        ]}
      />
    </li>
  );
}
