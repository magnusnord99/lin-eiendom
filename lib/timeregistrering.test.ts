import { describe, it, expect } from "vitest";
import { createTestDb } from "../tests/helpers/testDb";
import {
  opprettTimeregistrering,
  hentTimerForEiendom,
  slettTimeregistrering,
  validerTimeforing,
  hentTimeforingGrunnlag,
  finnVedNavn,
  losTimeforingMaal,
  UGYLDIG_DATO,
  UGYLDIG_ANTALL_TIMER,
  endreTimeregistrering,
  TIMEREGISTRERING_ENDRE_FEIL,
  TIMEREGISTRERING_PROSJEKT_FEIL,
  type TimeforingGrunnlag,
} from "./timeregistrering";

describe("opprettTimeregistrering og hentTimerForEiendom", () => {
  it("lagrer en registrering og henter den tilbake med navn på bruker og delprosjekt", async () => {
    const prisma = await createTestDb();
    const eiendom = await prisma.bolig.create({ data: { tittel: "Karl Johns Veg", adresse: "A", by: "Ålesund", type: "salg", beskrivelse: "" } });
    const delprosjekt = await prisma.delprosjekt.create({ data: { eiendomId: eiendom.id, navn: "Kjøkken" } });
    const bruker = await prisma.adminUser.create({ data: { brukernavn: "magnus", passord: "x", navn: "Magnus" } });

    await opprettTimeregistrering(prisma, { delprosjektId: delprosjekt.id, brukerId: bruker.id, dato: new Date("2026-10-20T00:00:00.000Z"), antallTimer: 4.5, beskrivelse: "Montering" });

    const timer = await hentTimerForEiendom(prisma, eiendom.id);
    expect(timer).toHaveLength(1);
    expect(timer[0].antallTimer).toBe(4.5);
    expect(timer[0].brukerNavn).toBe("Magnus");
    expect(timer[0].delprosjektNavn).toBe("Kjøkken");
  });

  it("sorterer nyeste dato først", async () => {
    const prisma = await createTestDb();
    const eiendom = await prisma.bolig.create({ data: { tittel: "A", adresse: "A", by: "Ålesund", type: "salg", beskrivelse: "" } });
    const delprosjekt = await prisma.delprosjekt.create({ data: { eiendomId: eiendom.id, navn: "Kjøkken" } });
    const bruker = await prisma.adminUser.create({ data: { brukernavn: "magnus", passord: "x", navn: "Magnus" } });

    await opprettTimeregistrering(prisma, { delprosjektId: delprosjekt.id, brukerId: bruker.id, dato: new Date("2026-10-10T00:00:00.000Z"), antallTimer: 1 });
    await opprettTimeregistrering(prisma, { delprosjektId: delprosjekt.id, brukerId: bruker.id, dato: new Date("2026-10-20T00:00:00.000Z"), antallTimer: 2 });

    const timer = await hentTimerForEiendom(prisma, eiendom.id);
    expect(timer.map((t) => t.antallTimer)).toEqual([2, 1]);
  });
});

