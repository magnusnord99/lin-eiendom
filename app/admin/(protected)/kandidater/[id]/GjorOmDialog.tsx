"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { formatHeleKr } from "@/lib/penger";
import type { ScenarioVisning } from "@/lib/kandidat/kandidat";
import { gjorOmTilEiendomAction } from "../actions";

const UVENTET = "Noe gikk galt. Prøv igjen.";
const MANGLER_KJOPESUM_HJELP = "Fyll inn kjøpesum eller prisantydning før kandidaten kan gjøres om.";

type Valg = "leie" | "salg";

// Knapp og bekreftelse for å gjøre en kandidat om til eiendom. Bekreftelsen vises i siden, ikke som nettleserdialog.
export default function GjorOmDialog({
  kandidatId, scenarier, kjopesum, harKjopesum,
}: {
  kandidatId: number;
  kjopesum: number;
  scenarier: ScenarioVisning[];
  harKjopesum: boolean;
}) {
  const router = useRouter();
  const [aapen, setAapen] = useState(false);
  const [scenarioId, setScenarioId] = useState(scenarier[0]?.id ?? 0);
  const [type, setType] = useState<Valg>("leie");
  const [jobber, setJobber] = useState(false);
  const [feil, setFeil] = useState("");

  const valgt = scenarier.find((s) => s.id === scenarioId) ?? scenarier[0];

  async function gjorOm() {
    setJobber(true);
    setFeil("");
    try {
      // Scenariet som faktisk vises. Valget i state kan peke på et scenario som er slettet siden.
      const resultat = await gjorOmTilEiendomAction(kandidatId, { scenarioId: valgt.id, type });
      if (resultat.ok) {
        router.push(`/admin/boliger/${resultat.eiendomId}`);
        return;
      }
      setFeil(resultat.feilmelding);
    } catch {
      setFeil(UVENTET);
    }
    setJobber(false);
  }

  return (
    <span className="inline-flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={() => setAapen(true)}
        disabled={!harKjopesum || !valgt || aapen}
        aria-describedby={!harKjopesum ? "gjorom-hjelp" : undefined}
        className="px-3 py-1.5 bg-[var(--primary)] text-white rounded-md text-sm font-medium hover:opacity-90 transition-opacity disabled:opacity-50"
      >
        Gjør om til eiendom
      </button>
      {!harKjopesum && (
        <span id="gjorom-hjelp" className="text-xs text-[var(--muted)] max-w-64 text-right">{MANGLER_KJOPESUM_HJELP}</span>
      )}

      {aapen && valgt && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Bekreft omgjøring til eiendom"
          className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/50 p-4 sm:p-10"
        >
        <section className="w-full max-w-md text-left bg-[var(--card)] rounded-xl border border-[var(--border)] p-5 space-y-4 shadow-xl">
          <h2 className="font-semibold text-[var(--foreground)]">Gjør om til eiendom</h2>

          <div className="space-y-1">
            <label htmlFor="gjorom-scenario" className="text-sm text-[var(--foreground)]">Scenario som følger med</label>
            <select
              id="gjorom-scenario"
              value={scenarioId}
              onChange={(e) => setScenarioId(Number(e.target.value))}
              disabled={jobber}
              className="w-full px-2 py-1.5 border border-[var(--border)] rounded-md text-sm bg-[var(--card)] text-[var(--foreground)]"
            >
              {scenarier.map((s) => (
                <option key={s.id} value={s.id}>{s.navn}</option>
              ))}
            </select>
          </div>

          <fieldset className="space-y-1" disabled={jobber}>
            <legend className="text-sm text-[var(--foreground)]">Hva skal eiendommen brukes til?</legend>
            {([["leie", "Leie ut"], ["salg", "Selge"]] as const).map(([verdi, tekst]) => (
              <label key={verdi} className="flex items-center gap-2 text-sm text-[var(--foreground)]">
                <input type="radio" name="gjorom-type" value={verdi} checked={type === verdi} onChange={() => setType(verdi)} />
                {tekst}
              </label>
            ))}
          </fieldset>

          <div className="text-sm text-[var(--foreground)]">
            <p className="font-medium mb-1">Dette opprettes</p>
            <ul className="list-disc pl-5 space-y-0.5 text-[var(--muted)]">
              <li>Eiendom med kjøpesum {formatHeleKr(kjopesum)}</li>
              <li>{valgt.kalkyle.laan > 0 ? `Boliglån på ${formatHeleKr(valgt.kalkyle.laan)}` : "Ingen lån"}</li>
              <li>
                {valgt.utenOppussing || valgt.poster.length === 0 ? (
                  "Ingen delprosjekter: scenariet er uten oppussing"
                ) : (
                  <>
                    {valgt.poster.length} {valgt.poster.length === 1 ? "delprosjekt" : "delprosjekter"} med budsjett
                    {" "}(ramme {formatHeleKr(Math.round(valgt.kalkyle.oppussing))})
                  </>
                )}
              </li>
              <li>Faste kostnader{type === "leie" && !valgt.leieGjettet ? " og leieinntekt" : ""} i økonomien</li>
            </ul>
            <dl className="mt-3 space-y-0.5">
              <Tall label="Leie per måned" verdi={valgt.leieMnd} gjettet={valgt.leieGjettet} />
              <Tall label="Verdi etter oppussing" verdi={valgt.verdiEtter} gjettet={valgt.verdiEtterGjettet} />
            </dl>
            {(valgt.leieGjettet || valgt.verdiEtterGjettet) && (
              <p className="text-xs text-[var(--muted)] mt-1">
                Gjettede tall føres ikke over. Sett dem i scenariet først hvis de skal følge med.
              </p>
            )}
            <p className="text-xs text-[var(--muted)] mt-2">
              Eiendomssiden regner yield av kjøpesum og førte utgifter, uten omkostninger, ledighet og vedlikehold, så tallet der blir høyere enn her.
            </p>
            <p className="text-xs text-[var(--muted)] mt-2">
              Eiendommen blir ikke synlig for publikum. Kandidaten settes til «Kjøpt» og kan ikke gjøres om på nytt.
            </p>
          </div>

          {feil && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{feil}</p>}

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void gjorOm()}
              disabled={jobber}
              className="px-3 py-1.5 bg-[var(--primary)] text-white rounded-md text-sm font-medium hover:opacity-90 disabled:opacity-50"
            >
              {jobber ? "Oppretter …" : "Bekreft og opprett"}
            </button>
            <button
              type="button"
              onClick={() => { setAapen(false); setFeil(""); }}
              disabled={jobber}
              className="px-3 py-1.5 border border-[var(--border)] rounded-md text-sm text-[var(--foreground)] hover:bg-[var(--card)] disabled:opacity-50"
            >
              Avbryt
            </button>
          </div>
        </section>
        </div>
      )}
    </span>
  );
}

function Tall({ label, verdi, gjettet }: { label: string; verdi: number; gjettet: boolean }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-[var(--muted)]">{label}</dt>
      <dd className={`tabular-nums text-[var(--foreground)] ${gjettet ? "italic" : ""}`}>
        {formatHeleKr(verdi)}
        {gjettet && <span className="ml-1.5 text-xs text-[var(--muted)]">gjettet</span>}
      </dd>
    </div>
  );
}
