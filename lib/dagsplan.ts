import type { PrismaClient } from "@/app/generated/prisma/client";
import { gjenstaendeTimer } from "./oppgave";
import { kapasitetTimer, STANDARD_DAGSTIMER, type PlanTilg } from "./kalenderplan";

// Dagsplanen: hvem som skal jobbe på hvilken oppgave en bestemt dag, og om oppgaven
// skal gjøres ferdig eller bare jobbes videre på. Reglene står i klartekst på siden
// («Slik regnes det»), så de må endres begge steder.

export const DAGSPLAN_FEIL = "Fant ikke raden i dagsplanen.";
export const DAGSPLAN_OPPGAVE_FEIL = "Fant ikke oppgaven.";
export const DAGSPLAN_BRUKER_FEIL = "Fant ikke personen.";
export const DAGSPLAN_TIMER_FEIL = "Timer må være et tall fra 0 til 24.";
export const DAGSPLAN_EKSTERN_FEIL = "Oppgaven gjøres av et eksternt firma og kan ikke settes på en av dere.";
export const DAGSPLAN_BRUKERFEIL: readonly string[] = [DAGSPLAN_FEIL, DAGSPLAN_OPPGAVE_FEIL, DAGSPLAN_BRUKER_FEIL, DAGSPLAN_TIMER_FEIL, DAGSPLAN_EKSTERN_FEIL];

export type PlanRad = {
  id: number;
  oppgaveId: number;
  brukerId: number;
  gjorFerdig: boolean;
  // Timene som er satt for «jobb videre». Brukes ikke når oppgaven skal gjøres ferdig.
  timer: number | null;
};

export type PlanOppgaveInfo = {
  estimerteTimer: number | null;
  prosentFerdig: number;
  ferdig: boolean;
};

export function erGyldigeTimer(verdi: unknown): verdi is number {
  return typeof verdi === "number" && Number.isFinite(verdi) && verdi >= 0 && verdi <= 24;
}

const halve = (timer: number) => Math.round(timer * 2) / 2;

// Forslaget når en oppgave settes til «jobb videre»: halvparten av det som er igjen
// per person, men aldri mer enn en hel dag. Uten estimat foreslås ingenting.
export function foreslaTimer(oppgave: PlanOppgaveInfo, antallPersoner: number): number | null {
  const igjen = gjenstaendeTimer(oppgave);
  if (igjen == null) return null;
  return Math.max(0.5, halve(Math.min(STANDARD_DAGSTIMER, igjen / Math.max(1, antallPersoner) / 2)));
}

export type BeregnetRad = PlanRad & {
  // Timene raden teller med. Null betyr ukjent: oppgaven mangler estimat (gjør ferdig)
  // eller timene er ikke fylt inn (jobb videre).
  timerDenneDagen: number | null;
  // Oppgaven er allerede meldt ferdig.
  ferdig: boolean;
};

export type PersonPlan = {
  brukerId: number;
  rader: BeregnetRad[];
  planlagt: number;
  // Rader uten kjent timetall. De teller som 0 i `planlagt`.
  ukjente: number;
  kapasitet: number | null;
  overbooket: boolean;
};

