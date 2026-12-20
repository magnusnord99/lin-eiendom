import { dagerMellom } from "./kalenderstriper";
import { gjenstaendeTimer } from "./oppgave";

// Regning for kalenderens planleggingsmodus: hvor mange timer som ligger på hver
// dag og person, holdt opp mot hvem som er ledig. Reglene står i klartekst i
// planleggingspanelet («Slik regnes det»), så de må endres begge steder.

// Timer i en dag når noen er ledig uten klokkeslett.
export const STANDARD_DAGSTIMER = 8;
// «Person» for timer på oppgaver uten ansvarlig.
export const IKKE_TILDELT = 0;

export type PlanOppgave = {
  id: number;
  tittel: string;
  start: string | null;
  frist: string | null;
  estimerteTimer: number | null;
  // Hvor mange prosent som er gjort. Utelatt betyr 0.
  prosentFerdig?: number;
  ansvarligIder: number[];
  // På pause, og dagen den tas opp igjen (null = uten dato). Utelatt betyr ikke på pause.
  pauset?: boolean;
  pauseTil?: string | null;
  // Dagen pausen starter (null = fra begynnelsen).
  pauseFra?: string | null;
  // Gjøres av et eksternt firma. Teller ikke i timene.
  ekstern?: boolean;
};

export type PlanTilg = {
  brukerId: number;
  dato: string;
  status: "ledig" | "ikke_ledig";
  fraKl: string | null;
  tilKl: string | null;
};

export type Fordeling =
  | { type: "fordelt"; dager: string[]; timerPerDag: number; personer: number[]; timerPerPersonPerDag: number }
  | { type: "uten_estimat" | "uten_periode" | "forfalt" | "pauset" | "ekstern" };

// Timene som er igjen fordeles jevnt på dagene som gjenstår (fra i dag eller start, til
// ferdig), helger medregnet, og likt mellom de ansvarlige. Dager oppgaven er på
// pause får ingen timer. Dekker pausen alle dagene som gjenstår, fordeles den ikke.
// Oppgaver et eksternt firma gjør fordeles aldri: de tar ikke av vår tid.
export function fordelTimer(oppgave: PlanOppgave, iDag: string): Fordeling {
  if (oppgave.ekstern) return { type: "ekstern" };
  if (oppgave.estimerteTimer == null) return { type: "uten_estimat" };
  if (!oppgave.start || !oppgave.frist) return { type: "uten_periode" };
  if (oppgave.frist < iDag) return { type: "forfalt" };

  const fra = oppgave.start > iDag ? oppgave.start : iDag;
  const { pauseFra, pauseTil } = oppgave;
  const dager = dagerMellom(fra, oppgave.frist).filter(
    (dato) => !(oppgave.pauset && (pauseFra == null || dato >= pauseFra) && (pauseTil == null || dato < pauseTil))
  );
  if (dager.length === 0) return { type: "pauset" };
  const unike = [...new Set(oppgave.ansvarligIder)].sort((a, b) => a - b);
  const personer = unike.length > 0 ? unike : [IKKE_TILDELT];
  const timerPerDag = (gjenstaendeTimer(oppgave) ?? 0) / dager.length;
  return { type: "fordelt", dager, timerPerDag, personer, timerPerPersonPerDag: timerPerDag / personer.length };
}

function timerMellom(fraKl: string, tilKl: string): number {
  const [fraT, fraM] = fraKl.split(":").map(Number);
  const [tilT, tilM] = tilKl.split(":").map(Number);
  return (tilT * 60 + tilM - (fraT * 60 + fraM)) / 60;
}

// Timer en person kan jobbe en dag. `null` betyr ukjent (ingen markering).
export function kapasitetTimer(rad: PlanTilg | undefined): number | null {
  if (!rad) return null;
  const intervall = rad.fraKl && rad.tilKl ? timerMellom(rad.fraKl, rad.tilKl) : null;
  if (rad.status === "ledig") return intervall ?? STANDARD_DAGSTIMER;
  return intervall == null ? 0 : Math.max(0, STANDARD_DAGSTIMER - intervall);
}

export type PersonDag = {
  brukerId: number;
  planlagt: number;
  kapasitet: number | null;
  overbooket: boolean;
  oppgaver: Array<{ id: number; tittel: string; timer: number }>;
};
export type DagPlan = { dato: string; timer: number; overbooket: boolean; personer: PersonDag[] };

