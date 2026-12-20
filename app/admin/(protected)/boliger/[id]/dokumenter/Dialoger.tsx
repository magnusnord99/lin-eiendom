"use client";

import { useEffect, useRef, useState } from "react";
import { Folder, House } from "lucide-react";
import { DOKUMENT_KATEGORIER, KATEGORI_LABELS } from "@/lib/dokument";
import { mappenavn } from "@/lib/dokumentmappe";
import type { Resultat } from "./actions";
import { kanFlyttes, type Dok, type Element } from "./felles";

export const felt = "w-full px-3 py-2 border border-[var(--border)] rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)] focus:border-transparent bg-[var(--card)] text-[var(--foreground)]";
const etikett = "block text-sm font-medium text-[var(--foreground)] mb-1";

// Felles ramme: tittel, innhold, Avbryt og hovedknapp. Lukkes når lagringen gikk bra.
function Dialog({ tittel, knapp, klar = true, onLagre, onLukk, children }: { tittel: string; knapp: string; klar?: boolean; onLagre: () => Promise<Resultat>; onLukk: () => void; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const [lagrer, setLagrer] = useState(false);
  const [feil, setFeil] = useState("");

  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setLagrer(true);
    setFeil("");
    try {
      const resultat = await onLagre();
      if (resultat.ok) return onLukk();
      setFeil(resultat.feilmelding);
    } catch {
      setFeil("Noe gikk galt. Prøv igjen.");
    }
    setLagrer(false);
  }

  return (
    <dialog ref={ref} aria-label={tittel} onClose={onLukk} className="m-auto w-[min(100vw-2rem,26rem)] rounded-xl border border-[var(--border)] bg-[var(--card)] text-[var(--foreground)] p-0 backdrop:bg-black/50">
      <form onSubmit={send} className="p-5 space-y-4">
        <h3 className="font-semibold break-words">{tittel}</h3>
        {children}
        {feil && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{feil}</p>}
        <div className="flex justify-end items-center gap-4">
          <button type="button" onClick={onLukk} className="text-sm text-[var(--muted)] hover:underline">Avbryt</button>
          <button type="submit" disabled={lagrer || !klar} className="px-4 py-2 bg-[var(--primary)] text-white rounded-md text-sm font-semibold hover:bg-[var(--primary-light)] disabled:opacity-50">
            {lagrer ? "Lagrer..." : knapp}
          </button>
        </div>
      </form>
    </dialog>
  );
}

export function NyMappeDialog({ sti, onLagre, onLukk }: { sti: string; onLagre: (navn: string) => Promise<Resultat>; onLukk: () => void }) {
  const [navn, setNavn] = useState("");
  return (
    <Dialog tittel={sti ? `Ny mappe i ${mappenavn(sti)}` : "Ny mappe"} knapp="Opprett" klar={navn.trim() !== ""} onLagre={() => onLagre(navn)} onLukk={onLukk}>
      <input autoFocus aria-label="Navn på ny mappe" value={navn} onChange={(e) => setNavn(e.target.value)} maxLength={100} placeholder="Mappenavn" className={felt} />
    </Dialog>
  );
}

export function FlyttDialog({ element, mapper, onLagre, onLukk }: { element: Element; mapper: string[]; onLagre: (mal: string) => Promise<Resultat>; onLukk: () => void }) {
  const [mal, setMal] = useState<string | null>(null);
  return (
    <Dialog tittel={`Flytt «${element.type === "fil" ? element.dok.navn : mappenavn(element.sti)}»`} knapp="Flytt hit" klar={mal != null} onLagre={() => onLagre(mal!)} onLukk={onLukk}>
      <div role="radiogroup" aria-label="Velg mappe" className="max-h-[45dvh] overflow-y-auto rounded-md border border-[var(--border)] py-1">
        {["", ...mapper].map((sti) => (
          <label
            key={sti}
            style={{ paddingLeft: `${0.75 + (sti === "" ? 0 : sti.split("/").length) * 1.1}rem` }}
            className={`flex items-center gap-2 pr-3 py-2 text-sm ${kanFlyttes(element, sti) ? "cursor-pointer hover:bg-[var(--surface)]" : "opacity-40"} ${mal === sti ? "bg-[var(--surface)] font-semibold" : ""} has-focus-visible:ring-2 has-focus-visible:ring-inset has-focus-visible:ring-[var(--primary)]`}
          >
            <input type="radio" name="mal" className="sr-only" disabled={!kanFlyttes(element, sti)} checked={mal === sti} onChange={() => setMal(sti)} />
            {sti === "" ? <House className="w-4 h-4 shrink-0 text-[var(--muted)]" aria-hidden /> : <Folder className="w-4 h-4 shrink-0 text-[var(--primary-text)]" aria-hidden />}
            <span className="min-w-0 break-words">{sti === "" ? "Dokumenter" : mappenavn(sti)}</span>
          </label>
        ))}
      </div>
    </Dialog>
  );
}

export function EndreDialog({ dok, delprosjekter, onLagre, onLukk }: { dok: Dok; delprosjekter: { id: number; navn: string }[]; onLagre: (input: { kategori: string; delprosjektId: number | null }) => Promise<Resultat>; onLukk: () => void }) {
  const [kategori, setKategori] = useState(dok.kategori);
  const [delprosjektId, setDelprosjektId] = useState(dok.delprosjektId == null ? "" : String(dok.delprosjektId));
  return (
    <Dialog tittel={dok.navn} knapp="Lagre" onLagre={() => onLagre({ kategori, delprosjektId: delprosjektId === "" ? null : Number(delprosjektId) })} onLukk={onLukk}>
      <label className="block">
        <span className={etikett}>Kategori</span>
        <select value={kategori} onChange={(e) => setKategori(e.target.value)} className={felt}>
          {DOKUMENT_KATEGORIER.map((k) => <option key={k} value={k}>{KATEGORI_LABELS[k]}</option>)}
        </select>
      </label>
      <label className="block">
        <span className={etikett}>Delprosjekt</span>
        <select value={delprosjektId} onChange={(e) => setDelprosjektId(e.target.value)} className={felt}>
          <option value="">Ingen (eiendom)</option>
          {delprosjekter.map((d) => <option key={d.id} value={d.id}>{d.navn}</option>)}
        </select>
      </label>
    </Dialog>
  );
}