// Regner ut timene for hver rad og summerer per person. Alle i `brukerIder` får en
// plan, også de uten oppgaver. Rader som peker på en oppgave som ikke finnes i
// `oppgaver`, hoppes over.
export function beregnDagsplan(
  rader: PlanRad[],
  oppgaver: Map<number, PlanOppgaveInfo>,
  tilg: PlanTilg[],
  brukerIder: number[]
): PersonPlan[] {
  const antallPaOppgave = new Map<number, number>();
  for (const rad of rader) antallPaOppgave.set(rad.oppgaveId, (antallPaOppgave.get(rad.oppgaveId) ?? 0) + 1);
  const tilgPerBruker = new Map(tilg.map((rad) => [rad.brukerId, rad]));

  const planer = new Map<number, PersonPlan>(
    brukerIder.map((brukerId) => [
      brukerId,
      { brukerId, rader: [], planlagt: 0, ukjente: 0, kapasitet: kapasitetTimer(tilgPerBruker.get(brukerId)), overbooket: false },
    ])
  );

  for (const rad of rader) {
    const plan = planer.get(rad.brukerId);
    const oppgave = oppgaver.get(rad.oppgaveId);
    if (!plan || !oppgave) continue;

    let timerDenneDagen: number | null;
    if (oppgave.ferdig) timerDenneDagen = 0;
    else if (rad.gjorFerdig) {
      const igjen = gjenstaendeTimer(oppgave);
      timerDenneDagen = igjen == null ? null : igjen / (antallPaOppgave.get(rad.oppgaveId) ?? 1);
    } else timerDenneDagen = rad.timer;

    plan.rader.push({ ...rad, timerDenneDagen, ferdig: oppgave.ferdig });
    if (timerDenneDagen == null) plan.ukjente += 1;
    else plan.planlagt += timerDenneDagen;
  }

  for (const plan of planer.values()) {
    plan.rader.sort((a, b) => a.id - b.id);
    plan.overbooket = plan.kapasitet != null && plan.planlagt > plan.kapasitet + 1e-9;
  }
  return brukerIder.map((brukerId) => planer.get(brukerId)!);
}

export async function hentDagsplan(prisma: PrismaClient, dato: Date): Promise<PlanRad[]> {
  const rader = await prisma.planlagtArbeid.findMany({
    where: { dato },
    orderBy: { id: "asc" },
    select: { id: true, oppgaveId: true, brukerId: true, gjorFerdig: true, timer: true },
  });
  return rader;
}

// Setter en person på en oppgave en dag. Er andre allerede satt opp på oppgaven den
// dagen, følger den nye raden samme valg (gjør ferdig eller jobb videre). Står
// personen der fra før, skjer ingenting.
export async function leggTilIDagsplan(prisma: PrismaClient, input: { dato: Date; oppgaveId: number; brukerId: number }): Promise<void> {
  const { dato, oppgaveId, brukerId } = input;
  await prisma.$transaction(async (tx) => {
    const oppgave = await tx.oppgave.findUnique({ where: { id: oppgaveId }, select: { estimerteTimer: true, prosentFerdig: true, status: true, ekstern: true } });
    if (!oppgave) throw new Error(DAGSPLAN_OPPGAVE_FEIL);
    if (oppgave.ekstern) throw new Error(DAGSPLAN_EKSTERN_FEIL);
    if (!(await tx.adminUser.findUnique({ where: { id: brukerId }, select: { id: true } }))) throw new Error(DAGSPLAN_BRUKER_FEIL);

    const andre = await tx.planlagtArbeid.findMany({ where: { dato, oppgaveId }, select: { brukerId: true, gjorFerdig: true } });
    if (andre.some((rad) => rad.brukerId === brukerId)) return;
    const gjorFerdig = andre[0]?.gjorFerdig ?? true;
    const timer = gjorFerdig ? null : foreslaTimer({ ...oppgave, ferdig: oppgave.status === "ferdig" }, andre.length + 1);
    await tx.planlagtArbeid.create({ data: { dato, oppgaveId, brukerId, gjorFerdig, timer } });
  });
}

// Flytter en rad til en annen person. Står den personen allerede på oppgaven den
// dagen, fjernes raden som flyttes.
export async function flyttIDagsplan(prisma: PrismaClient, id: number, brukerId: number): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const rad = await tx.planlagtArbeid.findUnique({ where: { id } });
    if (!rad) throw new Error(DAGSPLAN_FEIL);
    if (rad.brukerId === brukerId) return;
    if (!(await tx.adminUser.findUnique({ where: { id: brukerId }, select: { id: true } }))) throw new Error(DAGSPLAN_BRUKER_FEIL);
    const finnes = await tx.planlagtArbeid.findUnique({ where: { dato_oppgaveId_brukerId: { dato: rad.dato, oppgaveId: rad.oppgaveId, brukerId } } });
    if (finnes) await tx.planlagtArbeid.delete({ where: { id } });
    else await tx.planlagtArbeid.update({ where: { id }, data: { brukerId } });
  });
}

