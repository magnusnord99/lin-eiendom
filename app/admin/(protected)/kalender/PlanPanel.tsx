import Link from "next/link";
import BoligLenke from "@/components/admin/BoligLenke";
import { gjenstaendeTimer } from "@/lib/oppgave";
import { formaterTimer, type Fordeling, type Oppsummering, type PersonSerie } from "@/lib/kalenderplan";
import PlanGrafer from "./PlanGrafer";
import type { Periode } from "@/lib/kalenderstriper";
import { formaterDatoNorsk, type KalenderOppgave } from "./kalenderTyper";

// Reglene `lib/kalenderplan.ts` regner etter, i klartekst. Endres de der, må de endres her.
const REGNEREGLER = [
  "Timene som er igjen fordeles jevnt på dagene fra i dag til ferdigdato, helger medregnet.",
  "Timer igjen er estimatet minus den andelen som er meldt ferdig (prosent ferdig). Førte timer trekkes ikke fra.",
  "Timene deles likt mellom de ansvarlige.",
  "Ledig hele dagen regnes som 8 timer. Ledig med klokkeslett gir timene mellom klokkeslettene.",
  "Ikke ledig med klokkeslett gir 8 timer minus de timene.",
  "Dager uten markering har ukjent kapasitet og gir ingen dom.",
  "Kapasitet og differanse regnes bare fra i dag, og bare på dager med markering.",
  "Oppgaver uten både start og ferdigdato fordeles ikke.",
  "Dager en oppgave er på pause får ingen timer. Er alle dagene som gjenstår på pause, fordeles den ikke.",
  "Oppgaver et eksternt firma gjør vises i kalenderen, men har ingen timer og teller ikke på noen av dere.",
];

const IKKE_FORDELT_TEKST: Record<Exclude<Fordeling["type"], "fordelt">, string> = {
  uten_estimat: "Mangler estimat.",
  uten_periode: "Mangler start eller ferdigdato.",
  forfalt: "Over ferdigdato.",
  pauset: "På pause.",
  ekstern: "Gjøres av et eksternt firma.",
};

const antallOppgaver = (antall: number) => (antall === 1 ? "1 oppgave" : `${antall} oppgaver`);

function Nokkeltall({ navn, verdi }: { navn: string; verdi: string }) {
  return (
    <div className="rounded-lg border border-[var(--border)] px-4 py-3">
      <p className="text-xs text-[var(--muted)]">{navn}</p>
      <p className="text-lg font-semibold text-[var(--foreground)]">{verdi}</p>
    </div>
  );
}

export type ValgtOppgave = { oppgave: KalenderOppgave; periode: Periode; fordeling: Fordeling };

