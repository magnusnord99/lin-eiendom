"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { lagrePakkeAction, slettPakkeAction } from "./actions";
import { PAKKE_ENHETER, PAKKE_ENHET_LABELS, type PakkeEnhet, type PakkeRad } from "@/lib/oppussingspakke";

type Utkast = {
  id: number | null;
  navn: string;
  enhet: PakkeEnhet;
  enhetspris: string;
  standardMengde: string;
  mengdeFraAreal: boolean;
  standardUker: string;
  aktiv: boolean;
};

const TOM: Utkast = { id: null, navn: "", enhet: "m2", enhetspris: "", standardMengde: "", mengdeFraAreal: false, standardUker: "", aktiv: true };

const kr = (n: number) => `${n.toLocaleString("nb-NO")} kr`;

export default function PakkePanel({ pakker }: { pakker: PakkeRad[] }) {
  const router = useRouter();
  const [utkast, setUtkast] = useState<Utkast | null>(null);
  const [laster, setLaster] = useState(false);
  const [feil, setFeil] = useState("");

  const inputKlasse = "w-full px-3 py-2 border border-[var(--border)] rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)] focus:border-transparent bg-[var(--card)]";
  const labelKlasse = "block text-sm font-medium text-[var(--foreground)] mb-1";

  function rediger(p: PakkeRad) {
    setFeil("");
    setUtkast({
      id: p.id,
      navn: p.navn,
      enhet: p.enhet,
      enhetspris: String(p.enhetspris),
      standardMengde: p.standardMengde == null ? "" : String(p.standardMengde),
      mengdeFraAreal: p.mengdeFraAreal,
      standardUker: p.standardUker == null ? "" : String(p.standardUker),
      aktiv: p.aktiv,
    });
  }

  async function kjor(handling: () => ReturnType<typeof slettPakkeAction>, lukk: boolean) {
    setLaster(true);
    setFeil("");
    try {
      const resultat = await handling();
      if (resultat.ok) {
        if (lukk) setUtkast(null);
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

  function lagre(e: React.FormEvent) {
    e.preventDefault();
    if (!utkast) return;
    const erFast = utkast.enhet === "fast";
    void kjor(
      () =>
        lagrePakkeAction(utkast.id, {
          navn: utkast.navn,
          enhet: utkast.enhet,
          enhetspris: Number(utkast.enhetspris),
          standardMengde: erFast || utkast.mengdeFraAreal || utkast.standardMengde.trim() === "" ? null : Number(utkast.standardMengde),
          mengdeFraAreal: !erFast && utkast.mengdeFraAreal,
          standardUker: utkast.standardUker.trim() === "" ? null : Number(utkast.standardUker),
          aktiv: utkast.aktiv,
        }),
      true
    );
  }

  function slett(p: PakkeRad) {
    if (!window.confirm(`Slette pakken «${p.navn}»? Eksisterende scenarioposter beholdes.`)) return;
    void kjor(() => slettPakkeAction(p.id), false);
  }

  return (
    <div className="space-y-4">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[var(--muted)] border-b border-[var(--border)]">
              <th className="py-2 pr-4 font-medium">Navn</th>
              <th className="py-2 pr-4 font-medium">Enhet</th>
              <th className="py-2 pr-4 font-medium text-right">Enhetspris</th>
              <th className="py-2 pr-4 font-medium">Mengde</th>
              <th className="py-2 pr-4 font-medium text-right">Tid</th>
              <th className="py-2 pr-4 font-medium">Aktiv</th>
              <th className="py-2" />
            </tr>
          </thead>
          <tbody>
            {pakker.map((p) => (
              <tr key={p.id} className="border-b border-[var(--border)] text-[var(--foreground)]">
                <td className="py-2 pr-4">{p.navn}</td>
                <td className="py-2 pr-4">{PAKKE_ENHET_LABELS[p.enhet]}</td>
                <td className="py-2 pr-4 text-right">{kr(p.enhetspris)}</td>
                <td className="py-2 pr-4">
                  {p.enhet === "fast" ? "1" : p.mengdeFraAreal ? "fra boligens areal" : p.standardMengde ?? "1"}
                </td>
                <td className="py-2 pr-4 text-right">{p.standardUker == null ? "–" : `${p.standardUker.toLocaleString("nb-NO")} uker`}</td>
                <td className="py-2 pr-4">{p.aktiv ? "Ja" : "Nei"}</td>
                <td className="py-2 text-right whitespace-nowrap">
                  <button type="button" disabled={laster} onClick={() => rediger(p)} className="text-[var(--primary)] hover:underline mr-3 disabled:opacity-50">
                    Endre
                  </button>
                  <button type="button" disabled={laster} onClick={() => slett(p)} className="text-red-600 dark:text-red-400 hover:underline disabled:opacity-50">
                    Slett
                  </button>
                </td>
              </tr>
            ))}
            {pakker.length === 0 && (
              <tr>
                <td colSpan={6} className="py-3 text-[var(--muted)]">Ingen pakker.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {utkast ? (
        <form onSubmit={lagre} className="space-y-4 max-w-2xl border border-[var(--border)] rounded-lg p-4">
          <h3 className="font-semibold text-[var(--foreground)]">{utkast.id == null ? "Ny pakke" : "Endre pakke"}</h3>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className={labelKlasse}>Navn</label>
              <input required maxLength={100} value={utkast.navn} onChange={(e) => setUtkast({ ...utkast, navn: e.target.value })} className={inputKlasse} />
            </div>
            <div>
              <label className={labelKlasse}>Enhet</label>
              <select value={utkast.enhet} onChange={(e) => setUtkast({ ...utkast, enhet: e.target.value as PakkeEnhet })} className={inputKlasse}>
                {PAKKE_ENHETER.map((e) => (
                  <option key={e} value={e}>{PAKKE_ENHET_LABELS[e]}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelKlasse}>Enhetspris (kr)</label>
              <input type="number" required min="0" step="1" value={utkast.enhetspris} onChange={(e) => setUtkast({ ...utkast, enhetspris: e.target.value })} className={inputKlasse} />
            </div>
            {utkast.enhet !== "fast" && (
              <div>
                <label className={labelKlasse}>Standardmengde</label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  disabled={utkast.mengdeFraAreal}
                  placeholder={utkast.mengdeFraAreal ? "fra boligens areal" : "1"}
                  value={utkast.mengdeFraAreal ? "" : utkast.standardMengde}
                  onChange={(e) => setUtkast({ ...utkast, standardMengde: e.target.value })}
                  className={`${inputKlasse} disabled:opacity-50`}
                />
              </div>
            )}
            <div>
              <label className={labelKlasse}>Standardtid (uker)</label>
              <input type="number" min="0" step="any" placeholder="ikke anslått" value={utkast.standardUker}
                onChange={(e) => setUtkast({ ...utkast, standardUker: e.target.value })} className={inputKlasse} />
            </div>
          </div>
          <div className="flex flex-wrap gap-6 text-sm text-[var(--foreground)]">
            {utkast.enhet !== "fast" && (
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={utkast.mengdeFraAreal} onChange={(e) => setUtkast({ ...utkast, mengdeFraAreal: e.target.checked })} />
                Mengde fra boligens areal
              </label>
            )}
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={utkast.aktiv} onChange={(e) => setUtkast({ ...utkast, aktiv: e.target.checked })} />
              Aktiv
            </label>
          </div>
          <div className="flex gap-3">
            <button type="submit" disabled={laster} className="px-4 py-2 bg-[var(--primary)] text-white rounded-md text-sm font-semibold hover:bg-[var(--primary-light)] transition-colors disabled:opacity-50">
              {laster ? "Lagrer..." : "Lagre"}
            </button>
            <button type="button" onClick={() => { setUtkast(null); setFeil(""); }} className="px-4 py-2 border border-[var(--border)] rounded-md text-sm text-[var(--foreground)]">
              Avbryt
            </button>
          </div>
        </form>
      ) : (
        <button type="button" onClick={() => { setFeil(""); setUtkast(TOM); }} className="px-4 py-2 bg-[var(--primary)] text-white rounded-md text-sm font-semibold hover:bg-[var(--primary-light)] transition-colors">
          Legg til pakke
        </button>
      )}

      {feil && <p className="text-red-600 dark:text-red-400 text-sm">{feil}</p>}
    </div>
  );
}
