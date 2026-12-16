import { formaterTimer, IKKE_TILDELT, type Oppsummering, type PersonSerie } from "@/lib/kalenderplan";
import { formaterDagManed } from "./kalenderTyper";

// Farger: én farge for planlagte timer, og statusfargen «kritisk» for dager over
// kapasitet (alltid sammen med et utropstegn, aldri farge alene). Begge er sjekket
// mot lys og mørk flate for kontrast og fargeblindhet.
const PLANLAGT = "bg-[#4A90D9] dark:bg-[#5BA0E6]";
const OVER = "bg-[#dc3c3d]";

const UKEDAG = ["Søn", "Man", "Tir", "Ons", "Tor", "Fre", "Lør"];

function ukedag(iso: string): string {
  const [aar, maaned, dag] = iso.split("-").map(Number);
  return UKEDAG[new Date(Date.UTC(aar, maaned - 1, dag)).getUTCDay()];
}

function dagTekst(dag: PersonSerie["dager"][number], harKapasitet: boolean): string {
  const kapasitet = !harKapasitet
    ? ""
    : dag.kapasitet == null
      ? ", ukjent kapasitet"
      : `, kapasitet ${formaterTimer(dag.kapasitet)}${dag.overbooket ? " (over kapasitet)" : ""}`;
  return `${ukedag(dag.dato)} ${formaterDagManed(dag.dato)}: ${formaterTimer(dag.planlagt)} planlagt${kapasitet}`;
}

const prosent = (verdi: number, maks: number) => `${Math.min(100, (verdi / maks) * 100)}%`;

// Grafene i planleggingsmodus: timer per dag for hver person (samme skala for alle,
// så radene kan sammenlignes), og planlagt mot kapasitet for perioden.
export default function PlanGrafer({
  serier,
  oppsummering,
  navn,
  iDag,
}: {
  serier: PersonSerie[];
  oppsummering: Oppsummering;
  navn: Map<number, string>;
  iDag: string;
}) {
  const synlige = serier.filter((s) => s.dager.some((d) => d.planlagt > 0 || d.kapasitet != null));
  if (synlige.length === 0) return null;

  const maks = Math.max(1, ...synlige.flatMap((s) => s.dager.flatMap((d) => [d.planlagt, d.kapasitet ?? 0])));
  const datoer = synlige[0].dager.map((d) => d.dato);
  const kolonner = { gridTemplateColumns: `repeat(${datoer.length}, minmax(0, 1fr))` };
  // I månedsvisning er det for trangt til å skrive alle datoene: vis mandagene.
  const visDato = (dato: string) => datoer.length <= 14 || ukedag(dato) === "Man";
  const personNavn = (brukerId: number) => (brukerId === IKKE_TILDELT ? "Ikke tildelt" : (navn.get(brukerId) ?? `Bruker ${brukerId}`));

  const medKapasitet = oppsummering.personer.filter((p) => p.kapasitet > 0 || p.kapasitet - p.differanse > 0);
  const maksSum = Math.max(1, ...medKapasitet.flatMap((p) => [p.kapasitet, p.kapasitet - p.differanse]));

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h3 className="text-sm font-semibold text-[var(--foreground)]">Timer per dag</h3>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[var(--muted)]">
            <span className="flex items-center gap-1.5">
              <span className={`inline-block w-3 h-2.5 rounded-sm ${PLANLAGT}`} /> Planlagt
            </span>
            <span className="flex items-center gap-1.5">
              <span className={`inline-block w-3 h-2.5 rounded-sm ${OVER}`} /> ! Over kapasitet
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block w-3 h-0.5 bg-[var(--foreground)]" /> Kapasitet
            </span>
            <span>Høyeste søyle: {formaterTimer(maks)}</span>
          </div>
        </div>

        {synlige.map((serie) => (
          <div key={serie.brukerId} className="grid grid-cols-[6rem_minmax(0,1fr)] items-end gap-3">
            <span className="text-sm text-[var(--foreground)] truncate pb-0.5">{personNavn(serie.brukerId)}</span>
            <div className="grid gap-0.5 h-16 border-b border-[var(--border)]" style={kolonner}>
              {serie.dager.map((dag, i) => (
                <div
                  key={dag.dato}
                  data-graf-dag={dag.dato}
                  title={dagTekst(dag, serie.brukerId !== IKKE_TILDELT)}
                  className={`relative h-full flex items-end ${dag.dato === iDag ? "bg-[var(--surface)]" : ""}`}
                >
                  {dag.planlagt > 0 && (
                    <div
                      className={`voks-hoyde relative w-full rounded-t ${dag.overbooket ? OVER : PLANLAGT}`}
                      style={{ height: prosent(dag.planlagt, maks), minHeight: 2, animationDelay: `${Math.min(i * 15, 450)}ms` }}
                    >
                      {dag.overbooket && (
                        <span className="absolute -top-3.5 inset-x-0 text-center text-[10px] leading-none font-bold text-[var(--foreground)]">!</span>
                      )}
                    </div>
                  )}
                  {dag.kapasitet != null && (
                    <span
                      data-graf-kapasitet
                      className="tone-inn absolute inset-x-0 h-0.5 bg-[var(--foreground)]"
                      style={{ bottom: prosent(dag.kapasitet, maks) }}
                    />
                  )}
                </div>
              ))}
            </div>
          </div>
        ))}

        <div className="grid grid-cols-[6rem_minmax(0,1fr)] gap-3">
          <span />
          <div className="grid gap-0.5 text-[10px] text-[var(--muted)]" style={kolonner}>
            {datoer.map((dato) => (
              <span key={dato} className={`text-center whitespace-nowrap ${dato === iDag ? "font-bold text-[var(--foreground)]" : ""}`}>
                {visDato(dato) ? Number(dato.slice(8, 10)) : ""}
              </span>
            ))}
          </div>
        </div>
      </div>

      {medKapasitet.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-[var(--foreground)]">Planlagt mot kapasitet</h3>
          <p className="text-xs text-[var(--muted)]">Bare dager med markering, fra i dag. Streken viser kapasiteten.</p>
          {medKapasitet.map((p) => {
            const planlagt = p.kapasitet - p.differanse;
            const over = p.differanse < -1e-9;
            return (
              <div key={p.brukerId} className="grid grid-cols-[6rem_minmax(0,1fr)_8rem] items-center gap-3">
                <span className="text-sm text-[var(--foreground)] truncate">{personNavn(p.brukerId)}</span>
                <div className="relative h-3 rounded-r bg-[var(--surface)]" title={`${formaterTimer(planlagt)} planlagt av ${formaterTimer(p.kapasitet)} kapasitet`}>
                  <div className={`voks-bredde h-full rounded-r ${over ? OVER : PLANLAGT}`} style={{ width: prosent(planlagt, maksSum) }} />
                  <span className="tone-inn absolute -inset-y-1 w-0.5 bg-[var(--foreground)]" style={{ left: prosent(p.kapasitet, maksSum) }} />
                </div>
                <span className="text-xs text-[var(--foreground)] text-right whitespace-nowrap">
                  {over ? "! " : ""}
                  {formaterTimer(planlagt)} av {formaterTimer(p.kapasitet)}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