// Tallene i planleggingsmodus: oppsummering for perioden, per person, det som ikke er
// med i regnestykket, og detaljer for oppgaven som er valgt i kalenderen.
export default function PlanPanel({
  periodeNavn,
  oppsummering,
  serier,
  iDag,
  navn,
  valgt,
  onLukkValgt,
}: {
  periodeNavn: string;
  oppsummering: Oppsummering;
  serier: PersonSerie[];
  iDag: string;
  navn: Map<number, string>;
  valgt: ValgtOppgave | null;
  onLukkValgt: () => void;
}) {
  const { utenfor } = oppsummering;
  const utenforLinjer = [
    utenfor.ekstern.antall > 0 ? `${antallOppgaver(utenfor.ekstern.antall)} gjøres av eksterne firma` : null,
    utenfor.utenEstimat.antall > 0 ? `${antallOppgaver(utenfor.utenEstimat.antall)} uten estimat` : null,
    utenfor.utenPeriode.antall > 0
      ? `${antallOppgaver(utenfor.utenPeriode.antall)} uten både start og ferdig (${formaterTimer(utenfor.utenPeriode.timer)})`
      : null,
    utenfor.forfalt.antall > 0 ? `${antallOppgaver(utenfor.forfalt.antall)} over ferdigdato (${formaterTimer(utenfor.forfalt.timer)})` : null,
    utenfor.pauset.antall > 0 ? `${antallOppgaver(utenfor.pauset.antall)} på pause (${formaterTimer(utenfor.pauset.timer)})` : null,
  ].filter((linje): linje is string => linje != null);

  const celle = "px-3 py-2 text-right whitespace-nowrap";

  return (
    <div className="@container bg-[var(--card)] rounded-xl border border-[var(--border)] p-6 space-y-6">
      <h2 className="font-semibold text-[var(--foreground)]">Planlegging: {periodeNavn}</h2>

      {valgt && (
        <div className="rounded-lg border border-[var(--primary)] p-4 space-y-2">
          <div className="flex items-start justify-between gap-3">
            <div>
              <Link
                href={`/admin/boliger/${valgt.oppgave.eiendomId}/oppgaver`}
                className="font-medium text-[var(--foreground)] hover:text-[var(--primary-text)]"
              >
                {valgt.oppgave.tittel}
              </Link>
              <p className="text-sm text-[var(--muted)]">
                <BoligLenke id={valgt.oppgave.eiendomId} tittel={valgt.oppgave.eiendomTittel} /> · {formaterDatoNorsk(valgt.periode.fra)} til {formaterDatoNorsk(valgt.periode.til)}
                {valgt.oppgave.ansvarlige.length > 0 ? ` · ${valgt.oppgave.ansvarlige.map((a) => a.navn).join(", ")}` : " · Ingen ansvarlig"}
              </p>
            </div>
            <button type="button" onClick={onLukkValgt} className="text-sm text-[var(--muted)] hover:text-[var(--foreground)] shrink-0">
              Lukk ✕
            </button>
          </div>
          {valgt.fordeling.type === "fordelt" ? (
            <div className="grid grid-cols-2 @2xl:grid-cols-4 gap-3">
              <Nokkeltall
                navn={valgt.oppgave.prosentFerdig > 0 ? `Igjen (${valgt.oppgave.prosentFerdig} % ferdig)` : "Estimert"}
                verdi={formaterTimer(gjenstaendeTimer(valgt.oppgave) ?? 0)}
              />
              <Nokkeltall navn="Dager igjen" verdi={String(valgt.fordeling.dager.length)} />
              <Nokkeltall navn="Snitt per dag" verdi={formaterTimer(valgt.fordeling.timerPerDag)} />
              <Nokkeltall navn="Per person per dag" verdi={formaterTimer(valgt.fordeling.timerPerPersonPerDag)} />
            </div>
          ) : (
            <p className="text-sm text-[var(--foreground)]">
              {valgt.oppgave.estimerteTimer != null
                ? valgt.oppgave.prosentFerdig > 0
                  ? `${formaterTimer(gjenstaendeTimer(valgt.oppgave) ?? 0)} igjen av ${formaterTimer(valgt.oppgave.estimerteTimer)}. `
                  : `Estimert ${formaterTimer(valgt.oppgave.estimerteTimer)}. `
                : ""}
              Fordeles ikke på dager: {IKKE_FORDELT_TEKST[valgt.fordeling.type]}
            </p>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 @md:grid-cols-3 gap-3">
        <Nokkeltall navn="Planlagt" verdi={formaterTimer(oppsummering.timer)} />
        <Nokkeltall navn="Dager med arbeid" verdi={String(oppsummering.arbeidsdager)} />
        <Nokkeltall
          navn="Snitt per arbeidsdag"
          verdi={oppsummering.snittPerArbeidsdag == null ? "–" : formaterTimer(oppsummering.snittPerArbeidsdag)}
        />
      </div>

      <PlanGrafer serier={serier} oppsummering={oppsummering} navn={navn} iDag={iDag} />

      {(oppsummering.personer.length > 0 || oppsummering.ikkeTildelt > 0) && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-[var(--muted)] border-b border-[var(--border)]">
                <th className="px-3 py-2 text-left font-medium">Person</th>
                <th className={`${celle} font-medium`}>Planlagt</th>
                <th className={`${celle} font-medium`}>Ledige dager</th>
                <th className={`${celle} font-medium`}>Kapasitet</th>
                <th className={`${celle} font-medium`}>Snitt per ledig dag</th>
                <th className={`${celle} font-medium`}>Differanse</th>
                <th className={`${celle} font-medium`}>På dager uten markering</th>
                <th className={`${celle} font-medium`}>Overbookede dager</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)] text-[var(--foreground)]">
              {oppsummering.personer.map((p) => (
                <tr key={p.brukerId}>
                  <td className="px-3 py-2 font-medium">{navn.get(p.brukerId) ?? `Bruker ${p.brukerId}`}</td>
                  <td className={celle}>{formaterTimer(p.planlagt)}</td>
                  <td className={celle}>{p.ledigeDager}</td>
                  <td className={celle}>{formaterTimer(p.kapasitet)}</td>
                  <td className={celle}>{p.snittPerLedigDag == null ? "–" : formaterTimer(p.snittPerLedigDag)}</td>
                  <td className={`${celle} ${p.differanse < -1e-9 ? "text-red-700 dark:text-red-300 font-semibold" : ""}`}>
                    {formaterTimer(p.differanse)}
                  </td>
                  <td className={celle}>{formaterTimer(p.paaDagerUtenMarkering)}</td>
                  <td className={`${celle} ${p.overbookedeDager > 0 ? "text-red-700 dark:text-red-300 font-semibold" : ""}`}>
                    {p.overbookedeDager}
                  </td>
                </tr>
              ))}
              {oppsummering.ikkeTildelt > 0 && (
                <tr>
                  <td className="px-3 py-2 font-medium">Ikke tildelt</td>
                  <td className={celle}>{formaterTimer(oppsummering.ikkeTildelt)}</td>
                  <td colSpan={6} />
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {utenforLinjer.length > 0 && (
        <div>
          <h3 className="text-sm font-semibold text-[var(--foreground)] mb-1">Ikke med i regnestykket</h3>
          <ul className="text-sm text-[var(--muted)] list-disc pl-5">
            {utenforLinjer.map((linje) => (
              <li key={linje}>{linje}</li>
            ))}
          </ul>
        </div>
      )}

      <details className="text-sm text-[var(--muted)]">
        <summary className="cursor-pointer text-[var(--foreground)]">Slik regnes det</summary>
        <ul className="mt-2 list-disc pl-5 space-y-1">
          {REGNEREGLER.map((regel) => (
            <li key={regel}>{regel}</li>
          ))}
        </ul>
      </details>
    </div>
  );
}
