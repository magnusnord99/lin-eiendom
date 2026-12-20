import type { PrismaClient } from "@/app/generated/prisma/client";
import { beregnDriftskonto, beregnEierandeler } from "./kapitalinnskudd";
import { beregnArbeidstimerAndeler, beregnProsjektresultat, hentResultatgrunnlag, type Prosjektresultat } from "./fortjeneste";
import { hentBudsjettForEiendom, planlagtKostnad } from "./budsjett";
import { rundTilOre } from "./penger";

const DAG_MS = 24 * 60 * 60 * 1000;
export const BURNUP_PERIODE_DAGER = 14;
const BURNUP_MAKS_PERIODER = 156; // seks år med 14-dagersperioder

export type BurnupPunkt = {
  // Periodens siste dag (UTC-midnatt), ISO yyyy-mm-dd.
  dato: string;
  planlagtUtgift: number;
  planlagteTimer: number;
  // null for perioder som ikke er påbegynt ennå.
  faktiskUtgift: number | null;
  faktiskeTimer: number | null;
};

function isoDato(dato: Date): string {
  return dato.toISOString().slice(0, 10);
}

// Burn-up: planlagt forbruk fordelt jevnt over prosjektperioden mot faktisk,
// akkumulert forbruk, i 14-dagersperioder fra prosjektstart. Tilsvarer arket
// «BurnUp data». Periodene fortsetter forbi planlagt ferdigdato så lenge det
// finnes forbruk eller dagens dato ligger etter den, med planen flat på totalen,
// slik at en overskridelse i tid blir synlig.
export function byggBurnup(input: {
  start: Date;
  planlagtFerdig: Date;
  planlagtUtgift: number;
  planlagteTimer: number;
  utgifter: Array<{ dato: Date; belop: number }>;
  timer: Array<{ dato: Date; antallTimer: number }>;
  naa: Date;
}): BurnupPunkt[] {
  const startMs = input.start.getTime();
  const periodeMs = BURNUP_PERIODE_DAGER * DAG_MS;
  const planlagtePerioder = Math.max(1, Math.ceil((input.planlagtFerdig.getTime() - startMs) / periodeMs));

  const sisteDataMs = Math.max(
    startMs,
    ...input.utgifter.map((u) => u.dato.getTime()),
    ...input.timer.map((t) => t.dato.getTime())
  );
  // Vis frem til det seneste av plan, siste registrering og i dag.
  const sisteMs = Math.max(input.planlagtFerdig.getTime(), sisteDataMs, input.naa.getTime());
  const antallPerioder = Math.min(
    BURNUP_MAKS_PERIODER,
    Math.max(planlagtePerioder, Math.ceil((sisteMs - startMs) / periodeMs))
  );

  const utgifter = [...input.utgifter].sort((a, b) => a.dato.getTime() - b.dato.getTime());
  const timer = [...input.timer].sort((a, b) => a.dato.getTime() - b.dato.getTime());

  const punkter: BurnupPunkt[] = [];
  let utgiftIndeks = 0;
  let timerIndeks = 0;
  let sumUtgift = 0;
  let sumTimer = 0;

  for (let periode = 1; periode <= antallPerioder; periode++) {
    const sluttMs = startMs + periode * periodeMs;
    const forrigeSluttMs = sluttMs - periodeMs;

    while (utgiftIndeks < utgifter.length && utgifter[utgiftIndeks].dato.getTime() <= sluttMs) {
      sumUtgift += utgifter[utgiftIndeks].belop;
      utgiftIndeks++;
    }
    while (timerIndeks < timer.length && timer[timerIndeks].dato.getTime() <= sluttMs) {
      sumTimer += timer[timerIndeks].antallTimer;
      timerIndeks++;
    }

    const andelAvPlan = Math.min(1, periode / planlagtePerioder);
    // En periode er påbegynt når dagens dato ligger etter forrige periodeslutt.
    const paabegynt = input.naa.getTime() > forrigeSluttMs;

    punkter.push({
      dato: isoDato(new Date(sluttMs)),
      planlagtUtgift: rundTilOre(input.planlagtUtgift * andelAvPlan),
      planlagteTimer: Math.round(input.planlagteTimer * andelAvPlan * 100) / 100,
      faktiskUtgift: paabegynt ? rundTilOre(sumUtgift) : null,
      faktiskeTimer: paabegynt ? sumTimer : null,
    });
  }

  return punkter;
}

