"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { lagreKalkyleStandardAction } from "./actions";
import type { KalkyleStandard } from "@/lib/innstilling";

const FELT: { nokkel: keyof KalkyleStandard; label: string; step: string; min: string; max?: string }[] = [
  { nokkel: "rente", label: "Rente (%)", step: "0.01", min: "0", max: "100" },
  { nokkel: "belaaningsgrad", label: "Belåningsgrad (%)", step: "0.1", min: "0", max: "100" },
  { nokkel: "lopetidAar", label: "Løpetid (år)", step: "1", min: "1", max: "50" },
  { nokkel: "salgskostnadProsent", label: "Salgskostnad (%)", step: "0.1", min: "0", max: "100" },
  { nokkel: "skattProsent", label: "Skatt på gevinst (%)", step: "0.1", min: "0", max: "100" },
  { nokkel: "ledighetProsent", label: "Ledighet (%)", step: "0.1", min: "0", max: "100" },
  { nokkel: "vedlikeholdProsent", label: "Vedlikehold (% av leie)", step: "0.1", min: "0", max: "100" },
  { nokkel: "leiePerM2", label: "Leie per m² (kr/mnd)", step: "1", min: "0" },
];

export default function KalkyleForm({ initial }: { initial: KalkyleStandard }) {
  const router = useRouter();
  const [verdier, setVerdier] = useState<Record<keyof KalkyleStandard, string>>(
    () => Object.fromEntries(FELT.map((f) => [f.nokkel, String(initial[f.nokkel])])) as Record<keyof KalkyleStandard, string>
  );
  const [laster, setLaster] = useState(false);
  const [feil, setFeil] = useState("");

  const inputKlasse = "w-full px-3 py-2 border border-[var(--border)] rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)] focus:border-transparent bg-[var(--card)]";
  const labelKlasse = "block text-sm font-medium text-[var(--foreground)] mb-1";

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLaster(true);
    setFeil("");

    try {
      const resultat = await lagreKalkyleStandardAction({
        rente: Number(verdier.rente),
        belaaningsgrad: Number(verdier.belaaningsgrad),
        lopetidAar: Number(verdier.lopetidAar),
        salgskostnadProsent: Number(verdier.salgskostnadProsent),
        skattProsent: Number(verdier.skattProsent),
        ledighetProsent: Number(verdier.ledighetProsent),
        vedlikeholdProsent: Number(verdier.vedlikeholdProsent),
        leiePerM2: Number(verdier.leiePerM2),
      });

      if (resultat.ok) {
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
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {FELT.map((f) => (
          <div key={f.nokkel}>
            <label className={labelKlasse}>{f.label}</label>
            <input
              type="number"
              required
              step={f.step}
              min={f.min}
              max={f.max}
              value={verdier[f.nokkel]}
              onChange={(e) => setVerdier((v) => ({ ...v, [f.nokkel]: e.target.value }))}
              className={inputKlasse}
            />
          </div>
        ))}
      </div>

      {feil && <p className="text-red-600 dark:text-red-400 text-sm">{feil}</p>}

      <button
        type="submit"
        disabled={laster}
        className="px-4 py-2 bg-[var(--primary)] text-white rounded-md text-sm font-semibold hover:bg-[var(--primary-light)] transition-colors disabled:opacity-50"
      >
        {laster ? "Lagrer..." : "Lagre"}
      </button>
    </form>
  );
}
