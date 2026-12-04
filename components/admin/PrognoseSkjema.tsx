"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Forutsetninger } from "@/lib/langtidsprognose";
import { tolkBelop } from "@/lib/penger";
import { lagreForutsetningerAction, lagreEiendomPrognoseAction, type HandlingResultat } from "@/app/admin/(protected)/okonomi/prognose/actions";

const inputKlasse =
  "w-full px-3 py-2 border border-[var(--border)] rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)] focus:border-transparent bg-[var(--card)]";
const labelKlasse = "block text-sm font-medium text-[var(--foreground)] mb-1";
const knappKlasse =
  "px-4 py-2 bg-[var(--primary)] text-white rounded-md text-sm font-semibold hover:bg-[var(--primary-light)] transition-colors disabled:opacity-50";

const tilTekst = (verdi: number | null) => (verdi == null ? "" : String(verdi).replace(".", ","));
// Tolker «3,5» eller «3.5 %». Tom tekst gir null, ugyldig tekst gir NaN.
function tilTall(tekst: string): number | null {
  const renset = tekst.replace("%", "").replace(",", ".").replace("−", "-").trim();
  return renset === "" ? null : Number(renset);
}

function useLagring() {
  const router = useRouter();
  const [laster, setLaster] = useState(false);
  const [feil, setFeil] = useState("");
  const [lagret, setLagret] = useState(false);
  async function lagre(handling: () => Promise<HandlingResultat>) {
    setLaster(true);
    setFeil("");
    setLagret(false);
    try {
      const resultat = await handling();
      if (resultat.ok) {
        setLagret(true);
        router.refresh();
      } else setFeil(resultat.feilmelding);
    } catch {
      setFeil("Noe gikk galt. Prøv igjen.");
    } finally {
      setLaster(false);
    }
  }
  return { laster, feil, lagret, setFeil, lagre };
}

function Status({ feil, lagret }: { feil: string; lagret: boolean }) {
  if (feil) return <p role="alert" className="text-red-600 dark:text-red-400 text-sm">{feil}</p>;
  if (lagret) return <p role="status" className="text-sm text-[var(--muted)]">Lagret.</p>;
  return null;
}

// Selskapets standardforutsetninger for langtidsprognosen.
export function ForutsetningerSkjema({ initial }: { initial: Forutsetninger }) {
  const [skjema, setSkjema] = useState({
    prisvekst: tilTekst(initial.prisvekst), leievekst: tilTekst(initial.leievekst),
    kostnadsvekst: tilTekst(initial.kostnadsvekst), renteendring: tilTekst(initial.renteendring),
  });
  const { laster, feil, lagret, setFeil, lagre } = useLagring();
  const felt: Array<{ navn: keyof typeof skjema; label: string }> = [
    { navn: "prisvekst", label: "Prisvekst bolig (% per år)" },
    { navn: "leievekst", label: "Leievekst (% per år)" },
    { navn: "kostnadsvekst", label: "Kostnadsvekst (% per år)" },
    { navn: "renteendring", label: "Renteendring (prosentpoeng)" },
  ];

  function send(e: React.FormEvent) {
    e.preventDefault();
    const tall = Object.fromEntries(felt.map((f) => [f.navn, tilTall(skjema[f.navn])])) as Record<keyof typeof skjema, number | null>;
    if (Object.values(tall).some((v) => v == null || !Number.isFinite(v))) return setFeil("Fyll ut alle feltene med tall, f.eks. 3 eller 2,5.");
    void lagre(() => lagreForutsetningerAction(tall as Forutsetninger));
  }

  return (
    <form onSubmit={send} className="space-y-4 max-w-3xl">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4 items-end">
        {felt.map((f) => (
          <div key={f.navn}>
            <label className={labelKlasse} htmlFor={`forutsetning-${f.navn}`}>{f.label}</label>
            <input id={`forutsetning-${f.navn}`} required inputMode="decimal" value={skjema[f.navn]} onChange={(e) => setSkjema({ ...skjema, [f.navn]: e.target.value })} className={inputKlasse} />
          </div>
        ))}
      </div>
      <Status feil={feil} lagret={lagret} />
      <button type="submit" disabled={laster} className={knappKlasse}>{laster ? "Lagrer..." : "Lagre"}</button>
    </form>
  );
}