export type Prosjektoversikt = {
  kjopesum: number | null;
  salgssum: number | null;
  forventetSalgspris: number | null;
  // Opprinnelig kostnadsramme for hele oppussingen.
  budsjettRamme: number | null;
  // Sum av delprosjektenes (detaljerte) budsjett.
  planlagteKostnader: number;
  totalUtgifter: number;
  // Fortjeneste før skatt, regnet som på fortjenestesiden: salgspris minus salgskostnader,
  // kjøpesum, kjøpsomkostninger, oppussing og renter. null når kjøpesum eller salgspris mangler.
  estimertFortjeneste: number | null;
  fortjenesteErEstimat: boolean;
  // Hele regnestykket bak fortjenesten, eller null når den ikke kan regnes.
  resultat: Prosjektresultat | null;
  estimerteTimer: number | null;
  totaleTimer: number;
  driftskonto: { innbetalt: number; betaltFraDriftskonto: number; saldo: number };
  // Sum investert av eierne: innskudd + egne utlegg.
  totalInvestert: number;
  perEier: Array<{
    brukerId: number;
    brukerNavn: string;
    innskudd: number;
    utlegg: number;
    investert: number;
    kapitalandelProsent: number;
    timer: number;
    timeandelProsent: number;
  }>;
  perDelprosjekt: Array<{ id: number; navn: string; budsjett: number | null; faktisk: number; timer: number }>;
  faktiskUtenDelprosjekt: number;
  burnup: BurnupPunkt[] | null;
  // Forklarer hvorfor burn-up ikke kan vises, når `burnup` er null.
  burnupMangler: string | null;
};

export async function hentProsjektoversikt(
  prisma: PrismaClient,
  eiendomId: number,
  naa: Date = new Date()
): Promise<Prosjektoversikt | null> {
  const eiendom = await prisma.bolig.findUnique({
    where: { id: eiendomId },
    select: {
      kjopesum: true,
      salgssum: true,
      estimertVerdiEtterOppussing: true,
      budsjettRamme: true,
      estimerteTimer: true,
      prosjektStart: true,
      planlagtFerdig: true,
    },
  });
  if (!eiendom) return null;

  const [budsjett, driftskonto, eierandeler, timeandeler, utgifter, timer, grunnlag] = await Promise.all([
    hentBudsjettForEiendom(prisma, eiendomId),
    beregnDriftskonto(prisma, eiendomId),
    beregnEierandeler(prisma, eiendomId),
    beregnArbeidstimerAndeler(prisma, eiendomId),
    prisma.utgift.findMany({ where: { eiendomId }, select: { dato: true, belop: true } }),
    prisma.timeregistrering.findMany({
      where: { delprosjekt: { eiendomId } },
      select: { dato: true, antallTimer: true },
    }),
    hentResultatgrunnlag(prisma, eiendomId, naa),
  ]);

  const timerPerBruker = new Map(timeandeler.map((rad) => [rad.brukerId, rad]));
  const fortjenesteErEstimat = eiendom.salgssum == null;
  // Det detaljerte budsjettet, eller kostnadsrammen når det ikke er budsjettert ennå. Brukes
  // både i fortjenesten og som planen i burn-up.
  const planlagtUtgift = planlagtKostnad(budsjett.totalBudsjett, eiendom.budsjettRamme);
  const resultat = grunnlag
    ? beregnProsjektresultat({ ...grunnlag, totalUtgifter: budsjett.totalFaktisk, budsjettert: planlagtUtgift })
    : null;
  const estimertFortjeneste = resultat?.fortjeneste ?? null;

  let burnup: BurnupPunkt[] | null = null;
  let burnupMangler: string | null = null;
  if (!eiendom.prosjektStart || !eiendom.planlagtFerdig) {
    burnupMangler = "Sett prosjektstart og planlagt ferdig-dato på eiendommen for å se fremdriften over tid.";
  } else if (eiendom.planlagtFerdig.getTime() <= eiendom.prosjektStart.getTime()) {
    burnupMangler = "Planlagt ferdig-dato må være etter prosjektstart.";
  } else {
    burnup = byggBurnup({
      start: eiendom.prosjektStart,
      planlagtFerdig: eiendom.planlagtFerdig,
      planlagtUtgift,
      planlagteTimer: eiendom.estimerteTimer ?? 0,
      utgifter,
      timer,
      naa,
    });
  }

  return {
    kjopesum: eiendom.kjopesum,
    salgssum: eiendom.salgssum,
    forventetSalgspris: eiendom.estimertVerdiEtterOppussing,
    budsjettRamme: eiendom.budsjettRamme,
    planlagteKostnader: budsjett.totalBudsjett,
    totalUtgifter: budsjett.totalFaktisk,
    estimertFortjeneste,
    fortjenesteErEstimat,
    resultat,
    estimerteTimer: eiendom.estimerteTimer,
    totaleTimer: budsjett.totalTimer,
    driftskonto,
    totalInvestert: rundTilOre(eierandeler.reduce((sum, rad) => sum + rad.belop, 0)),
    perEier: eierandeler.map((rad) => ({
      brukerId: rad.brukerId,
      brukerNavn: rad.brukerNavn,
      innskudd: rad.innskudd,
      utlegg: rad.utlegg,
      investert: rad.belop,
      kapitalandelProsent: rad.andelProsent,
      timer: timerPerBruker.get(rad.brukerId)?.timer ?? 0,
      timeandelProsent: timerPerBruker.get(rad.brukerId)?.andelProsent ?? 0,
    })),
    perDelprosjekt: budsjett.delprosjekter.map((d) => ({
      id: d.id,
      navn: d.navn,
      budsjett: d.budsjett,
      faktisk: d.faktisk,
      timer: d.timer,
    })),
    faktiskUtenDelprosjekt: budsjett.faktiskUtenDelprosjekt,
    burnup,
    burnupMangler,
  };
}
