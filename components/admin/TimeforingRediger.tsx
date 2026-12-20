"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { endreTimerAction } from "@/app/admin/(protected)/timer/actions";

// Retter en føring der den står i listen: timer, dag, prosjekt og beskrivelse.
export default function TimeforingRediger({
  rad,
  prosjekter,
  onFerdig,
}: {
  rad: { id: number; dato: string; antallTimer: number; beskrivelse: string | null; delprosjektId: number };
  // Prosjektene føringen kan flyttes til. Utelates når prosjektet ikke skal kunne byttes.
  prosjekter?: Array<{ id: number; navn: string }>;
  onFerdig: () => void;
}) {
  const router = useRouter();
  const [timer, setTimer] = useState(String(rad.antallTimer).replace(".", ","));
  const [dato, setDato] = useState(rad.dato);
  const [delprosjektId, setDelprosjektId] = useState(rad.delprosjektId);
  const [beskrivelse, setBeskrivelse] = useState(rad.beskrivelse ?? "");
  const [laster, setLaster] = useState(false);
  const [feil, setFeil] = useState("");
  const felt = "px-3 py-2 border border-[var(--border)] rounded-lg text-sm bg-[var(--card)] text-[var(--foreground)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]";
  const merke = "block text-xs text-[var(--muted)] mb-1";

  async function lagre(e: React.FormEvent) {
    e.preventDefault();
    const antallTimer = Number(timer.replace(",", "."));
    if (timer.trim() === "" || !Number.isFinite(antallTimer)) return setFeil("Skriv inn antall timer.");
    setLaster(true);
    setFeil("");
    try {
      const resultat = await endreTimerAction(rad.id, {
        dato,
        antallTimer,
        beskrivelse,
        delprosjektId: prosjekter && delprosjektId !== rad.delprosjektId ? delprosjektId : undefined,
      });
      if (resultat.ok) {
        router.refresh();
        onFerdig();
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
    <form onSubmit={lagre} aria-label="Endre timeføring" className="w-full space-y-3">
      <div className="grid grid-cols-2 gap-3">
        <label>
          <span className={merke}>Timer</span>
          <input inputMode="decimal" required value={timer} onChange={(e) => setTimer(e.target.value)} className={`${felt} w-full tabular-nums`} />
        </label>
        <label>
          <span className={merke}>Dag</span>
          <input type="date" required value={dato} onChange={(e) => setDato(e.target.value)} className={`${felt} w-full`} />
        </label>
      </div>
      {prosjekter && prosjekter.length > 1 && (
        <label className="block">
          <span className={merke}>Prosjekt</span>
          <select value={delprosjektId} onChange={(e) => setDelprosjektId(Number(e.target.value))} className={`${felt} w-full`}>
            {prosjekter.map((p) => (
              <option key={p.id} value={p.id}>{p.navn}</option>
            ))}
          </select>
        </label>
      )}
      <label className="block">
        <span className={merke}>Hva gjorde du?</span>
        <input value={beskrivelse} maxLength={500} onChange={(e) => setBeskrivelse(e.target.value)} className={`${felt} w-full`} />
      </label>
      {feil && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{feil}</p>}
      <div className="flex items-center gap-4">
        <button type="submit" disabled={laster} className="px-4 py-2 bg-[var(--primary)] text-white rounded-lg text-sm font-semibold hover:bg-[var(--primary-light)] transition-colors disabled:opacity-50">
          {laster ? "Lagrer..." : "Lagre"}
        </button>
        <button type="button" onClick={onFerdig} className="text-sm text-[var(--muted)] hover:text-[var(--foreground)] hover:underline">
          Avbryt
        </button>
      </div>
    </form>
  );
}
