"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { opprettPostkasseAction } from "../actions";

export default function PostkasseSkjema({ domene, brukere }: { domene: string; brukere: { id: number; navn: string }[] }) {
  const router = useRouter();
  const [adresse, setAdresse] = useState("");
  const [navn, setNavn] = useState("");
  const [eier, setEier] = useState(brukere[0] ? String(brukere[0].id) : "");
  const [laster, setLaster] = useState(false);
  const [feil, setFeil] = useState("");

  const inputKlasse = "w-full px-3 py-2 border border-[var(--border)] rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)] focus:border-transparent bg-[var(--card)]";
  const labelKlasse = "block text-sm font-medium text-[var(--foreground)] mb-1";

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLaster(true);
    setFeil("");
    try {
      const resultat = await opprettPostkasseAction({ adresse, navn, brukerId: eier === "" ? null : Number(eier) });
      if (resultat.ok) {
        setAdresse("");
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
    <form onSubmit={handleSubmit} className="space-y-4 max-w-2xl">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div>
          <label htmlFor="pk-adresse" className={labelKlasse}>Adresse</label>
          <div className="flex items-center gap-1.5">
            <input id="pk-adresse" required value={adresse} onChange={(e) => setAdresse(e.target.value.toLowerCase())} placeholder="magnus" className={inputKlasse} />
            <span className="text-sm text-[var(--muted)] whitespace-nowrap">@{domene}</span>
          </div>
        </div>
        <div>
          <label htmlFor="pk-navn" className={labelKlasse}>Navn</label>
          <input id="pk-navn" required value={navn} onChange={(e) => setNavn(e.target.value)} placeholder="Magnus" className={inputKlasse} />
        </div>
        <div>
          <label htmlFor="pk-eier" className={labelKlasse}>Hvem ser den</label>
          <select id="pk-eier" value={eier} onChange={(e) => setEier(e.target.value)} className={inputKlasse}>
            {brukere.map((b) => (
              <option key={b.id} value={b.id}>Bare {b.navn}</option>
            ))}
            <option value="">Alle (felles)</option>
          </select>
        </div>
      </div>

      {feil && <p className="text-red-600 dark:text-red-400 text-sm">{feil}</p>}

      <button type="submit" disabled={laster} className="px-4 py-2 bg-[var(--primary)] text-white rounded-md text-sm font-semibold hover:bg-[var(--primary-light)] transition-colors disabled:opacity-50">
        {laster ? "Oppretter..." : "Opprett postkasse"}
      </button>
    </form>
  );
}