// Velger om oppgaven skal gjøres ferdig eller jobbes videre på. Valget gjelder
// oppgaven den dagen, altså alle som er satt opp på den. Ved bytte til «jobb videre»
// får rader uten timer et forslag.
export async function settDagsplanValg(prisma: PrismaClient, id: number, gjorFerdig: boolean): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const rad = await tx.planlagtArbeid.findUnique({ where: { id }, include: { oppgave: { select: { estimerteTimer: true, prosentFerdig: true, status: true } } } });
    if (!rad) throw new Error(DAGSPLAN_FEIL);
    const rader = await tx.planlagtArbeid.findMany({ where: { dato: rad.dato, oppgaveId: rad.oppgaveId }, select: { id: true, timer: true } });
    const forslag = gjorFerdig ? null : foreslaTimer({ ...rad.oppgave, ferdig: rad.oppgave.status === "ferdig" }, rader.length);
    for (const r of rader) {
      await tx.planlagtArbeid.update({ where: { id: r.id }, data: { gjorFerdig, ...(gjorFerdig || r.timer != null ? {} : { timer: forslag }) } });
    }
  });
}

// Timene én person skal jobbe på oppgaven («jobb videre»).
export async function settDagsplanTimer(prisma: PrismaClient, id: number, timer: number): Promise<void> {
  if (!erGyldigeTimer(timer)) throw new Error(DAGSPLAN_TIMER_FEIL);
  const { count } = await prisma.planlagtArbeid.updateMany({ where: { id }, data: { timer } });
  if (count === 0) throw new Error(DAGSPLAN_FEIL);
}

export async function fjernFraDagsplan(prisma: PrismaClient, id: number): Promise<void> {
  await prisma.planlagtArbeid.deleteMany({ where: { id } });
}

export type MinPlanRad = {
  id: number;
  dato: string;
  oppgaveId: number;
  tittel: string;
  eiendomId: number;
  eiendomTittel: string;
  gjorFerdig: boolean;
  timerDenneDagen: number | null;
  ferdig: boolean;
  // De andre som er satt opp på samme oppgave samme dag.
  sammenMed: string[];
};

// Det én person er satt opp på i perioden, til dashbordet.
export async function hentPlanForBruker(prisma: PrismaClient, brukerId: number, fra: Date, til: Date): Promise<MinPlanRad[]> {
  const mine = await prisma.planlagtArbeid.findMany({
    where: { brukerId, dato: { gte: fra, lte: til } },
    select: { dato: true, oppgaveId: true },
  });
  if (mine.length === 0) return [];

  // Timene avhenger av hvor mange som deler oppgaven, så alle radene for de samme
  // oppgavene og dagene må med.
  const alle = await prisma.planlagtArbeid.findMany({
    where: { OR: mine.map((rad) => ({ dato: rad.dato, oppgaveId: rad.oppgaveId })) },
    orderBy: [{ dato: "asc" }, { id: "asc" }],
    include: {
      bruker: { select: { navn: true } },
      oppgave: { select: { tittel: true, estimerteTimer: true, prosentFerdig: true, status: true, eiendomId: true, eiendom: { select: { tittel: true } } } },
    },
  });

  const resultat: MinPlanRad[] = [];
  for (const rad of alle) {
    if (rad.brukerId !== brukerId) continue;
    const samme = alle.filter((r) => r.oppgaveId === rad.oppgaveId && r.dato.getTime() === rad.dato.getTime());
    const info = { estimerteTimer: rad.oppgave.estimerteTimer, prosentFerdig: rad.oppgave.prosentFerdig, ferdig: rad.oppgave.status === "ferdig" };
    const [beregnet] = beregnDagsplan(samme, new Map([[rad.oppgaveId, info]]), [], [brukerId])[0].rader;
    resultat.push({
      id: rad.id,
      dato: rad.dato.toISOString().slice(0, 10),
      oppgaveId: rad.oppgaveId,
      tittel: rad.oppgave.tittel,
      eiendomId: rad.oppgave.eiendomId,
      eiendomTittel: rad.oppgave.eiendom.tittel,
      gjorFerdig: rad.gjorFerdig,
      timerDenneDagen: beregnet.timerDenneDagen,
      ferdig: info.ferdig,
      sammenMed: samme.filter((r) => r.brukerId !== brukerId).map((r) => r.bruker.navn),
    });
  }
  return resultat;
}

