"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { opprettEgenPostkasseAction } from "./actions";

export default function EgenPostkasse({ forslag, domene }: { forslag: string; domene: string }) {
  const router = useRouter();
  const [adresse, setAdresse] = useState(forslag);
  const [laster, setLaster] = useState(false);
  const [feil, setFeil] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLaster(true);
    setFeil("");
    try {
      const resultat = await opprettEgenPostkasseAction(adresse);
      if (resultat.ok) router.refresh();
      else setFeil(resultat.feilmelding);
    } catch {
      setFeil("Noe gikk galt. Prøv igjen.");
    } finally {
      setLaster(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="bg-[var(--card)] rounded-xl border border-[var(--secondary)] p-6 mb-6">
      <h2 className="font-semibold text-[var(--foreground)] mb-1">Opprett din egen postkasse</h2>
      <p className="text-sm text-[var(--muted)] mb-4">
        Velg adressen din. Bare du ser e-posten som kommer dit. Adressen kan ikke endres etterpå.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex items-center gap-1.5">
          <label htmlFor="egen-adresse" className="sr-only">Adresse</label>
          <input
            id="egen-adresse"
            required
            value={adresse}
            onChange={(e) => setAdresse(e.target.value.toLowerCase())}
            className="w-44 px-3 py-2 border border-[var(--border)] rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)] focus:border-transparent bg-[var(--card)]"
          />
          <span className="text-sm text-[var(--muted)]">@{domene}</span>
        </div>
        <button
          type="submit"
          disabled={laster}
          className="px-4 py-2 bg-[var(--primary)] text-white rounded-md text-sm font-semibold hover:bg-[var(--primary-light)] transition-colors disabled:opacity-50"
        >
          {laster ? "Oppretter..." : "Opprett postkasse"}
        </button>
      </div>
      {feil && <p className="text-red-600 dark:text-red-400 text-sm mt-3">{feil}</p>}
    </form>
  );
}
