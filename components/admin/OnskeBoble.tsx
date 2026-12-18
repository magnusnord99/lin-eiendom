"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ONSKE_TYPER, type OnskeType } from "@/lib/onske";
import { opprettOnskeAction } from "@/app/admin/(protected)/onsker/actions";

// Boble nederst til høyre på alle sidene i admin: send inn et ønske eller en feil
// uten å forlate siden du står på. Hele listen ligger på /admin/onsker.

const inputKlasse =
  "w-full px-3 py-2 border border-[var(--border)] rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)] focus:border-transparent bg-[var(--card)]";
const labelKlasse = "block text-sm font-medium text-[var(--foreground)] mb-1";

// Siden tilbakemeldingen ble sendt fra legges ved, så det er lett å se hva den gjelder.
export function medSide(beskrivelse: string, sti: string): string {
  const tekst = beskrivelse.trim();
  return `${tekst ? `${tekst}\n\n` : ""}Sendt fra ${sti}`;
}

export default function OnskeBoble({ apenFraStart = false }: { apenFraStart?: boolean }) {
  const router = useRouter();
  const sti = usePathname();
  const [apen, setApen] = useState(apenFraStart);
  const [tittel, setTittel] = useState("");
  const [beskrivelse, setBeskrivelse] = useState("");
  const [type, setType] = useState<OnskeType>("onske");
  const [laster, setLaster] = useState(false);
  const [feil, setFeil] = useState("");
  const [sendt, setSendt] = useState(false);
  const tittelFelt = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!apen) return;
    tittelFelt.current?.focus();
    const lukk = (e: KeyboardEvent) => {
      if (e.key === "Escape") setApen(false);
    };
    window.addEventListener("keydown", lukk);
    return () => window.removeEventListener("keydown", lukk);
  }, [apen]);

  function bytt() {
    setApen(!apen);
    setFeil("");
    setSendt(false);
  }

  async function sendInn(e: React.FormEvent) {
    e.preventDefault();
    if (!tittel.trim()) return setFeil("Skriv kort hva du ønsker.");
    setLaster(true);
    setFeil("");
    try {
      const resultat = await opprettOnskeAction({ tittel, beskrivelse: medSide(beskrivelse, sti), type });
      if (resultat.ok) {
        setTittel("");
        setBeskrivelse("");
        setType("onske");
        setSendt(true);
        router.refresh();
      } else {
        setFeil(resultat.feilmelding);
      }
    } catch {
      setFeil("Noe gikk galt. Prøv igjen.");
    } finally {
      setLaster(false);
    }
  }

  return (
    <div className={`fixed z-40 bottom-4 right-4 flex-col items-end gap-3 print:hidden ${sti.startsWith("/admin/epost") ? "hidden md:flex" : "flex"}`}>
      {apen && (
        <div
          id="onske-boble-panel"
          role="dialog"
          aria-label="Gi tilbakemelding"
          className="w-[calc(100vw-2rem)] max-w-sm max-h-[calc(100dvh-6rem)] overflow-y-auto bg-[var(--card)] rounded-xl border border-[var(--border)] shadow-xl p-4"
        >
          {sendt ? (
            <div className="space-y-3">
              <p role="status" className="text-sm font-semibold text-[var(--foreground)]">Takk! Tilbakemeldingen er sendt inn.</p>
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <button type="button" onClick={() => setSendt(false)} className="px-3 py-1.5 border border-[var(--border)] rounded-md hover:bg-[var(--surface)]">
                  Send en til
                </button>
                <Link href="/admin/onsker" onClick={() => setApen(false)} className="text-[var(--primary-text)] hover:underline">
                  Se alle ønsker
                </Link>
              </div>
            </div>
          ) : (
            <form onSubmit={sendInn} className="space-y-3">
              <div>
                <label className={labelKlasse} htmlFor="boble-tittel">Hva ønsker du deg?</label>
                <input ref={tittelFelt} id="boble-tittel" value={tittel} onChange={(e) => setTittel(e.target.value)} maxLength={200} className={inputKlasse} placeholder="Kort, f.eks. Eksport til Excel" />
              </div>
              <div>
                <label className={labelKlasse} htmlFor="boble-beskrivelse">Mer om det (valgfritt)</label>
                <textarea id="boble-beskrivelse" rows={3} value={beskrivelse} onChange={(e) => setBeskrivelse(e.target.value)} maxLength={3800} className={inputKlasse} />
              </div>
              <fieldset className="flex flex-wrap items-center gap-2">
                <legend className="sr-only">Type</legend>
                {ONSKE_TYPER.map((t) => (
                  <label
                    key={t}
                    className={`px-3 py-1.5 rounded-full border text-sm cursor-pointer select-none ${
                      type === t ? "bg-[var(--primary)] border-[var(--primary-text)] text-white" : "border-[var(--border)] text-[var(--foreground)] hover:bg-[var(--surface)]"
                    }`}
                  >
                    <input type="radio" name="boble-type" className="sr-only" checked={type === t} onChange={() => setType(t)} />
                    {t === "onske" ? "Ønske" : "Noe virker ikke"}
                  </label>
                ))}
              </fieldset>
              {feil && <p role="alert" className="text-red-600 dark:text-red-400 text-sm">{feil}</p>}
              <div className="flex items-center justify-between gap-3">
                <Link href="/admin/onsker" onClick={() => setApen(false)} className="text-sm text-[var(--primary-text)] hover:underline">
                  Se alle ønsker
                </Link>
                <button type="submit" disabled={laster} className="px-4 py-2 bg-[var(--primary)] text-white rounded-md text-sm font-semibold hover:bg-[var(--primary-light)] transition-colors disabled:opacity-50">
                  {laster ? "Sender..." : "Send inn"}
                </button>
              </div>
              <p className="text-xs text-[var(--muted)]">Siden du står på legges ved, så vi ser hva det gjelder.</p>
            </form>
          )}
        </div>
      )}
      <button
        type="button"
        onClick={bytt}
        aria-label="Gi tilbakemelding"
        aria-expanded={apen}
        aria-controls="onske-boble-panel"
        title="Gi tilbakemelding"
        className="w-12 h-12 rounded-full bg-[var(--primary)] text-white shadow-lg border border-white/20 hover:bg-[var(--primary-light)] transition-colors flex items-center justify-center"
      >
        {apen ? (
          <span aria-hidden className="text-xl leading-none">✕</span>
        ) : (
          <svg aria-hidden viewBox="0 0 24 24" className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 11.5a8.5 8.5 0 0 1-12.7 7.4L3 20l1.2-4.6A8.5 8.5 0 1 1 21 11.5z" />
          </svg>
        )}
      </button>
    </div>
  );
}