// ---------------------------------------------------------------------------
// Hva planen gjør med det som er igjen: grunnlaget for grafene på planleggingssiden.
// Reglene står i klartekst på siden («Slik regnes det»), så de må endres begge steder.

export type EffektOppgave = {
  id: number;
  eiendomId: number;
  // Null betyr at oppgaven mangler estimat. Den er da ikke med i timene.
  timerIgjen: number | null;
  frist: string | null;
  ferdig: boolean;
};

export type KurvePunkt = {
  // Null for startpunktet (før dagen som planlegges). Ellers slutten av denne dagen.
  dato: string | null;
  // Timer igjen hvis hver dag blir som den planlagte.
  plan: number;
  // Det meste som kan være igjen uten at en frist er røket. Null når ingen oppgave har frist.
  grense: number | null;
};

export type PlanEffekt = {
  igjenNaa: number;
  // Timene planen tar unna av det som er igjen. Aldri mer enn det som er igjen av en oppgave.
  avPlanen: number;
  igjenEtter: number;
  oppgaverIgjen: number;
  blirFerdige: number;
  utenEstimat: number;
  perEiendom: Array<{ eiendomId: number; igjenNaa: number; avPlanen: number; igjenEtter: number }>;
  // Det jevne tempoet som trengs for å rekke alle fristene, og fristen som bestemmer det.
  krav: { timerPerDag: number; innen: string; forfalt: number } | null;
  // Dagen alt er gjort hvis hver dag blir som denne. Null når planen ikke tar unna noe.
  ferdigDato: string | null;
  // Timer som står igjen etter dagen på oppgaver som da er over fristen.
  forfaltEtter: number;
  // Første dag planen ligger bak fristene.
  forsteBrudd: string | null;
  kurve: KurvePunkt[];
};

const DAG_MS = 86_400_000;
const somTid = (iso: string) => Date.parse(`${iso}T00:00:00.000Z`);
const dagerFra = (fra: string, til: string) => Math.round((somTid(til) - somTid(fra)) / DAG_MS);
const plussDager = (iso: string, dager: number) => new Date(somTid(iso) + dager * DAG_MS).toISOString().slice(0, 10);
const MINST_DAGER = 7;
const FLEST_DAGER = 42;