describe("slettTimeregistrering", () => {
  it("sletter registreringen når brukeren eier den", async () => {
    const prisma = await createTestDb();
    const eiendom = await prisma.bolig.create({ data: { tittel: "A", adresse: "A", by: "Ålesund", type: "salg", beskrivelse: "" } });
    const delprosjekt = await prisma.delprosjekt.create({ data: { eiendomId: eiendom.id, navn: "Kjøkken" } });
    const bruker = await prisma.adminUser.create({ data: { brukernavn: "magnus", passord: "x", navn: "Magnus" } });
    const reg = await opprettTimeregistrering(prisma, { delprosjektId: delprosjekt.id, brukerId: bruker.id, dato: new Date(), antallTimer: 2 });

    await slettTimeregistrering(prisma, reg.id, bruker.id);

    expect(await prisma.timeregistrering.count()).toBe(0);
  });

  it("kaster feil når en annen bruker enn eieren forsøker å slette", async () => {
    const prisma = await createTestDb();
    const eiendom = await prisma.bolig.create({ data: { tittel: "A", adresse: "A", by: "Ålesund", type: "salg", beskrivelse: "" } });
    const delprosjekt = await prisma.delprosjekt.create({ data: { eiendomId: eiendom.id, navn: "Kjøkken" } });
    const eier = await prisma.adminUser.create({ data: { brukernavn: "magnus", passord: "x", navn: "Magnus" } });
    const andre = await prisma.adminUser.create({ data: { brukernavn: "oystein", passord: "x", navn: "Øystein" } });
    const reg = await opprettTimeregistrering(prisma, { delprosjektId: delprosjekt.id, brukerId: eier.id, dato: new Date(), antallTimer: 2 });

    await expect(slettTimeregistrering(prisma, reg.id, andre.id)).rejects.toThrow(/finnes ikke|tilgang/i);
    expect(await prisma.timeregistrering.count()).toBe(1);
  });

  it("kaster feil for et ugyldig id i stedet for å slette bredt (undefined eller et objekt)", async () => {
    const prisma = await createTestDb();
    const eiendom = await prisma.bolig.create({ data: { tittel: "A", adresse: "A", by: "Ålesund", type: "salg", beskrivelse: "" } });
    const delprosjekt = await prisma.delprosjekt.create({ data: { eiendomId: eiendom.id, navn: "Kjøkken" } });
    const bruker = await prisma.adminUser.create({ data: { brukernavn: "magnus", passord: "x", navn: "Magnus" } });
    await opprettTimeregistrering(prisma, { delprosjektId: delprosjekt.id, brukerId: bruker.id, dato: new Date(), antallTimer: 2 });
    await opprettTimeregistrering(prisma, { delprosjektId: delprosjekt.id, brukerId: bruker.id, dato: new Date(), antallTimer: 3 });

    await expect(slettTimeregistrering(prisma, undefined as unknown as number, bruker.id)).rejects.toThrow(/finnes ikke|tilgang/i);
    await expect(slettTimeregistrering(prisma, { gt: 0 } as unknown as number, bruker.id)).rejects.toThrow(/finnes ikke|tilgang/i);
    expect(await prisma.timeregistrering.count()).toBe(2);
  });
});

describe("validerTimeforing", () => {
  it("godtar en vanlig føring og avviser ugyldig dato og timer utenfor 0–24", () => {
    expect(validerTimeforing({ dato: "2026-12-01", antallTimer: 4.5 })).toBeNull();
    expect(validerTimeforing({ dato: "2026-02-30", antallTimer: 4 })).toBe(UGYLDIG_DATO);
    expect(validerTimeforing({ dato: "2026-12-01T10:00:00Z", antallTimer: 4 })).toBe(UGYLDIG_DATO);
    expect(validerTimeforing({ dato: "2026-12-01", antallTimer: 0 })).toBe(UGYLDIG_ANTALL_TIMER);
    expect(validerTimeforing({ dato: "2026-12-01", antallTimer: 25 })).toBe(UGYLDIG_ANTALL_TIMER);
    expect(validerTimeforing({ dato: "2026-12-01", antallTimer: "4" })).toBe(UGYLDIG_ANTALL_TIMER);
    expect(validerTimeforing({ dato: "2026-12-01", antallTimer: 4, beskrivelse: "x".repeat(501) })).not.toBeNull();
  });
});

