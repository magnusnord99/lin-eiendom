"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { ExternalLink } from "lucide-react";
import { tolkVare, type Handleliste, type VareVisning } from "@/lib/handlelisteTekst";
import {
  leggTilVarerAction,
  settKjoptAction,
  type HandlelisteSvar,
} from "@/app/admin/(protected)/handleliste/actions";

const MAKS_VARER = 8;

// Dagens handlelister i kortform på dashboardet: kryss av, legg til, eller åpne hele lista.
export default function DashboardHandleliste({ start }: { start: Handleliste }) {
  const [liste, setListe] = useState(start);
  const [valgt, setValgt] = useState<number | null>(start.lister[0]?.id ?? null);
  const [ny, setNy] = useState("");
  const [feil, setFeil] = useState<string | null>(null);
  const [opptatt, startTransition] = useTransition();

  const listeId = liste.lister.some((l) => l.id === valgt) ? valgt : (liste.lister[0]?.id ?? null);
  const iListe = (v: VareVisning) => v.listeId === listeId;
  const varer = liste.varer.filter(iListe);
  // Varer som ikke ble kjøpt tidligere dager hører til dagens første liste.
  const tidligere = listeId === liste.lister[0]?.id ? liste.tidligere : [];
  const alle = [...tidligere, ...varer].sort((a, b) => Number(a.kjopt) - Number(b.kjopt));
  const igjen = alle.filter((v) => !v.kjopt).length;
  const vist = alle.slice(0, MAKS_VARER);

  function bruk(svar: HandlelisteSvar) {
    if (svar.liste) setListe(svar.liste);
    setFeil(svar.ok ? null : svar.feilmelding);
  }

  function kryss(vare: VareVisning) {
    // Vis endringen med en gang; svaret fra serveren retter opp om noe gikk galt.
    const snu = (v: VareVisning) => (v.id === vare.id ? { ...v, kjopt: !v.kjopt } : v);
    setListe((l) => ({ ...l, varer: l.varer.map(snu), tidligere: l.tidligere.map(snu) }));
    startTransition(async () => bruk(await settKjoptAction(liste.dato, vare.id, !vare.kjopt)));
  }

  function leggTil(e: React.FormEvent) {
    e.preventDefault();
    const tekst = ny.trim();
    if (!tekst) return;
    startTransition(async () => {
      const svar = await leggTilVarerAction(liste.dato, tekst, listeId != null ? { listeId } : {});
      bruk(svar);
      if (svar.ok) setNy("");
    });
  }

  const lenke = `/admin/handleliste${listeId != null ? `?liste=${listeId}` : ""}`;

  return (
    <div className="bg-[var(--card)] rounded-xl border border-[var(--border)] mb-8">
      <div className="flex items-center justify-between gap-4 px-4 sm:px-6 py-4 border-b border-[var(--border)]">
        <h2 className="font-semibold text-[var(--foreground)]">
          Handleliste
          <span className="ml-2 text-sm font-normal text-[var(--muted)]">
            {igjen === 0 ? "alt er kjøpt" : `${igjen} igjen`}
          </span>
        </h2>
        <Link href={lenke} className="text-[var(--primary-text)] text-sm hover:underline whitespace-nowrap">
          Åpne handlelisten
        </Link>
      </div>

      {liste.lister.length > 1 && (
        <div className="flex gap-2 overflow-x-auto px-4 sm:px-6 pt-3">
          {liste.lister.map((l) => (
            <button
              key={l.id ?? "forste"}
              type="button"
              onClick={() => setValgt(l.id)}
              className={`text-xs font-medium px-3 py-1 rounded-full border whitespace-nowrap transition-colors ${
                l.id === listeId
                  ? "bg-[var(--primary)] text-white border-[var(--primary)]"
                  : "border-[var(--border)] text-[var(--muted)] hover:bg-[var(--surface)]"
              }`}
            >
              {l.navn}
            </button>
          ))}
        </div>
      )}

      <ul className="px-4 sm:px-6 py-2">
        {vist.map((vare) => {
          const { etikett, url, domene } = tolkVare(vare.tekst);
          return (
            <li key={vare.id} className="flex items-center gap-3 py-1.5">
              <input
                type="checkbox"
                checked={vare.kjopt}
                onChange={() => kryss(vare)}
                aria-label={`${vare.kjopt ? "Ikke kjøpt" : "Kjøpt"}: ${etikett}`}
                className="h-4 w-4 shrink-0 accent-[var(--primary)]"
              />
              <span className={`flex-1 min-w-0 truncate text-sm ${vare.kjopt ? "line-through text-[var(--muted)]" : "text-[var(--foreground)]"}`}>
                {etikett}
                {vare.butikk && <span className="text-xs text-[var(--muted)]"> · {vare.butikk}</span>}
                {vare.dato !== liste.dato && <span className="text-xs text-[var(--muted)]"> · fra før</span>}
              </span>
              {url && (
                <a
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={domene ?? url}
                  className="text-[var(--muted)] hover:text-[var(--primary-text)] shrink-0"
                >
                  <ExternalLink className="h-4 w-4" />
                </a>
              )}
            </li>
          );
        })}
        {alle.length === 0 && <li className="py-3 text-sm text-[var(--muted)]">Ingenting på lista i dag.</li>}
        {alle.length > MAKS_VARER && (
          <li className="pt-1 text-xs">
            <Link href={lenke} className="text-[var(--primary-text)] hover:underline">
              {alle.length - MAKS_VARER} til …
            </Link>
          </li>
        )}
      </ul>

      <form onSubmit={leggTil} className="flex gap-2 px-4 sm:px-6 pb-4">
        <input
          value={ny}
          onChange={(e) => setNy(e.target.value)}
          placeholder="Legg til vare"
          aria-label="Ny vare"
          className="flex-1 min-w-0 rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-sm text-[var(--foreground)]"
        />
        <button
          type="submit"
          disabled={opptatt || !ny.trim()}
          className="bg-[var(--primary)] text-white px-3 py-1.5 rounded-md text-sm font-medium hover:bg-[var(--primary-light)] disabled:opacity-50"
        >
          Legg til
        </button>
      </form>
      {feil && <p className="px-4 sm:px-6 pb-3 text-xs text-red-600 dark:text-red-400">{feil}</p>}
    </div>
  );
}