// Ser bare på oppgavene som sendes inn, så samme regning kan brukes for én bolig.
// Alle dager teller likt, helger medregnet, som ellers i kalenderen.
export function beregnPlanEffekt(oppgaver: EffektOppgave[], personer: PersonPlan[], dato: string): PlanEffekt {
  const planlagt = new Map<number, { timer: number; gjorFerdig: boolean }>();
  for (const person of personer) {
    for (const rad of person.rader) {
      const p = planlagt.get(rad.oppgaveId) ?? { timer: 0, gjorFerdig: false };
      p.timer += rad.timerDenneDagen ?? 0;
      p.gjorFerdig ||= rad.gjorFerdig;
      planlagt.set(rad.oppgaveId, p);
    }
  }

  const effekt: PlanEffekt = { igjenNaa: 0, avPlanen: 0, igjenEtter: 0, oppgaverIgjen: 0, blirFerdige: 0, utenEstimat: 0, perEiendom: [], krav: null, ferdigDato: null, forfaltEtter: 0, forsteBrudd: null, kurve: [] };
  const eiendommer = new Map<number, PlanEffekt["perEiendom"][number]>();
  // Timer som må være gjort innen hver frist. Frister som er passert, gjelder dagen som planlegges.
  const forfaller = new Map<string, number>();
  let forfalt = 0;

  for (const oppgave of oppgaver) {
    if (oppgave.ferdig) continue;
    effekt.oppgaverIgjen += 1;
    const plan = planlagt.get(oppgave.id);
    if (oppgave.timerIgjen == null) {
      effekt.utenEstimat += 1;
      if (plan?.gjorFerdig) effekt.blirFerdige += 1;
      continue;
    }
    const tasUnna = Math.min(oppgave.timerIgjen, plan?.timer ?? 0);
    if (plan && (plan.gjorFerdig || tasUnna >= oppgave.timerIgjen - 1e-9)) effekt.blirFerdige += 1;

    effekt.igjenNaa += oppgave.timerIgjen;
    effekt.avPlanen += tasUnna;
    const e = eiendommer.get(oppgave.eiendomId) ?? { eiendomId: oppgave.eiendomId, igjenNaa: 0, avPlanen: 0, igjenEtter: 0 };
    e.igjenNaa += oppgave.timerIgjen;
    e.avPlanen += tasUnna;
    eiendommer.set(oppgave.eiendomId, e);

    if (oppgave.frist && oppgave.timerIgjen > 0) {
      if (oppgave.frist < dato) forfalt += oppgave.timerIgjen;
      if (oppgave.frist <= dato) effekt.forfaltEtter += oppgave.timerIgjen - tasUnna;
      const innen = oppgave.frist < dato ? dato : oppgave.frist;
      forfaller.set(innen, (forfaller.get(innen) ?? 0) + oppgave.timerIgjen);
    }
  }

  effekt.igjenEtter = effekt.igjenNaa - effekt.avPlanen;
  effekt.perEiendom = [...eiendommer.values()].map((e) => ({ ...e, igjenEtter: e.igjenNaa - e.avPlanen }));

  const frister = [...forfaller].sort((a, b) => a[0].localeCompare(b[0]));
  let sum = 0;
  for (const [innen, timer] of frister) {
    sum += timer;
    const timerPerDag = sum / (dagerFra(dato, innen) + 1);
    if (!effekt.krav || timerPerDag > effekt.krav.timerPerDag + 1e-9) effekt.krav = { timerPerDag, innen, forfalt };
  }

  const dagerTilFerdig = effekt.avPlanen > 1e-9 ? Math.ceil(effekt.igjenEtter / effekt.avPlanen - 1e-9) : null;
  if (dagerTilFerdig != null) effekt.ferdigDato = plussDager(dato, dagerTilFerdig);

  const sisteFrist = frister.length > 0 ? frister[frister.length - 1][0] : dato;
  const antall = Math.min(FLEST_DAGER, Math.max(MINST_DAGER, dagerFra(dato, sisteFrist) + 1, (dagerTilFerdig ?? 0) + 1));
  // Den planlagte dagen er kjent oppgave for oppgave. Dagene etter er bare et tempo.
  if (effekt.forfaltEtter > 1e-9) effekt.forsteBrudd = dato;
  effekt.kurve.push({ dato: null, plan: effekt.igjenNaa, grense: frister.length > 0 ? effekt.igjenNaa : null });
  let forfaltTil = 0;
  let neste = 0;
  for (let k = 0; k < antall; k++) {
    const dag = plussDager(dato, k);
    while (neste < frister.length && frister[neste][0] <= dag) forfaltTil += frister[neste++][1];
    const plan = Math.max(0, effekt.igjenEtter - effekt.avPlanen * k);
    const grense = frister.length > 0 ? effekt.igjenNaa - forfaltTil : null;
    if (grense != null && effekt.forsteBrudd == null && plan > grense + 1e-9) effekt.forsteBrudd = dag;
    effekt.kurve.push({ dato: dag, plan, grense });
  }
  return effekt;
}
