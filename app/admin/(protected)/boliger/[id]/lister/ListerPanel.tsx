"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { kolonneSum, type TabellInnhold } from "@/lib/tabell";
import { opprettTabellAction, lagreTabellAction, slettTabellAction } from "./actions";

type Tabell = TabellInnhold & { id: number; versjon: number };

const celleKlasse =
  "w-full min-w-[7rem] px-2 py-1.5 border border-transparent rounded text-sm bg-transparent hover:border-[var(--border)] focus:outline-none focus:border-[var(--primary-text)] focus:bg-[var(--card)]";
const tallFormat = new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 2 });

const MALER: Array<{ label: string; innhold: Omit<TabellInnhold, "navn"> }> = [
  { label: "Handleliste / sjekkliste", innhold: { kolonner: ["Hva", "Merknad"], rader: [], avkrysning: true } },
  { label: "Prissammenligning", innhold: { kolonner: ["Vare", "Leverandør 1", "Leverandør 2", "Lenke"], rader: [], avkrysning: true } },
  { label: "Notater / mål", innhold: { kolonner: ["Hva", "Verdi"], rader: [], avkrysning: false } },
];

function erLenke(tekst: string): boolean {
  return /^https?:\/\/\S+$/.test(tekst.trim());
}

function TabellKort({ tabell }: { tabell: Tabell }) {
  const router = useRouter();
  const [innhold, setInnhold] = useState<TabellInnhold>({
    navn: tabell.navn,
    kolonner: tabell.kolonner,
    rader: tabell.rader,
    avkrysning: tabell.avkrysning,
  });
  const [versjon, setVersjon] = useState(tabell.versjon);
  const [endret, setEndret] = useState(false);
  const [rediger, setRediger] = useState(false);
  const [laster, setLaster] = useState(false);
  const [feil, setFeil] = useState("");

  function oppdater(neste: TabellInnhold) {
    setInnhold(neste);
    setEndret(true);
  }

  async function lagre(neste: TabellInnhold = innhold) {
    setLaster(true);
    setFeil("");
    try {
      const resultat = await lagreTabellAction(tabell.id, versjon, neste);
      if (resultat.ok) {
        setVersjon(resultat.versjon);
        setEndret(false);
      } else {
        setFeil(resultat.feilmelding);
      }
    } catch {
      setFeil("Noe gikk galt. Prøv igjen.");
    } finally {
      setLaster(false);
    }
  }

  // Avkrysning lagres med en gang: det er det man gjør med én hånd i butikken.
  function kryssAv(radIndeks: number, ferdig: boolean) {
    const neste = { ...innhold, rader: innhold.rader.map((rad, i) => (i === radIndeks ? { ...rad, ferdig } : rad)) };
    setInnhold(neste);
    void lagre(neste);
  }

  function settCelle(radIndeks: number, kolonneIndeks: number, verdi: string) {
    oppdater({
      ...innhold,
      rader: innhold.rader.map((rad, i) =>
        i === radIndeks ? { ...rad, celler: rad.celler.map((c, k) => (k === kolonneIndeks ? verdi : c)) } : rad
      ),
    });
  }

  async function slett() {
    if (!window.confirm(`Slette listen «${innhold.navn}»? Dette kan ikke angres.`)) return;
    setLaster(true);
    const resultat = await slettTabellAction(tabell.id);
    if (resultat.ok) router.refresh();
    else {
      setFeil(resultat.feilmelding);
      setLaster(false);
    }
  }

  const summer = innhold.kolonner.map((_, k) => kolonneSum(innhold.rader, k));
  const harSum = summer.some((s) => s != null);
  const antallFerdig = innhold.rader.filter((rad) => rad.ferdig).length;

  return (
    <section className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        {rediger ? (
          <input
            aria-label="Navn på listen"
            value={innhold.navn}
            onChange={(e) => oppdater({ ...innhold, navn: e.target.value })}
            className="flex-1 min-w-[12rem] px-2 py-1.5 border border-[var(--border)] rounded-md font-semibold"
          />
        ) : (
          <h2 className="font-semibold text-[var(--foreground)]">
            {innhold.navn}
            {innhold.avkrysning && innhold.rader.length > 0 && (
              <span className="ml-2 text-xs font-normal text-[var(--muted)]">{antallFerdig} av {innhold.rader.length} krysset av</span>
            )}
          </h2>
        )}
        <div className="flex items-center gap-3 text-sm">
          {endret && (
            <button type="button" disabled={laster} onClick={() => lagre()} className="px-3 py-1.5 bg-[var(--primary)] text-white rounded-md font-semibold disabled:opacity-50">
              {laster ? "Lagrer..." : "Lagre endringer"}
            </button>
          )}
          <button type="button" onClick={() => setRediger(!rediger)} className="text-[var(--primary-text)] hover:underline">
            {rediger ? "Ferdig med oppsett" : "Endre oppsett"}
          </button>
        </div>
      </div>

      {rediger && (
        <div className="flex flex-wrap items-center gap-4 mb-4 text-sm">
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={innhold.avkrysning} onChange={(e) => oppdater({ ...innhold, avkrysning: e.target.checked })} />
            Avkrysning per rad
          </label>
          <button
            type="button"
            onClick={() => oppdater({ ...innhold, kolonner: [...innhold.kolonner, "Ny kolonne"], rader: innhold.rader.map((rad) => ({ ...rad, celler: [...rad.celler, ""] })) })}
            className="text-[var(--primary-text)] hover:underline"
          >
            + Kolonne
          </button>
          <button type="button" disabled={laster} onClick={slett} className="text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 ml-auto">
            Slett listen
          </button>
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-[var(--muted)] border-b border-[var(--border)]">
              {innhold.avkrysning && <th className="py-2 pr-2 w-8"><span className="sr-only">Ferdig</span></th>}
              {innhold.kolonner.map((kolonne, k) => (
                <th key={k} className="py-2 px-2 font-medium">
                  {rediger ? (
                    <span className="flex items-center gap-1">
                      <input
                        aria-label={`Navn på kolonne ${k + 1}`}
                        value={kolonne}
                        onChange={(e) => oppdater({ ...innhold, kolonner: innhold.kolonner.map((navn, i) => (i === k ? e.target.value : navn)) })}
                        className="w-full min-w-[6rem] px-2 py-1 border border-[var(--border)] rounded text-xs"
                      />
                      {innhold.kolonner.length > 1 && (
                        <button
                          type="button"
                          aria-label={`Fjern kolonnen ${kolonne}`}
                          onClick={() => {
                            if (!window.confirm(`Fjerne kolonnen «${kolonne}» med innhold?`)) return;
                            oppdater({
                              ...innhold,
                              kolonner: innhold.kolonner.filter((_, i) => i !== k),
                              rader: innhold.rader.map((rad) => ({ ...rad, celler: rad.celler.filter((_, i) => i !== k) })),
                            });
                          }}
                          className="text-red-600 dark:text-red-400 px-1"
                        >
                          ×
                        </button>
                      )}
                    </span>
                  ) : (
                    kolonne
                  )}
                </th>
              ))}
              <th className="w-8" />
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {innhold.rader.map((rad, r) => (
              <tr key={r} className={rad.ferdig && innhold.avkrysning ? "text-[var(--muted)]" : ""}>
                {innhold.avkrysning && (
                  <td className="py-1 pr-2">
                    <input
                      type="checkbox"
                      aria-label={`Kryss av ${rad.celler[0] || `rad ${r + 1}`}`}
                      checked={rad.ferdig}
                      disabled={laster || endret}
                      title={endret ? "Lagre endringene først" : undefined}
                      onChange={(e) => kryssAv(r, e.target.checked)}
                      className="w-4 h-4"
                    />
                  </td>
                )}
                {rad.celler.map((celle, k) => (
                  <td key={k} className="py-1 px-0.5">
                    <div className="flex items-center">
                      <input
                        aria-label={`${innhold.kolonner[k]}, rad ${r + 1}`}
                        value={celle}
                        onChange={(e) => settCelle(r, k, e.target.value)}
                        className={`${celleKlasse} ${k === 0 ? "min-w-[11rem]" : ""} ${rad.ferdig && innhold.avkrysning && k === 0 && innhold.kolonner.length <= 2 ? "line-through" : ""} ${summer[k] != null ? "text-right tabular-nums" : ""}`}
                      />
                      {erLenke(celle) && (
                        <a href={celle.trim()} target="_blank" rel="noopener noreferrer" className="text-[var(--primary-text)] text-xs px-1 hover:underline whitespace-nowrap">
                          Åpne ↗
                        </a>
                      )}
                    </div>
                  </td>
                ))}
                <td className="py-1 text-right">
                  <button
                    type="button"
                    aria-label={`Fjern rad ${r + 1}`}
                    onClick={() => oppdater({ ...innhold, rader: innhold.rader.filter((_, i) => i !== r) })}
                    className="text-[var(--muted)] hover:text-red-600 px-2"
                  >
                    ×
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
          {harSum && innhold.rader.length > 1 && (
            <tfoot>
              <tr className="border-t border-[var(--border)] font-medium">
                {innhold.avkrysning && <td />}
                {summer.map((sum, k) => (
                  <td key={k} className="py-2 px-2 text-right tabular-nums">
                    {sum != null ? tallFormat.format(sum) : k === 0 ? <span className="block text-left text-xs text-[var(--muted)] font-normal">Sum</span> : ""}
                  </td>
                ))}
                <td />
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      <button
        type="button"
        onClick={() => oppdater({ ...innhold, rader: [...innhold.rader, { ferdig: false, celler: innhold.kolonner.map(() => "") }] })}
        className="mt-3 text-sm text-[var(--primary-text)] hover:underline"
      >
        + Legg til rad
      </button>

      {feil && <p className="text-red-600 dark:text-red-400 text-sm mt-3">{feil}</p>}
    </section>
  );
}

export default function ListerPanel({ eiendomId, tabeller }: { eiendomId: number; tabeller: Tabell[] }) {
  const router = useRouter();
  const [navn, setNavn] = useState("");
  const [mal, setMal] = useState(0);
  const [laster, setLaster] = useState(false);
  const [feil, setFeil] = useState("");

  async function opprett(e: React.FormEvent) {
    e.preventDefault();
    setLaster(true);
    setFeil("");
    try {
      const resultat = await opprettTabellAction(eiendomId, { navn, ...MALER[mal].innhold });
      if (resultat.ok) {
        setNavn("");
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
    <div className="space-y-6">
      {tabeller.map((tabell) => (
        <TabellKort key={tabell.id} tabell={tabell} />
      ))}

      <form onSubmit={opprett} className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-6">
        <h2 className="font-semibold text-[var(--foreground)] mb-4">Ny liste</h2>
        <div className="grid grid-cols-1 md:grid-cols-[2fr_1fr_auto] gap-3 items-end">
          <label className="text-sm font-medium text-[var(--foreground)]">
            Navn
            <input required value={navn} onChange={(e) => setNavn(e.target.value)} placeholder="F.eks. Handleliste desember" className="mt-1 w-full px-3 py-2 border border-[var(--border)] rounded-md text-sm font-normal" />
          </label>
          <label className="text-sm font-medium text-[var(--foreground)]">
            Type
            <select value={mal} onChange={(e) => setMal(Number(e.target.value))} className="mt-1 w-full px-3 py-2 border border-[var(--border)] rounded-md text-sm font-normal bg-[var(--card)]">
              {MALER.map((m, i) => (
                <option key={m.label} value={i}>{m.label}</option>
              ))}
            </select>
          </label>
          <button type="submit" disabled={laster} className="px-4 py-2 bg-[var(--primary)] text-white rounded-md text-sm font-semibold hover:bg-[var(--primary-light)] disabled:opacity-50">
            {laster ? "Oppretter..." : "Opprett liste"}
          </button>
        </div>
        {feil && <p className="text-red-600 dark:text-red-400 text-sm mt-3">{feil}</p>}
      </form>
    </div>
  );
}
