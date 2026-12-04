"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { opprettManuellKandidatAction } from "./actions";

export default function NyKandidat() {
  const router = useRouter();
  const [adresse, setAdresse] = useState("");
  const [feil, setFeil] = useState("");
  const [laster, setLaster] = useState(false);

  async function opprett(e: React.FormEvent) {
    e.preventDefault();
    if (adresse.trim() === "") return setFeil("Skriv inn adressen.");
    setLaster(true);
    setFeil("");
    try {
      const resultat = await opprettManuellKandidatAction(adresse);
      if (resultat.ok) {
        router.push(`/admin/kandidater/${resultat.id}`);
        return;
      }
      setFeil(resultat.feilmelding);
    } catch {
      setFeil("Noe gikk galt. Prøv igjen.");
    }
    setLaster(false);
  }

  return (
    <form onSubmit={opprett} className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-5">
      <label htmlFor="ny-kandidat-adresse" className="block text-sm font-medium text-[var(--foreground)] mb-1">
        Legg inn manuelt
      </label>
      <div className="flex flex-wrap gap-2">
        <input
          id="ny-kandidat-adresse"
          type="text"
          value={adresse}
          onChange={(e) => setAdresse(e.target.value)}
          placeholder="Adresse, f.eks. Kvernhusåkeren 13"
          maxLength={200}
          className="flex-1 min-w-64 px-3 py-2 border border-[var(--border)] rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)] focus:border-transparent bg-[var(--card)] text-[var(--foreground)]"
        />
        <button
          type="submit"
          disabled={laster}
          className="px-4 py-2 bg-[var(--primary)] text-white rounded-md text-sm font-semibold hover:bg-[var(--primary-light)] transition-colors disabled:opacity-50"
        >
          {laster ? "Oppretter …" : "Opprett og regn"}
        </button>
      </div>
      <p className="text-xs text-[var(--muted)] mt-1.5">Du fyller ut pris, areal og kostnader på neste side.</p>
      {feil && <p className="text-sm text-red-600 dark:text-red-400 mt-2">{feil}</p>}
    </form>
  );
}
