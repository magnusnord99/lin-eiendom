"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { opprettManuellKandidatAction, leggTilFraFinnAction, leggTilFraTekstAction, type FinnResultat } from "./actions";

const inputKlasse =
  "px-3 py-2 border border-[var(--border)] rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)] focus:border-transparent bg-[var(--card)] text-[var(--foreground)]";
const knappKlasse =
  "px-4 py-2 bg-[var(--primary)] text-white rounded-md text-sm font-semibold hover:bg-[var(--primary-light)] transition-colors disabled:opacity-50";
const kortKlasse = "bg-[var(--card)] rounded-xl border border-[var(--border)] p-5";

function FraFinn() {
  const router = useRouter();
  const [lenke, setLenke] = useState("");
  const [tekst, setTekst] = useState("");
  const [feil, setFeil] = useState("");
  const [fantes, setFantes] = useState<number | null>(null);
  const [limInnAapen, setLimInnAapen] = useState(false);
  const [laster, setLaster] = useState<"lenke" | "tekst" | null>(null);

  async function kjorInn(hva: "lenke" | "tekst", handling: () => Promise<FinnResultat<{ id: number; fantes: boolean }>>) {
    setLaster(hva);
    setFeil("");
    setFantes(null);
    try {
      const resultat = await handling();
      if (resultat.ok) {
        if (resultat.fantes) {
          setFantes(resultat.id);
          setLaster(null);
          return;
        }
        router.push(`/admin/kandidater/${resultat.id}`);
        return;
      }
      setFeil(resultat.feilmelding);
      // Feilet henting fra lenke: åpne innlimingsfeltet som reserve.
      if (hva === "lenke" && resultat.grunn !== "ugyldig_lenke") setLimInnAapen(true);
    } catch {
      setFeil("Noe gikk galt. Prøv igjen.");
    }
    setLaster(null);
  }

  function hent(e: React.FormEvent) {
    e.preventDefault();
    if (lenke.trim() === "") return setFeil("Lim inn en FINN-lenke.");
    void kjorInn("lenke", () => leggTilFraFinnAction(lenke));
  }

  function limInn(e: React.FormEvent) {
    e.preventDefault();
    if (tekst.trim() === "") return setFeil("Lim inn annonsen først.");
    void kjorInn("tekst", () => leggTilFraTekstAction(tekst));
  }

  return (
    <div className={kortKlasse}>
      <form onSubmit={hent}>
        <label htmlFor="ny-kandidat-finn" className="block text-sm font-medium text-[var(--foreground)] mb-1">
          Lim inn FINN-lenke
        </label>
        <div className="flex flex-wrap gap-2">
          <input
            id="ny-kandidat-finn"
            type="text"
            value={lenke}
            onChange={(e) => setLenke(e.target.value)}
            placeholder="https://www.finn.no/realestate/homes/ad.html?finnkode=…"
            className={`flex-1 min-w-64 ${inputKlasse}`}
          />
          <button type="submit" disabled={laster !== null} className={knappKlasse}>
            {laster === "lenke" ? "Henter …" : "Hent"}
          </button>
        </div>
      </form>

      <details className="mt-3" open={limInnAapen} onToggle={(e) => setLimInnAapen(e.currentTarget.open)}>
        <summary className="text-sm font-medium text-[var(--foreground)] cursor-pointer">Lim inn hele annonsen</summary>
        <form onSubmit={limInn} className="mt-2 space-y-2">
          <p className="text-xs text-[var(--muted)]">Åpne annonsen, trykk Cmd+A og Cmd+C, og lim inn her</p>
          <textarea
            aria-label="Hele annonsen"
            value={tekst}
            onChange={(e) => setTekst(e.target.value)}
            rows={6}
            className={`w-full ${inputKlasse}`}
          />
          <button type="submit" disabled={laster !== null} className={knappKlasse}>
            {laster === "tekst" ? "Leser inn …" : "Les inn annonsen"}
          </button>
        </form>
      </details>

      {feil && <p className="text-sm text-red-600 dark:text-red-400 mt-2">{feil}</p>}
      {fantes !== null && (
        <p className="text-sm text-[var(--foreground)] mt-2">
          Denne ligger allerede inne.{" "}
          <Link href={`/admin/kandidater/${fantes}`} className="text-[var(--primary-text)] hover:underline">Åpne kandidaten</Link>
        </p>
      )}
    </div>
  );
}

function Manuell() {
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

export default function NyKandidat() {
  return (
    <div className="space-y-4">
      <FraFinn />
      <Manuell />
    </div>
  );
}
