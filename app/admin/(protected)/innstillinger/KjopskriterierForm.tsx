"use client";

import { useState } from "react";
import { lagreKjopskriterierAction } from "./actions";
import { MAKS_KJOPSKRITERIER } from "@/lib/innstilling";

export default function KjopskriterierForm({ initial }: { initial: { tekst: string; erStandard: boolean } }) {
  const [tekst, setTekst] = useState(initial.tekst);
  const [lagret, setLagret] = useState(initial);
  const [laster, setLaster] = useState(false);
  const [feil, setFeil] = useState("");

  async function lagre(nyTekst: string) {
    setLaster(true);
    setFeil("");
    try {
      const resultat = await lagreKjopskriterierAction(nyTekst);
      if (resultat.ok) {
        setLagret(resultat.data);
        setTekst(resultat.data.tekst);
      } else {
        setFeil(resultat.feilmelding);
      }
    } catch {
      setFeil("Noe gikk galt. Prøv igjen.");
    } finally {
      setLaster(false);
    }
  }

  const endret = tekst.trim() !== lagret.tekst;

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void lagre(tekst);
      }}
      className="space-y-4 max-w-2xl"
    >
      <div>
        <label htmlFor="kjopskriterier" className="sr-only">Kjøpskriterier</label>
        <textarea
          id="kjopskriterier"
          rows={12}
          maxLength={MAKS_KJOPSKRITERIER}
          value={tekst}
          onChange={(e) => setTekst(e.target.value)}
          className="w-full px-3 py-2 border border-[var(--border)] rounded-md text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-[var(--primary)] focus:border-transparent bg-[var(--card)]"
        />
        {lagret.erStandard && (
          <p className="text-xs text-[var(--muted)] mt-1">Dette er et førsteutkast. Rett det så det stemmer for dere, og lagre.</p>
        )}
      </div>

      {feil && <p className="text-red-600 dark:text-red-400 text-sm">{feil}</p>}

      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={laster || !endret}
          className="px-4 py-2 bg-[var(--primary)] text-white rounded-md text-sm font-semibold hover:bg-[var(--primary-light)] transition-colors disabled:opacity-50"
        >
          {laster ? "Lagrer..." : "Lagre"}
        </button>
        {!lagret.erStandard && (
          <button
            type="button"
            disabled={laster}
            onClick={() => void lagre("")}
            className="text-sm text-[var(--muted)] hover:text-[var(--foreground)] underline disabled:opacity-50"
          >
            Tilbake til førsteutkastet
          </button>
        )}
      </div>
    </form>
  );
}