const tilgNokkel = (brukerId: number, dato: string) => `${brukerId}|${dato}`;

function tilgOppslag(tilg: PlanTilg[]): Map<string, PlanTilg> {
  return new Map(tilg.map((rad) => [tilgNokkel(rad.brukerId, rad.dato), rad]));
}

// Én plan per dato i `datoer`. Bare personer med timer den dagen er med.
export function byggDagPlaner(oppgaver: PlanOppgave[], tilg: PlanTilg[], datoer: string[], iDag: string): Map<string, DagPlan> {
  const oppslag = tilgOppslag(tilg);
  const perDag = new Map<string, Map<number, PersonDag>>(datoer.map((dato) => [dato, new Map()]));

  for (const oppgave of oppgaver) {
    const fordeling = fordelTimer(oppgave, iDag);
    if (fordeling.type !== "fordelt") continue;
    for (const dato of fordeling.dager) {
      const personer = perDag.get(dato);
      if (!personer) continue;
      for (const brukerId of fordeling.personer) {
        let person = personer.get(brukerId);
        if (!person) {
          const kapasitet = brukerId === IKKE_TILDELT ? null : kapasitetTimer(oppslag.get(tilgNokkel(brukerId, dato)));
          person = { brukerId, planlagt: 0, kapasitet, overbooket: false, oppgaver: [] };
          personer.set(brukerId, person);
        }
        person.planlagt += fordeling.timerPerPersonPerDag;
        person.oppgaver.push({ id: oppgave.id, tittel: oppgave.tittel, timer: fordeling.timerPerPersonPerDag });
      }
    }
  }

  const planer = new Map<string, DagPlan>();
  for (const dato of datoer) {
    const personer = [...(perDag.get(dato)?.values() ?? [])].sort((a, b) => a.brukerId - b.brukerId);
    for (const person of personer) person.overbooket = person.kapasitet != null && person.planlagt > person.kapasitet + 1e-9;
    planer.set(dato, {
      dato,
      timer: personer.reduce((sum, p) => sum + p.planlagt, 0),
      overbooket: personer.some((p) => p.overbooket),
      personer,
    });
  }
  return planer;
}

export type PersonSum = {
  brukerId: number;
  planlagt: number;
  ledigeDager: number;
  kapasitet: number;
  // Planlagt på dager med kjent kapasitet, delt på ledige dager.
  snittPerLedigDag: number | null;
  // Kapasitet minus planlagt, bare på dager med kjent kapasitet.
  differanse: number;
  paaDagerUtenMarkering: number;
  overbookedeDager: number;
};

export type Oppsummering = {
  timer: number;
  arbeidsdager: number;
  snittPerArbeidsdag: number | null;
  ikkeTildelt: number;
  personer: PersonSum[];
  utenfor: {
    utenEstimat: { antall: number };
    utenPeriode: { antall: number; timer: number };
    forfalt: { antall: number; timer: number };
    pauset: { antall: number; timer: number };
    ekstern: { antall: number };
  };
};

export function oppsummer(oppgaver: PlanOppgave[], tilg: PlanTilg[], datoer: string[], iDag: string): Oppsummering {
  const planer = byggDagPlaner(oppgaver, tilg, datoer, iDag);
  const iPerioden = new Set(datoer);

  const personer = new Map<number, PersonSum & { planlagtKjent: number }>();
  const hent = (brukerId: number) => {
    let person = personer.get(brukerId);
    if (!person) {
      person = { brukerId, planlagt: 0, ledigeDager: 0, kapasitet: 0, snittPerLedigDag: null, differanse: 0, paaDagerUtenMarkering: 0, overbookedeDager: 0, planlagtKjent: 0 };
      personer.set(brukerId, person);
    }
    return person;
  };

  for (const rad of tilg) {
    // Timene fordeles bare fra i dag, så kapasitet på passerte dager teller ikke.
    if (!iPerioden.has(rad.dato) || rad.dato < iDag) continue;
    const person = hent(rad.brukerId);
    if (rad.status === "ledig") person.ledigeDager += 1;
    person.kapasitet += kapasitetTimer(rad) ?? 0;
  }

  let timer = 0;
  let arbeidsdager = 0;
  let ikkeTildelt = 0;
  for (const plan of planer.values()) {
    timer += plan.timer;
    if (plan.timer > 0) arbeidsdager += 1;
    for (const dag of plan.personer) {
      if (dag.brukerId === IKKE_TILDELT) {
        ikkeTildelt += dag.planlagt;
        continue;
      }
      const person = hent(dag.brukerId);
      person.planlagt += dag.planlagt;
      if (dag.kapasitet == null) person.paaDagerUtenMarkering += dag.planlagt;
      else person.planlagtKjent += dag.planlagt;
      if (dag.overbooket) person.overbookedeDager += 1;
    }
  }

  return {
    timer,
    arbeidsdager,
    snittPerArbeidsdag: arbeidsdager > 0 ? timer / arbeidsdager : null,
    ikkeTildelt,
    personer: [...personer.values()]
      .sort((a, b) => a.brukerId - b.brukerId)
      .map(({ planlagtKjent, ...person }) => ({
        ...person,
        differanse: person.kapasitet - planlagtKjent,
        snittPerLedigDag: person.ledigeDager > 0 ? planlagtKjent / person.ledigeDager : null,
      })),
    utenfor: tellUtenfor(oppgaver, iDag),
  };
}

