import { describe, it, expect } from "vitest";
import { createTestDb } from "../tests/helpers/testDb";
import {
  beregnDagsplan,
  beregnPlanEffekt,
  foreslaTimer,
  hentDagsplan,
  leggTilIDagsplan,
  flyttIDagsplan,
  settDagsplanValg,
  settDagsplanTimer,
  fjernFraDagsplan,
  hentPlanForBruker,
  DAGSPLAN_TIMER_FEIL,
  DAGSPLAN_OPPGAVE_FEIL,
  DAGSPLAN_EKSTERN_FEIL,
  type PlanRad,
  type EffektOppgave,
} from "./dagsplan";

const rad = (f: Partial<PlanRad>): PlanRad => ({ id: 1, oppgaveId: 1, brukerId: 1, gjorFerdig: true, timer: null, ...f });
const oppg = (f: Partial<{ estimerteTimer: number | null; prosentFerdig: number; ferdig: boolean }> = {}) => ({ estimerteTimer: 10, prosentFerdig: 0, ferdig: false, ...f });
const ledig = (brukerId: number, f: Partial<{ fraKl: string | null; tilKl: string | null }> = {}) => ({ brukerId, dato: "2026-12-17", status: "ledig" as const, fraKl: null, tilKl: null, ...f });

describe("beregnDagsplan", () => {
  it("gjør ferdig teller det som er igjen, delt likt på dem som er satt opp", () => {
    const [a, b] = beregnDagsplan(
      [rad({ id: 1, brukerId: 1 }), rad({ id: 2, brukerId: 2 })],
      new Map([[1, oppg({ estimerteTimer: 20, prosentFerdig: 50 })]]),
      [],
      [1, 2]
    );
    expect(a.planlagt).toBe(5);
    expect(b.rader[0].timerDenneDagen).toBe(5);
  });

  it("jobb videre teller timene som er satt, og tomme timer er ukjente", () => {
    const [a] = beregnDagsplan(
      [rad({ id: 1, gjorFerdig: false, timer: 3 }), rad({ id: 2, oppgaveId: 2, gjorFerdig: false, timer: null })],
      new Map([[1, oppg()], [2, oppg()]]),
      [],
      [1]
    );
    expect(a.planlagt).toBe(3);
    expect(a.ukjente).toBe(1);
  });

  it("uten estimat er tiden ukjent når oppgaven skal gjøres ferdig", () => {
    const [a] = beregnDagsplan([rad({})], new Map([[1, oppg({ estimerteTimer: null })]]), [], [1]);
    expect(a.rader[0].timerDenneDagen).toBeNull();
    expect(a.planlagt).toBe(0);
    expect(a.ukjente).toBe(1);
  });

  it("merker overbooket mot kapasiteten, og ikke når kapasiteten er ukjent", () => {
    const rader = [rad({ id: 1, brukerId: 1 }), rad({ id: 2, brukerId: 2, oppgaveId: 2 })];
    const oppgaver = new Map([[1, oppg()], [2, oppg()]]);
    const [a, b] = beregnDagsplan(rader, oppgaver, [ledig(1, { fraKl: "09:00", tilKl: "15:00" })], [1, 2]);
    expect(a).toMatchObject({ planlagt: 10, kapasitet: 6, overbooket: true });
    expect(b).toMatchObject({ planlagt: 10, kapasitet: null, overbooket: false });
  });

  it("en oppgave som er meldt ferdig teller 0 timer", () => {
    const [a] = beregnDagsplan([rad({})], new Map([[1, oppg({ ferdig: true })]]), [], [1]);
    expect(a.rader[0]).toMatchObject({ timerDenneDagen: 0, ferdig: true });
  });

  it("gir alle personene en plan, også de uten oppgaver", () => {
    const planer = beregnDagsplan([], new Map(), [ledig(2)], [1, 2]);
    expect(planer.map((p) => [p.brukerId, p.rader.length, p.kapasitet])).toEqual([[1, 0, null], [2, 0, 8]]);
  });
});

describe("foreslaTimer", () => {
  it("foreslår halvparten av det som er igjen per person, høyst en hel dag", () => {
    expect(foreslaTimer(oppg({ estimerteTimer: 10 }), 1)).toBe(5);
    expect(foreslaTimer(oppg({ estimerteTimer: 10 }), 2)).toBe(2.5);
    expect(foreslaTimer(oppg({ estimerteTimer: 100 }), 1)).toBe(8);
    expect(foreslaTimer(oppg({ estimerteTimer: 0.2 }), 1)).toBe(0.5);
    expect(foreslaTimer(oppg({ estimerteTimer: null }), 1)).toBeNull();
  });
});