describe("hentTimeforingGrunnlag", () => {
  it("setter sist brukte hus og prosjekt først, viser egne siste føringer og summerer uken", async () => {
    const prisma = await createTestDb();
    const hus = (tittel: string) => prisma.bolig.create({ data: { tittel, adresse: "A", by: "Ålesund", type: "salg", beskrivelse: "" } });
    const [a, b, tomt] = [await hus("Blikkboksen"), await hus("KJV12"), await hus("Uten prosjekt")];
    const stue = await prisma.delprosjekt.create({ data: { eiendomId: a.id, navn: "Stue" } });
    const bad = await prisma.delprosjekt.create({ data: { eiendomId: b.id, navn: "Bad" } });
    const kjokken = await prisma.delprosjekt.create({ data: { eiendomId: b.id, navn: "Kjøkken" } });
    const magnus = await prisma.adminUser.create({ data: { brukernavn: "magnus", passord: "x", navn: "Magnus" } });
    const oskar = await prisma.adminUser.create({ data: { brukernavn: "oskar", passord: "x", navn: "Oskar" } });
    const dag = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

    // Tirsdag 1. desember 2026: uken går fra mandag 30. november.
    await opprettTimeregistrering(prisma, { delprosjektId: bad.id, brukerId: magnus.id, dato: dag("2026-11-29"), antallTimer: 8 });
    await opprettTimeregistrering(prisma, { delprosjektId: stue.id, brukerId: oskar.id, dato: dag("2026-12-01"), antallTimer: 9 });
    await opprettTimeregistrering(prisma, { delprosjektId: bad.id, brukerId: magnus.id, dato: dag("2026-11-30"), antallTimer: 3 });
    await opprettTimeregistrering(prisma, { delprosjektId: kjokken.id, brukerId: magnus.id, dato: dag("2026-12-01"), antallTimer: 2.5, beskrivelse: "Benk" });

    const grunnlag = await hentTimeforingGrunnlag(prisma, magnus.id, dag("2026-12-01"));
    expect(grunnlag.eiendommer.map((e) => e.tittel)).toEqual(["KJV12", "Blikkboksen"]);
    expect(grunnlag.eiendommer.some((e) => e.id === tomt.id)).toBe(false);
    expect(grunnlag.eiendommer[0].delprosjekter.map((d) => d.navn)).toEqual(["Bad", "Kjøkken"]);
    expect(grunnlag.mine.map((m) => [m.delprosjektNavn, m.eiendomTittel, m.dato, m.antallTimer])).toEqual([
      ["Kjøkken", "KJV12", "2026-12-01", 2.5],
      ["Bad", "KJV12", "2026-11-30", 3],
      ["Bad", "KJV12", "2026-11-29", 8],
    ]);
    expect(grunnlag.timerDenneUken).toBe(5.5);

    const forOskar = await hentTimeforingGrunnlag(prisma, oskar.id, dag("2026-12-01"));
    expect(forOskar.eiendommer[0].tittel).toBe("Blikkboksen");
    expect(forOskar.timerDenneUken).toBe(9);
  });
});

describe("finnVedNavn og losTimeforingMaal", () => {
  const kjv = { id: 1, tittel: "KJV12", delprosjekter: [{ id: 10, navn: "Bad" }, { id: 11, navn: "Kjøkken" }, { id: 12, navn: "Overetasje" }, { id: 13, navn: "Underetasje" }] };
  const blikk = { id: 2, tittel: "Blikkboksen", delprosjekter: [{ id: 20, navn: "Bad" }, { id: 21, navn: "Stue" }] };
  const sist = (delprosjektId: number, eiendomId: number) => ({
    id: 1, dato: "2026-12-01", antallTimer: 4, beskrivelse: null, delprosjektId, delprosjektNavn: "", eiendomId, eiendomTittel: "",
  });
  const grunnlag = (mine: TimeforingGrunnlag["mine"] = []): TimeforingGrunnlag => ({ eiendommer: [kjv, blikk], mine, timerDenneUken: 0 });
  const maal = (resultat: ReturnType<typeof losTimeforingMaal>) =>
    resultat.ok ? `${resultat.eiendom.tittel}/${resultat.delprosjekt.navn}` : resultat.feilmelding;

  it("treffer på likt navn, bøyd form, del av navnet og id", () => {
    const navn = (d: { navn: string }) => d.navn;
    expect(finnVedNavn(kjv.delprosjekter, "bad", navn).map(navn)).toEqual(["Bad"]);
    expect(finnVedNavn(kjv.delprosjekter, "Badet", navn).map(navn)).toEqual(["Bad"]);
    expect(finnVedNavn(kjv.delprosjekter, "kjøk", navn).map(navn)).toEqual(["Kjøkken"]);
    expect(finnVedNavn(kjv.delprosjekter, "etasje", navn).map(navn)).toEqual(["Overetasje", "Underetasje"]);
    expect(finnVedNavn(kjv.delprosjekter, "12", navn).map(navn)).toEqual(["Overetasje"]);
    expect(finnVedNavn(kjv.delprosjekter, "  ", navn)).toEqual([]);
  });

  it("finner huset ut fra prosjektet når bare ett hus har det", () => {
    expect(maal(losTimeforingMaal(grunnlag(), { prosjekt: "kjøkkenet" }))).toBe("KJV12/Kjøkken");
    expect(maal(losTimeforingMaal(grunnlag(), { hus: "blikk", prosjekt: "bad" }))).toBe("Blikkboksen/Bad");
  });

  it("bruker huset og prosjektet fra forrige føring når de ikke er oppgitt", () => {
    expect(maal(losTimeforingMaal(grunnlag([sist(20, 2)]), {}))).toBe("Blikkboksen/Bad");
    expect(maal(losTimeforingMaal(grunnlag([sist(21, 2)]), { prosjekt: "bad" }))).toBe("Blikkboksen/Bad");
    expect(maal(losTimeforingMaal(grunnlag([sist(21, 2)]), { hus: "KJV12" }))).toContain("Bad, Kjøkken, Overetasje, Underetasje");
  });

  it("gjetter ikke når noe er tvetydig eller ukjent, men lister valgene", () => {
    expect(maal(losTimeforingMaal(grunnlag(), { prosjekt: "bad" }))).toContain("finnes på flere hus (KJV12, Blikkboksen)");
    expect(maal(losTimeforingMaal(grunnlag(), { prosjekt: "etasje" }))).toContain("Overetasje, Underetasje");
    expect(maal(losTimeforingMaal(grunnlag(), { prosjekt: "garasje" }))).toContain("Fant ikke prosjektet «garasje»");
    expect(maal(losTimeforingMaal(grunnlag(), { hus: "hytta", prosjekt: "bad" }))).toContain("Velg blant: KJV12, Blikkboksen");
    expect(maal(losTimeforingMaal(grunnlag(), {}))).toContain("Oppgi hus og prosjekt");
    expect(maal(losTimeforingMaal({ eiendommer: [], mine: [], timerDenneUken: 0 }, { prosjekt: "bad" }))).toContain("Ingen hus har delprosjekter");
  });
});