// Egne forutsetninger og planlagt salg for én bolig. Tomme felt bruker selskapets standard.
export function EiendomPrognoseSkjema({
  eiendomId, initial, standard,
}: {
  eiendomId: number;
  initial: { prisvekst: number | null; leievekst: number | null; kostnadsvekst: number | null; planlagtSalgDato: string | null; planlagtSalgssum: number | null };
  standard: Forutsetninger;
}) {
  const [skjema, setSkjema] = useState({
    prisvekst: tilTekst(initial.prisvekst), leievekst: tilTekst(initial.leievekst), kostnadsvekst: tilTekst(initial.kostnadsvekst),
    planlagtSalgDato: initial.planlagtSalgDato ?? "", planlagtSalgssum: initial.planlagtSalgssum != null ? String(initial.planlagtSalgssum) : "",
  });
  const { laster, feil, lagret, setFeil, lagre } = useLagring();
  const vekst: Array<{ navn: "prisvekst" | "leievekst" | "kostnadsvekst"; label: string }> = [
    { navn: "prisvekst", label: "Prisvekst (% per år)" },
    { navn: "leievekst", label: "Leievekst (% per år)" },
    { navn: "kostnadsvekst", label: "Kostnadsvekst (% per år)" },
  ];

  function send(e: React.FormEvent) {
    e.preventDefault();
    const tall = vekst.map((f) => tilTall(skjema[f.navn]));
    if (tall.some((v) => v != null && !Number.isFinite(v))) return setFeil("Veksten må være et tall, f.eks. 3 eller 2,5.");
    const salgssum = skjema.planlagtSalgssum.trim() === "" ? null : tolkBelop(skjema.planlagtSalgssum);
    if (skjema.planlagtSalgssum.trim() !== "" && (salgssum == null || !Number.isInteger(salgssum))) return setFeil("Salgssummen må være et helt kronebeløp.");
    void lagre(() =>
      lagreEiendomPrognoseAction(eiendomId, {
        prisvekst: tall[0], leievekst: tall[1], kostnadsvekst: tall[2],
        planlagtSalgDato: skjema.planlagtSalgDato || null, planlagtSalgssum: salgssum,
      }),
    );
  }

  return (
    <form onSubmit={send} className="space-y-4">
      <div className="grid grid-cols-2 md:grid-cols-5 gap-4 items-end">
        {vekst.map((f) => (
          <div key={f.navn}>
            <label className={labelKlasse} htmlFor={`prognose-${f.navn}`}>{f.label}</label>
            <input id={`prognose-${f.navn}`} inputMode="decimal" value={skjema[f.navn]} onChange={(e) => setSkjema({ ...skjema, [f.navn]: e.target.value })} className={inputKlasse} placeholder={`Standard ${tilTekst(standard[f.navn])}`} />
          </div>
        ))}
        <div>
          <label className={labelKlasse} htmlFor="prognose-salgsdato">Planlagt salg</label>
          <input id="prognose-salgsdato" type="date" value={skjema.planlagtSalgDato} onChange={(e) => setSkjema({ ...skjema, planlagtSalgDato: e.target.value })} className={inputKlasse} />
        </div>
        <div>
          <label className={labelKlasse} htmlFor="prognose-salgssum">Salgssum (kr)</label>
          <input id="prognose-salgssum" inputMode="numeric" value={skjema.planlagtSalgssum} onChange={(e) => setSkjema({ ...skjema, planlagtSalgssum: e.target.value })} className={inputKlasse} placeholder="Beregnet verdi" />
        </div>
      </div>
      <Status feil={feil} lagret={lagret} />
      <button type="submit" disabled={laster} className={knappKlasse}>{laster ? "Lagrer..." : "Lagre"}</button>
    </form>
  );
}