// Oppgavene som ikke fordeles på dager, og hvorfor. Gjelder alle oppgavene som sendes
// inn, uansett hvilken periode som vises.
export function tellUtenfor(oppgaver: PlanOppgave[], iDag: string): Oppsummering["utenfor"] {
  const utenfor = {
    utenEstimat: { antall: 0 },
    utenPeriode: { antall: 0, timer: 0 },
    forfalt: { antall: 0, timer: 0 },
    pauset: { antall: 0, timer: 0 },
    ekstern: { antall: 0 },
  };
  for (const oppgave of oppgaver) {
    const type = fordelTimer(oppgave, iDag).type;
    if (type === "ekstern") utenfor.ekstern.antall += 1;
    else if (type === "uten_estimat") utenfor.utenEstimat.antall += 1;
    else if (type !== "fordelt") {
      const gruppe = type === "uten_periode" ? utenfor.utenPeriode : type === "forfalt" ? utenfor.forfalt : utenfor.pauset;
      gruppe.antall += 1;
      gruppe.timer += gjenstaendeTimer(oppgave) ?? 0;
    }
  }
  return utenfor;
}

// «12,5 t», «8 t»: norsk komma og høyst én desimal.
export function formaterTimer(timer: number): string {
  const avrundet = Math.round(timer * 10) / 10;
  return `${String(avrundet).replace(".", ",")} t`;
}

export type PersonSerie = {
  brukerId: number;
  dager: Array<{
    dato: string;
    planlagt: number;
    kapasitet: number | null;
    overbooket: boolean;
    // Oppgavene timene kommer fra, størst først.
    oppgaver: Array<{ id: number; tittel: string; timer: number }>;
  }>;
};

// Til grafene: for hver person som har timer eller markering i perioden, planlagte
// timer og kapasitet dag for dag (også dager uten timer). «Ikke tildelt» kommer sist.
export function byggPersonSerier(oppgaver: PlanOppgave[], tilg: PlanTilg[], datoer: string[], iDag: string): PersonSerie[] {
  const planer = byggDagPlaner(oppgaver, tilg, datoer, iDag);
  const oppslag = tilgOppslag(tilg);
  const iPerioden = new Set(datoer);

  const ider = new Set<number>();
  for (const rad of tilg) if (iPerioden.has(rad.dato)) ider.add(rad.brukerId);
  for (const plan of planer.values()) for (const person of plan.personer) ider.add(person.brukerId);

  return [...ider]
    .sort((a, b) => Number(a === IKKE_TILDELT) - Number(b === IKKE_TILDELT) || a - b)
    .map((brukerId) => ({
      brukerId,
      dager: datoer.map((dato) => {
        const person = planer.get(dato)?.personer.find((p) => p.brukerId === brukerId);
        const kapasitet = brukerId === IKKE_TILDELT ? null : kapasitetTimer(oppslag.get(tilgNokkel(brukerId, dato)));
        const oppgaver = [...(person?.oppgaver ?? [])].sort((a, b) => b.timer - a.timer || a.id - b.id);
        return { dato, planlagt: person?.planlagt ?? 0, kapasitet, overbooket: person?.overbooket ?? false, oppgaver };
      }),
    }));
}