describe("endreTimeregistrering", () => {
  it("endrer egne føringer, men ikke andres, og beholder klokkeslettene", async () => {
    const prisma = await createTestDb();
    const eiendom = await prisma.bolig.create({ data: { tittel: "A", adresse: "A", by: "Ålesund", type: "salg", beskrivelse: "" } });
    const bad = await prisma.delprosjekt.create({ data: { eiendomId: eiendom.id, navn: "Bad" } });
    const gulv = await prisma.delprosjekt.create({ data: { eiendomId: eiendom.id, navn: "Gulv" } });
    const magnus = await prisma.adminUser.create({ data: { brukernavn: "magnus", passord: "x", navn: "Magnus" } });
    const simen = await prisma.adminUser.create({ data: { brukernavn: "simen", passord: "x", navn: "Simen" } });
    const inn = new Date("2026-12-17T07:00:00.000Z");
    const rad = await prisma.timeregistrering.create({
      data: { delprosjektId: bad.id, brukerId: magnus.id, dato: new Date("2026-12-17T00:00:00.000Z"), antallTimer: 8, beskrivelse: "Fliser", klokketInn: inn, klokketUt: new Date("2026-12-17T15:00:00.000Z") },
    });
    const endring = { dato: new Date("2026-12-16T00:00:00.000Z"), antallTimer: 7.5, beskrivelse: null, delprosjektId: gulv.id };

    await expect(endreTimeregistrering(prisma, rad.id, simen.id, endring)).rejects.toThrow(TIMEREGISTRERING_ENDRE_FEIL);
    await expect(endreTimeregistrering(prisma, rad.id, magnus.id, { ...endring, delprosjektId: 9999 })).rejects.toThrow(TIMEREGISTRERING_PROSJEKT_FEIL);
    expect((await prisma.timeregistrering.findUniqueOrThrow({ where: { id: rad.id } })).antallTimer).toBe(8);

    await endreTimeregistrering(prisma, rad.id, magnus.id, endring);
    const etter = await prisma.timeregistrering.findUniqueOrThrow({ where: { id: rad.id } });
    expect(etter).toMatchObject({ antallTimer: 7.5, beskrivelse: null, delprosjektId: gulv.id, brukerId: magnus.id });
    expect(etter.dato.toISOString()).toBe("2026-12-16T00:00:00.000Z");
    expect(etter.klokketInn).toEqual(inn);

    // Uten prosjekt i endringen står prosjektet som det var.
    await endreTimeregistrering(prisma, rad.id, magnus.id, { dato: endring.dato, antallTimer: 2, beskrivelse: "Fug" });
    expect(await prisma.timeregistrering.findUniqueOrThrow({ where: { id: rad.id } })).toMatchObject({ antallTimer: 2, beskrivelse: "Fug", delprosjektId: gulv.id });
  });
});