describe("dagsplan mot databasen", () => {
  const dag = new Date("2026-12-17T00:00:00.000Z");

  async function oppsett() {
    const prisma = await createTestDb();
    const magnus = await prisma.adminUser.create({ data: { brukernavn: "magnus", passord: "x", navn: "Magnus", rolle: "eier" } });
    const oskar = await prisma.adminUser.create({ data: { brukernavn: "oskar", passord: "x", navn: "Oskar", rolle: "eier" } });
    const bolig = await prisma.bolig.create({
      data: { tittel: "KJV12", adresse: "Karl Jons veg 12", by: "Ålesund", type: "salg", beskrivelse: "" },
    });
    const male = await prisma.oppgave.create({ data: { eiendomId: bolig.id, tittel: "Male", estimerteTimer: 12 } });
    return { prisma, magnus, oskar, bolig, male };
  }

  it("legger til, bytter valg for alle på oppgaven, setter timer, flytter og fjerner", async () => {
    const { prisma, magnus, oskar, male } = await oppsett();

    await leggTilIDagsplan(prisma, { dato: dag, oppgaveId: male.id, brukerId: magnus.id });
    await leggTilIDagsplan(prisma, { dato: dag, oppgaveId: male.id, brukerId: magnus.id });
    let rader = await hentDagsplan(prisma, dag);
    expect(rader).toHaveLength(1);
    expect(rader[0]).toMatchObject({ gjorFerdig: true, timer: null });

    // Jobb videre: forslaget er halvparten av 12 timer.
    await settDagsplanValg(prisma, rader[0].id, false);
    // En ny person på samme oppgave følger samme valg og får forslag for to.
    await leggTilIDagsplan(prisma, { dato: dag, oppgaveId: male.id, brukerId: oskar.id });
    rader = await hentDagsplan(prisma, dag);
    expect(rader.map((r) => [r.brukerId, r.gjorFerdig, r.timer])).toEqual([[magnus.id, false, 6], [oskar.id, false, 3]]);

    await settDagsplanTimer(prisma, rader[1].id, 4.5);
    await expect(settDagsplanTimer(prisma, rader[1].id, 30)).rejects.toThrow(DAGSPLAN_TIMER_FEIL);

    // Tilbake til gjør ferdig gjelder begge, og timene som var satt blir liggende.
    await settDagsplanValg(prisma, rader[1].id, true);
    rader = await hentDagsplan(prisma, dag);
    expect(rader.map((r) => [r.gjorFerdig, r.timer])).toEqual([[true, 6], [true, 4.5]]);

    // Flyttes en rad til en som allerede står på oppgaven, blir det én rad igjen.
    await flyttIDagsplan(prisma, rader[0].id, oskar.id);
    rader = await hentDagsplan(prisma, dag);
    expect(rader.map((r) => r.brukerId)).toEqual([oskar.id]);

    await fjernFraDagsplan(prisma, rader[0].id);
    expect(await hentDagsplan(prisma, dag)).toEqual([]);
  });

  it("avviser en oppgave et eksternt firma gjør", async () => {
    const { prisma, magnus, male } = await oppsett();
    await prisma.oppgave.update({ where: { id: male.id }, data: { ekstern: true, firma: "Maler AS" } });
    await expect(leggTilIDagsplan(prisma, { dato: dag, oppgaveId: male.id, brukerId: magnus.id })).rejects.toThrow(DAGSPLAN_EKSTERN_FEIL);
    expect(await hentDagsplan(prisma, dag)).toEqual([]);
  });

  it("avviser en oppgave som ikke finnes", async () => {
    const { prisma, magnus } = await oppsett();
    await expect(leggTilIDagsplan(prisma, { dato: dag, oppgaveId: 999, brukerId: magnus.id })).rejects.toThrow(DAGSPLAN_OPPGAVE_FEIL);
  });

  it("henter planen for én person med timer delt på dem som er satt opp", async () => {
    const { prisma, magnus, oskar, male, bolig } = await oppsett();
    await leggTilIDagsplan(prisma, { dato: dag, oppgaveId: male.id, brukerId: magnus.id });
    await leggTilIDagsplan(prisma, { dato: dag, oppgaveId: male.id, brukerId: oskar.id });

    const plan = await hentPlanForBruker(prisma, magnus.id, dag, dag);
    expect(plan).toHaveLength(1);
    expect(plan[0]).toMatchObject({ dato: "2026-12-17", tittel: "Male", eiendomId: bolig.id, eiendomTittel: "KJV12", gjorFerdig: true, timerDenneDagen: 6, sammenMed: ["Oskar"] });
    expect(await hentPlanForBruker(prisma, magnus.id, new Date("2026-12-18T00:00:00.000Z"), new Date("2026-12-18T00:00:00.000Z"))).toEqual([]);
  });
});

describe("beregnPlanEffekt", () => {
  const o = (f: Partial<EffektOppgave>): EffektOppgave => ({ id: 1, eiendomId: 1, timerIgjen: 10, frist: null, ferdig: false, ...f });
  const plan = (rader: PlanRad[], oppgaver: EffektOppgave[]) =>
    beregnDagsplan(rader, new Map(oppgaver.map((x) => [x.id, { estimerteTimer: x.timerIgjen, prosentFerdig: 0, ferdig: x.ferdig }])), [], [1, 2]);
  const DAG = "2026-12-17";

  it("uten plan er alt igjen, og ingen dato for ferdig", () => {
    const oppgaver = [o({ id: 1 }), o({ id: 2, eiendomId: 2, timerIgjen: 4 })];
    const e = beregnPlanEffekt(oppgaver, plan([], oppgaver), DAG);
    expect(e).toMatchObject({ igjenNaa: 14, avPlanen: 0, igjenEtter: 14, oppgaverIgjen: 2, blirFerdige: 0, ferdigDato: null, krav: null });
    expect(e.kurve).toHaveLength(8);
    expect(e.kurve.every((p) => p.plan === 14 && p.grense === null)).toBe(true);
  });

  it("trekker fra det planen tar unna, per bolig, og aldri mer enn det som er igjen", () => {
    const oppgaver = [o({ id: 1 }), o({ id: 2, eiendomId: 2, timerIgjen: 4 }), o({ id: 3, timerIgjen: null })];
    const rader = [rad({ id: 1, oppgaveId: 1, gjorFerdig: false, timer: 3 }), rad({ id: 2, oppgaveId: 2, brukerId: 2, gjorFerdig: false, timer: 6 }), rad({ id: 3, oppgaveId: 3 })];
    const e = beregnPlanEffekt(oppgaver, plan(rader, oppgaver), DAG);
    expect(e).toMatchObject({ igjenNaa: 14, avPlanen: 7, igjenEtter: 7, oppgaverIgjen: 3, utenEstimat: 1, blirFerdige: 2 });
    expect(e.perEiendom).toEqual([
      { eiendomId: 1, igjenNaa: 10, avPlanen: 3, igjenEtter: 7 },
      { eiendomId: 2, igjenNaa: 4, avPlanen: 4, igjenEtter: 0 },
    ]);
    // 7 t igjen etter dagen og 7 t per dag: ferdig dagen etter.
    expect(e.ferdigDato).toBe("2026-12-18");
    expect(e.kurve.slice(0, 3).map((p) => p.plan)).toEqual([14, 7, 0]);
  });

  it("finner tempoet som trengs for fristene, og dagen planen ligger bak", () => {
    const oppgaver = [o({ id: 1, timerIgjen: 6, frist: "2026-12-10" }), o({ id: 2, timerIgjen: 6, frist: "2026-12-19" })];
    const uten = beregnPlanEffekt(oppgaver, plan([], oppgaver), DAG);
    // 6 t er over fristen og må tas første dag; 12 t på tre dager gir bare 4 t per dag.
    expect(uten.krav).toEqual({ timerPerDag: 6, innen: DAG, forfalt: 6 });
    expect(uten.forsteBrudd).toBe(DAG);
    expect(uten.kurve.slice(0, 4).map((p) => p.grense)).toEqual([12, 6, 6, 0]);

    const med = beregnPlanEffekt(oppgaver, plan([rad({ oppgaveId: 1 })], oppgaver), DAG);
    expect(med).toMatchObject({ avPlanen: 6, igjenEtter: 6, forfaltEtter: 0, forsteBrudd: null, ferdigDato: "2026-12-18" });

    // Like mange timer, men på feil oppgave: den som er over fristen står igjen.
    const feil = beregnPlanEffekt(oppgaver, plan([rad({ oppgaveId: 2 })], oppgaver), DAG);
    expect(feil).toMatchObject({ avPlanen: 6, forfaltEtter: 6, forsteBrudd: DAG });
  });

  it("ferdige oppgaver teller ikke", () => {
    const oppgaver = [o({ id: 1, ferdig: true })];
    expect(beregnPlanEffekt(oppgaver, plan([rad({})], oppgaver), DAG)).toMatchObject({ igjenNaa: 0, oppgaverIgjen: 0, blirFerdige: 0 });
  });
});
