import { describe, it, expect } from "vitest";
import { createTestDb } from "../tests/helpers/testDb";
import { oppdaterInnstilling } from "./innstilling";
import {
  beregnArbeidstimerAndeler, beregnFortjenestefordeling, beregnProsjektresultat, renterTilDato, type ProsjektresultatInput,
} from "./fortjeneste";
import { laanekostnadTil } from "./okonomi";

async function opprettEiendom(
  prisma: Awaited<ReturnType<typeof createTestDb>>,
  data: { kjopesum?: number | null; salgssum?: number | null; salgskostnad?: number | null } = {}
) {
  return prisma.bolig.create({
    data: {
      tittel: "A",
      adresse: "A",
      by: "Ålesund",
      type: "salg",
      beskrivelse: "",
      kjopesum: data.kjopesum,
      salgssum: data.salgssum,
      // Fordelingstestene under regner uten salgskostnad, så tallene kan følges for hånd.
      salgskostnad: data.salgskostnad === undefined ? 0 : data.salgskostnad,
    },
  });
}

describe("beregnArbeidstimerAndeler", () => {
  it("beregner timeandel i prosent basert på registrerte timer", async () => {
    const prisma = await createTestDb();
    const eiendom = await opprettEiendom(prisma);
    const delprosjekt = await prisma.delprosjekt.create({ data: { eiendomId: eiendom.id, navn: "Kjøkken" } });
    const eier1 = await prisma.adminUser.create({ data: { brukernavn: "magnus", passord: "x", navn: "Magnus", rolle: "eier" } });
    const eier2 = await prisma.adminUser.create({ data: { brukernavn: "oystein", passord: "x", navn: "Øystein", rolle: "eier" } });

    await prisma.timeregistrering.create({ data: { delprosjektId: delprosjekt.id, brukerId: eier1.id, dato: new Date(), antallTimer: 40 } });
    await prisma.timeregistrering.create({ data: { delprosjektId: delprosjekt.id, brukerId: eier2.id, dato: new Date(), antallTimer: 60 } });

    const andeler = await beregnArbeidstimerAndeler(prisma, eiendom.id);
    const magnus = andeler.find((a) => a.brukerId === eier1.id);
    const oystein = andeler.find((a) => a.brukerId === eier2.id);

    expect(andeler).toHaveLength(2);
    expect(magnus?.timer).toBe(40);
    expect(magnus?.andelProsent).toBeCloseTo(40);
    expect(oystein?.timer).toBe(60);
    expect(oystein?.andelProsent).toBeCloseTo(60);
  });

  it("inkluderer eiere uten egne timer med 0 timer og 0 %", async () => {
    const prisma = await createTestDb();
    const eiendom = await opprettEiendom(prisma);
    const delprosjekt = await prisma.delprosjekt.create({ data: { eiendomId: eiendom.id, navn: "Kjøkken" } });
    const eier1 = await prisma.adminUser.create({ data: { brukernavn: "magnus", passord: "x", navn: "Magnus", rolle: "eier" } });
    const eier2 = await prisma.adminUser.create({ data: { brukernavn: "oystein", passord: "x", navn: "Øystein", rolle: "eier" } });

    await prisma.timeregistrering.create({ data: { delprosjektId: delprosjekt.id, brukerId: eier1.id, dato: new Date(), antallTimer: 10 } });

    const andeler = await beregnArbeidstimerAndeler(prisma, eiendom.id);

    expect(andeler).toHaveLength(2);
    const oystein = andeler.find((a) => a.brukerId === eier2.id);
    expect(oystein?.timer).toBe(0);
    expect(oystein?.andelProsent).toBe(0);
  });

  it("returnerer 0 % til alle eiere når ingen timer er registrert for eiendommen", async () => {
    const prisma = await createTestDb();
    const eiendom = await opprettEiendom(prisma);
    await prisma.adminUser.create({ data: { brukernavn: "magnus", passord: "x", navn: "Magnus", rolle: "eier" } });

    const andeler = await beregnArbeidstimerAndeler(prisma, eiendom.id);

    expect(andeler).toHaveLength(1);
    expect(andeler[0].timer).toBe(0);
    expect(andeler[0].andelProsent).toBe(0);
  });
});

describe("beregnFortjenestefordeling", () => {
  it("returnerer beregnet:false når salgssum ikke er satt", async () => {
    const prisma = await createTestDb();
    const eiendom = await opprettEiendom(prisma, { kjopesum: 1_000_000, salgssum: null });

    const resultat = await beregnFortjenestefordeling(prisma, eiendom.id);

    expect(resultat.beregnet).toBe(false);
    if (!resultat.beregnet) {
      expect(resultat.grunn.length).toBeGreaterThan(0);
    }
  });

  it("returnerer beregnet:false når kjøpesum ikke er satt", async () => {
    const prisma = await createTestDb();
    const eiendom = await opprettEiendom(prisma, { kjopesum: null, salgssum: 1_500_000 });

    const resultat = await beregnFortjenestefordeling(prisma, eiendom.id);

    expect(resultat.beregnet).toBe(false);
    if (!resultat.beregnet) {
      expect(resultat.grunn.length).toBeGreaterThan(0);
    }
  });

  it("returnerer beregnet:false når eiendommen ikke finnes", async () => {
    const prisma = await createTestDb();

    const resultat = await beregnFortjenestefordeling(prisma, 999999);

    expect(resultat.beregnet).toBe(false);
    if (!resultat.beregnet) {
      expect(resultat.grunn.length).toBeGreaterThan(0);
    }
  });

  it("hand-computed happy path: kjopesum 1_000_000, salgssum 1_500_000, utgifter 100_000, kapital 75/25, timer 40/60, Innstilling 10/10", async () => {
    const prisma = await createTestDb();
    const eiendom = await opprettEiendom(prisma, { kjopesum: 1_000_000, salgssum: 1_500_000 });
    const delprosjekt = await prisma.delprosjekt.create({ data: { eiendomId: eiendom.id, navn: "Kjøkken" } });
    const eierA = await prisma.adminUser.create({ data: { brukernavn: "a", passord: "x", navn: "A", rolle: "eier" } });
    const eierB = await prisma.adminUser.create({ data: { brukernavn: "b", passord: "x", navn: "B", rolle: "eier" } });

    // Kapital: A 75 %, B 25 %
    await prisma.kapitalinnskudd.create({ data: { eiendomId: eiendom.id, brukerId: eierA.id, dato: new Date(), belop: 7500 } });
    await prisma.kapitalinnskudd.create({ data: { eiendomId: eiendom.id, brukerId: eierB.id, dato: new Date(), belop: 2500 } });

    // Timer: A 40 %, B 60 %
    await prisma.timeregistrering.create({ data: { delprosjektId: delprosjekt.id, brukerId: eierA.id, dato: new Date(), antallTimer: 40 } });
    await prisma.timeregistrering.create({ data: { delprosjektId: delprosjekt.id, brukerId: eierB.id, dato: new Date(), antallTimer: 60 } });

    // Utgifter: totalt 100_000 (inkl. en rad uten delprosjekt)
    await prisma.utgift.create({ data: { eiendomId: eiendom.id, delprosjektId: delprosjekt.id, dato: new Date(), kategori: "A", belop: 60_000 } });
    await prisma.utgift.create({ data: { eiendomId: eiendom.id, dato: new Date(), kategori: "A", belop: 40_000 } });

    const resultat = await beregnFortjenestefordeling(prisma, eiendom.id);

    expect(resultat.beregnet).toBe(true);
    if (!resultat.beregnet) throw new Error("forventet beregnet:true");

    expect(resultat.kjopesum).toBe(1_000_000);
    expect(resultat.salgssum).toBe(1_500_000);
    expect(resultat.totalUtgifter).toBe(100_000);
    expect(resultat.fortjeneste).toBe(400_000);
    expect(resultat.likedelProsent).toBe(80);
    expect(resultat.arbeidstimerAndelProsent).toBe(10);
    expect(resultat.kapitalAndelProsent).toBe(10);
    expect(resultat.arbeidstimerFallbackBrukt).toBe(false);
    expect(resultat.kapitalFallbackBrukt).toBe(false);

    const a = resultat.perEier.find((e) => e.brukerId === eierA.id);
    const b = resultat.perEier.find((e) => e.brukerId === eierB.id);
    expect(a).toBeDefined();
    expect(b).toBeDefined();

    // Hand-computed:
    // fortjeneste = 1_500_000 - 1_000_000 - 100_000 = 400_000
    // likedel A = likedel B = 400_000 * 0.8 / 2 = 160_000
    // arbeidsdel A = 400_000 * 0.1 * 0.4 = 16_000 ; arbeidsdel B = 400_000 * 0.1 * 0.6 = 24_000
    // kapitaldel A = 400_000 * 0.1 * 0.75 = 30_000 ; kapitaldel B = 400_000 * 0.1 * 0.25 = 10_000
    // totalt A = 160_000 + 16_000 + 30_000 = 206_000
    // totalt B = 160_000 + 24_000 + 10_000 = 194_000
    expect(a?.kapitalandelProsent).toBeCloseTo(75);
    expect(a?.arbeidsandelProsent).toBeCloseTo(40);
    expect(a?.likedel).toBeCloseTo(160_000);
    expect(a?.arbeidsdel).toBeCloseTo(16_000);
    expect(a?.kapitaldel).toBeCloseTo(30_000);
    expect(a?.totalt).toBeCloseTo(206_000);

    expect(b?.kapitalandelProsent).toBeCloseTo(25);
    expect(b?.arbeidsandelProsent).toBeCloseTo(60);
    expect(b?.likedel).toBeCloseTo(160_000);
    expect(b?.arbeidsdel).toBeCloseTo(24_000);
    expect(b?.kapitaldel).toBeCloseTo(10_000);
    expect(b?.totalt).toBeCloseTo(194_000);

    const sum = resultat.perEier.reduce((s, e) => s + e.totalt, 0);
    expect(sum).toBeCloseTo(400_000);
  });

  it("negativ fortjeneste: komponentene er negative i samme proporsjoner, uten klipping eller feil", async () => {
    const prisma = await createTestDb();
    // salgssum < kjopesum + totalUtgifter => fortjeneste = 900_000 - 1_000_000 - 100_000 = -200_000
    const eiendom = await opprettEiendom(prisma, { kjopesum: 1_000_000, salgssum: 900_000 });
    const delprosjekt = await prisma.delprosjekt.create({ data: { eiendomId: eiendom.id, navn: "Kjøkken" } });
    const eierA = await prisma.adminUser.create({ data: { brukernavn: "a", passord: "x", navn: "A", rolle: "eier" } });
    const eierB = await prisma.adminUser.create({ data: { brukernavn: "b", passord: "x", navn: "B", rolle: "eier" } });

    await prisma.kapitalinnskudd.create({ data: { eiendomId: eiendom.id, brukerId: eierA.id, dato: new Date(), belop: 7500 } });
    await prisma.kapitalinnskudd.create({ data: { eiendomId: eiendom.id, brukerId: eierB.id, dato: new Date(), belop: 2500 } });

    await prisma.timeregistrering.create({ data: { delprosjektId: delprosjekt.id, brukerId: eierA.id, dato: new Date(), antallTimer: 40 } });
    await prisma.timeregistrering.create({ data: { delprosjektId: delprosjekt.id, brukerId: eierB.id, dato: new Date(), antallTimer: 60 } });

    await prisma.utgift.create({ data: { eiendomId: eiendom.id, delprosjektId: delprosjekt.id, dato: new Date(), kategori: "A", belop: 60_000 } });
    await prisma.utgift.create({ data: { eiendomId: eiendom.id, dato: new Date(), kategori: "A", belop: 40_000 } });

    const resultat = await beregnFortjenestefordeling(prisma, eiendom.id);
    if (!resultat.beregnet) throw new Error("forventet beregnet:true");

    expect(resultat.fortjeneste).toBe(-200_000);

    const a = resultat.perEier.find((e) => e.brukerId === eierA.id);
    const b = resultat.perEier.find((e) => e.brukerId === eierB.id);

    // Hand-computed (scaled by -0.5 relative to the happy-path numbers):
    // likedel A = likedel B = -200_000 * 0.8 / 2 = -80_000
    // arbeidsdel A = -200_000 * 0.1 * 0.4 = -8_000 ; arbeidsdel B = -200_000 * 0.1 * 0.6 = -12_000
    // kapitaldel A = -200_000 * 0.1 * 0.75 = -15_000 ; kapitaldel B = -200_000 * 0.1 * 0.25 = -5_000
    // totalt A = -80_000 - 8_000 - 15_000 = -103_000
    // totalt B = -80_000 - 12_000 - 5_000 = -97_000
    expect(a?.likedel).toBeCloseTo(-80_000);
    expect(a?.arbeidsdel).toBeCloseTo(-8_000);
    expect(a?.kapitaldel).toBeCloseTo(-15_000);
    expect(a?.totalt).toBeCloseTo(-103_000);

    expect(b?.likedel).toBeCloseTo(-80_000);
    expect(b?.arbeidsdel).toBeCloseTo(-12_000);
    expect(b?.kapitaldel).toBeCloseTo(-5_000);
    expect(b?.totalt).toBeCloseTo(-97_000);

    const sum = resultat.perEier.reduce((s, e) => s + e.totalt, 0);
    expect(sum).toBeCloseTo(-200_000);
  });

  it("fallback for timer: ingen Timeregistrering-rader gir likt split (100/antallEiere) og arbeidstimerFallbackBrukt:true", async () => {
    const prisma = await createTestDb();
    const eiendom = await opprettEiendom(prisma, { kjopesum: 1_000_000, salgssum: 1_500_000 });
    const eierA = await prisma.adminUser.create({ data: { brukernavn: "a", passord: "x", navn: "A", rolle: "eier" } });
    const eierB = await prisma.adminUser.create({ data: { brukernavn: "b", passord: "x", navn: "B", rolle: "eier" } });

    await prisma.kapitalinnskudd.create({ data: { eiendomId: eiendom.id, brukerId: eierA.id, dato: new Date(), belop: 7500 } });
    await prisma.kapitalinnskudd.create({ data: { eiendomId: eiendom.id, brukerId: eierB.id, dato: new Date(), belop: 2500 } });

    await prisma.utgift.create({ data: { eiendomId: eiendom.id, dato: new Date(), kategori: "A", belop: 100_000 } });

    const resultat = await beregnFortjenestefordeling(prisma, eiendom.id);
    if (!resultat.beregnet) throw new Error("forventet beregnet:true");

    expect(resultat.arbeidstimerFallbackBrukt).toBe(true);
    expect(resultat.kapitalFallbackBrukt).toBe(false);

    const a = resultat.perEier.find((e) => e.brukerId === eierA.id);
    const b = resultat.perEier.find((e) => e.brukerId === eierB.id);
    expect(a?.arbeidsandelProsent).toBeCloseTo(50);
    expect(b?.arbeidsandelProsent).toBeCloseTo(50);

    // Hand-computed:
    // arbeidsdel A = arbeidsdel B = 400_000 * 0.1 * 0.5 = 20_000
    // kapitaldel A = 400_000 * 0.1 * 0.75 = 30_000 ; kapitaldel B = 400_000 * 0.1 * 0.25 = 10_000
    // totalt A = 160_000 + 20_000 + 30_000 = 210_000 ; totalt B = 160_000 + 20_000 + 10_000 = 190_000
    expect(a?.totalt).toBeCloseTo(210_000);
    expect(b?.totalt).toBeCloseTo(190_000);

    const sum = resultat.perEier.reduce((s, e) => s + e.totalt, 0);
    expect(sum).toBeCloseTo(resultat.fortjeneste);
  });

  it("fallback for kapital: ingen Kapitalinnskudd-rader gir likt split (100/antallEiere) og kapitalFallbackBrukt:true", async () => {
    const prisma = await createTestDb();
    const eiendom = await opprettEiendom(prisma, { kjopesum: 1_000_000, salgssum: 1_500_000 });
    const delprosjekt = await prisma.delprosjekt.create({ data: { eiendomId: eiendom.id, navn: "Kjøkken" } });
    const eierA = await prisma.adminUser.create({ data: { brukernavn: "a", passord: "x", navn: "A", rolle: "eier" } });
    const eierB = await prisma.adminUser.create({ data: { brukernavn: "b", passord: "x", navn: "B", rolle: "eier" } });

    await prisma.timeregistrering.create({ data: { delprosjektId: delprosjekt.id, brukerId: eierA.id, dato: new Date(), antallTimer: 40 } });
    await prisma.timeregistrering.create({ data: { delprosjektId: delprosjekt.id, brukerId: eierB.id, dato: new Date(), antallTimer: 60 } });

    await prisma.utgift.create({ data: { eiendomId: eiendom.id, dato: new Date(), kategori: "A", belop: 100_000 } });

    const resultat = await beregnFortjenestefordeling(prisma, eiendom.id);
    if (!resultat.beregnet) throw new Error("forventet beregnet:true");

    expect(resultat.kapitalFallbackBrukt).toBe(true);
    expect(resultat.arbeidstimerFallbackBrukt).toBe(false);

    const a = resultat.perEier.find((e) => e.brukerId === eierA.id);
    const b = resultat.perEier.find((e) => e.brukerId === eierB.id);
    expect(a?.kapitalandelProsent).toBeCloseTo(50);
    expect(b?.kapitalandelProsent).toBeCloseTo(50);

    // Hand-computed:
    // arbeidsdel A = 400_000 * 0.1 * 0.4 = 16_000 ; arbeidsdel B = 400_000 * 0.1 * 0.6 = 24_000
    // kapitaldel A = kapitaldel B = 400_000 * 0.1 * 0.5 = 20_000
    // totalt A = 160_000 + 16_000 + 20_000 = 196_000 ; totalt B = 160_000 + 24_000 + 20_000 = 204_000
    expect(a?.totalt).toBeCloseTo(196_000);
    expect(b?.totalt).toBeCloseTo(204_000);

    const sum = resultat.perEier.reduce((s, e) => s + e.totalt, 0);
    expect(sum).toBeCloseTo(resultat.fortjeneste);
  });

  it("bruker egendefinert Innstilling (20/5) og gir likedelProsent 75", async () => {
    const prisma = await createTestDb();
    await oppdaterInnstilling(prisma, { arbeidstimerAndelProsent: 20, kapitalAndelProsent: 5 });

    const eiendom = await opprettEiendom(prisma, { kjopesum: 1_000_000, salgssum: 1_500_000 });
    const delprosjekt = await prisma.delprosjekt.create({ data: { eiendomId: eiendom.id, navn: "Kjøkken" } });
    const eierA = await prisma.adminUser.create({ data: { brukernavn: "a", passord: "x", navn: "A", rolle: "eier" } });
    const eierB = await prisma.adminUser.create({ data: { brukernavn: "b", passord: "x", navn: "B", rolle: "eier" } });

    await prisma.kapitalinnskudd.create({ data: { eiendomId: eiendom.id, brukerId: eierA.id, dato: new Date(), belop: 7500 } });
    await prisma.kapitalinnskudd.create({ data: { eiendomId: eiendom.id, brukerId: eierB.id, dato: new Date(), belop: 2500 } });

    await prisma.timeregistrering.create({ data: { delprosjektId: delprosjekt.id, brukerId: eierA.id, dato: new Date(), antallTimer: 40 } });
    await prisma.timeregistrering.create({ data: { delprosjektId: delprosjekt.id, brukerId: eierB.id, dato: new Date(), antallTimer: 60 } });

    await prisma.utgift.create({ data: { eiendomId: eiendom.id, dato: new Date(), kategori: "A", belop: 100_000 } });

    const resultat = await beregnFortjenestefordeling(prisma, eiendom.id);
    if (!resultat.beregnet) throw new Error("forventet beregnet:true");

    expect(resultat.arbeidstimerAndelProsent).toBe(20);
    expect(resultat.kapitalAndelProsent).toBe(5);
    expect(resultat.likedelProsent).toBe(75);

    const a = resultat.perEier.find((e) => e.brukerId === eierA.id);
    const b = resultat.perEier.find((e) => e.brukerId === eierB.id);

    // Hand-computed:
    // likedel A = likedel B = 400_000 * 0.75 / 2 = 150_000
    // arbeidsdel A = 400_000 * 0.2 * 0.4 = 32_000 ; arbeidsdel B = 400_000 * 0.2 * 0.6 = 48_000
    // kapitaldel A = 400_000 * 0.05 * 0.75 = 15_000 ; kapitaldel B = 400_000 * 0.05 * 0.25 = 5_000
    // totalt A = 150_000 + 32_000 + 15_000 = 197_000 ; totalt B = 150_000 + 48_000 + 5_000 = 203_000
    expect(a?.totalt).toBeCloseTo(197_000);
    expect(b?.totalt).toBeCloseTo(203_000);

    const sum = resultat.perEier.reduce((s, e) => s + e.totalt, 0);
    expect(sum).toBeCloseTo(400_000);
  });
});

describe("beregnFortjenestefordeling – estimat før salg", () => {
  it("bruker forventet salgspris og det høyeste av budsjett og faktiske utgifter når salgssum mangler", async () => {
    const prisma = await createTestDb();
    const eiendom = await prisma.bolig.create({
      data: { tittel: "A", adresse: "A", by: "Ålesund", type: "salg", beskrivelse: "", kjopesum: 4_060_000, estimertVerdiEtterOppussing: 7_000_000, salgskostnad: 0 },
    });
    for (const navn of ["Magnus", "Øystein", "Oskar", "Simen"]) {
      await prisma.adminUser.create({ data: { brukernavn: navn.toLowerCase(), passord: "x", navn, rolle: "eier" } });
    }
    const bad = await prisma.delprosjekt.create({ data: { eiendomId: eiendom.id, navn: "Bad", budsjett: 964_568 } });
    await prisma.utgift.create({
      data: { eiendomId: eiendom.id, delprosjektId: bad.id, dato: new Date("2026-01-01T00:00:00.000Z"), kategori: "Fliser", belop: 588_065.31 },
    });

    const resultat = await beregnFortjenestefordeling(prisma, eiendom.id);

    expect(resultat.beregnet).toBe(true);
    if (!resultat.beregnet) return;
    expect(resultat.estimert).toBe(true);
    expect(resultat.salgssum).toBe(7_000_000);
    expect(resultat.totalUtgifter).toBe(588_065.31);
    expect(resultat.budsjettert).toBe(964_568);
    expect(resultat.kostnadsgrunnlag).toBe(964_568);
    // Samme tall som «Estimert fortjeneste» i regnearket: 7 000 000 − 4 060 000 − 964 568.
    expect(resultat.fortjeneste).toBe(1_975_432);
    // 80 % likt på fire: 395 086,40 – «Fortjeneste per pers u a/k» i regnearket.
    expect(resultat.perEier[0].likedel).toBeCloseTo(395_086.4);
  });

  it("bruker faktisk salgssum og faktiske utgifter når eiendommen er solgt, selv om budsjettet er høyere", async () => {
    const prisma = await createTestDb();
    const eiendom = await prisma.bolig.create({
      data: { tittel: "A", adresse: "A", by: "Ålesund", type: "salg", beskrivelse: "", kjopesum: 1_000_000, salgssum: 1_500_000, estimertVerdiEtterOppussing: 9_000_000, salgskostnad: 0 },
    });
    await prisma.adminUser.create({ data: { brukernavn: "magnus", passord: "x", navn: "Magnus", rolle: "eier" } });
    await prisma.delprosjekt.create({ data: { eiendomId: eiendom.id, navn: "Bad", budsjett: 400_000 } });
    await prisma.utgift.create({ data: { eiendomId: eiendom.id, dato: new Date(), kategori: "x", belop: 100_000 } });

    const resultat = await beregnFortjenestefordeling(prisma, eiendom.id);
    expect(resultat.beregnet).toBe(true);
    if (!resultat.beregnet) return;
    expect(resultat.estimert).toBe(false);
    expect(resultat.kostnadsgrunnlag).toBe(100_000);
    expect(resultat.fortjeneste).toBe(400_000);
  });
});

describe("beregnFortjenestefordeling – kostnadsramme uten detaljert budsjett", () => {
  it("trekker fra kostnadsrammen når ingen delprosjekter er budsjettert", async () => {
    const prisma = await createTestDb();
    const eiendom = await prisma.bolig.create({
      data: { tittel: "V", adresse: "V", by: "Ålesund", type: "salg", beskrivelse: "", kjopesum: 3_000_000, estimertVerdiEtterOppussing: 4_500_000, budsjettRamme: 800_000 },
    });
    await prisma.adminUser.create({ data: { brukernavn: "magnus", passord: "x", navn: "Magnus", rolle: "eier" } });

    const resultat = await beregnFortjenestefordeling(prisma, eiendom.id);
    expect(resultat.beregnet).toBe(true);
    if (!resultat.beregnet) return;
    expect(resultat.budsjettert).toBe(800_000);
    expect(resultat.kostnadsgrunnlag).toBe(800_000);
    expect(resultat.fortjeneste).toBe(resultat.salgssum - resultat.salgskostnad - 3_000_000 - 800_000);
  });

  it("lar det detaljerte budsjettet gå foran kostnadsrammen når det finnes", async () => {
    const prisma = await createTestDb();
    const eiendom = await prisma.bolig.create({
      data: { tittel: "V", adresse: "V", by: "Ålesund", type: "salg", beskrivelse: "", kjopesum: 3_000_000, estimertVerdiEtterOppussing: 4_500_000, budsjettRamme: 800_000 },
    });
    await prisma.adminUser.create({ data: { brukernavn: "magnus", passord: "x", navn: "Magnus", rolle: "eier" } });
    await prisma.delprosjekt.create({ data: { eiendomId: eiendom.id, navn: "Bad", budsjett: 600_000 } });

    const resultat = await beregnFortjenestefordeling(prisma, eiendom.id);
    if (!resultat.beregnet) throw new Error("ikke beregnet");
    expect(resultat.kostnadsgrunnlag).toBe(600_000);
    expect(resultat.fortjeneste).toBe(resultat.salgssum - resultat.salgskostnad - 3_000_000 - 600_000);
  });
});

describe("beregnProsjektresultat", () => {
  const grunn: ProsjektresultatInput = {
    kjopesum: 3_000_000, kjopsomkostninger: 76_000, salgssum: 4_500_000, forventetSalgspris: 5_000_000,
    salgskostnad: 90_000, salgskostnadProsent: 2.5, skattProsent: 22,
    totalUtgifter: 600_000, budsjettert: 800_000, laan: [], renterTil: "2026-06-30",
  };

  it("trekker salgskostnader, kjøpsomkostninger og utgifter fra salgssummen, og regner skatt av overskuddet", () => {
    const r = beregnProsjektresultat(grunn)!;
    // 4 500 000 − 90 000 − 3 000 000 − 76 000 − 600 000
    expect(r).toMatchObject({
      estimert: false, salgssum: 4_500_000, salgskostnad: 90_000, salgskostnadEstimert: false,
      kjopsomkostninger: 76_000, kjopsomkostningerSatt: true, kostnadsgrunnlag: 600_000, finanskostnad: 0,
      fortjeneste: 734_000, skatt: 161_480, fortjenesteEtterSkatt: 572_520,
    });
  });

  it("regner salgskostnaden fra standardprosenten når den ikke er satt", () => {
    const r = beregnProsjektresultat({ ...grunn, salgskostnad: null })!;
    expect(r.salgskostnad).toBe(112_500);
    expect(r.salgskostnadEstimert).toBe(true);
    expect(r.fortjeneste).toBe(734_000 + 90_000 - 112_500);
  });

  it("bruker forventet salgspris og det høyeste av budsjett og utgifter før salget", () => {
    const r = beregnProsjektresultat({ ...grunn, salgssum: null, salgskostnad: null })!;
    // 5 000 000 − 125 000 − 3 000 000 − 76 000 − 800 000
    expect(r).toMatchObject({ estimert: true, salgssum: 5_000_000, salgskostnad: 125_000, kostnadsgrunnlag: 800_000, fortjeneste: 999_000 });
  });

  it("tomme kjøpsomkostninger teller som 0 og merkes som ikke satt", () => {
    const r = beregnProsjektresultat({ ...grunn, kjopsomkostninger: null })!;
    expect(r.kjopsomkostninger).toBe(0);
    expect(r.kjopsomkostningerSatt).toBe(false);
    expect(r.fortjeneste).toBe(810_000);
  });

  it("trekker renter og gebyrer på lånene frem til datoen", () => {
    // Avdragsfritt lån på 2 400 000 til 6 %: 12 000 i renter og 50 i gebyr per termin. Seks terminer har forfalt.
    const laan = { belop: 2_400_000, rente: 6, type: "avdragsfri" as const, lopetidAar: 25, startDato: "2025-12-30", termingebyr: 50 };
    expect(laanekostnadTil(laan, "2026-06-30")).toEqual({ renter: 72_000, gebyr: 300 });
    const r = beregnProsjektresultat({ ...grunn, laan: [laan] })!;
    expect(r.finanskostnad).toBe(72_300);
    expect(r.fortjeneste).toBe(734_000 - 72_300);
  });

  it("gir ingen skatt på et underskudd", () => {
    const r = beregnProsjektresultat({ ...grunn, salgssum: 3_000_000 })!;
    expect(r.fortjeneste).toBe(-766_000);
    expect(r.skatt).toBe(0);
    expect(r.fortjenesteEtterSkatt).toBe(-766_000);
  });

  it("gir null uten salgssum og forventet salgspris", () => {
    expect(beregnProsjektresultat({ ...grunn, salgssum: null, forventetSalgspris: null })).toBeNull();
  });
});

describe("laanekostnadTil", () => {
  it("regner renter på synkende restgjeld for et serielån, og stopper når lånet er nedbetalt", () => {
    // 120 000 over 1 år til 12 %: avdrag 10 000 per termin, 1 % rente per måned av restgjelden.
    const laan = { belop: 120_000, rente: 12, type: "serie" as const, lopetidAar: 1, startDato: "2025-01-01", termingebyr: 0 };
    expect(laanekostnadTil(laan, "2025-01-31")).toEqual({ renter: 0, gebyr: 0 });
    // 1 200 + 1 100 + 1 000
    expect(laanekostnadTil(laan, "2025-04-01").renter).toBe(3_300);
    // Alle tolv terminene: 1 % av 120 000 + 110 000 + … + 10 000 = 7 800.
    expect(laanekostnadTil(laan, "2030-01-01").renter).toBe(7_800);
  });
});

describe("renterTilDato", () => {
  const tom = { salgssum: null, salgsdato: null, planlagtSalgDato: null, planlagtFerdig: null };

  it("bruker salgsdatoen når den er satt, ellers i dag for en solgt bolig", () => {
    expect(renterTilDato({ ...tom, salgssum: 1, salgsdato: "2026-03-01" }, "2026-06-01")).toBe("2026-03-01");
    expect(renterTilDato({ ...tom, salgssum: 1, planlagtSalgDato: "2027-01-01" }, "2026-06-01")).toBe("2026-06-01");
  });

  it("regner frem til planlagt salg eller ferdigdato for en bolig som ikke er solgt, og aldri kortere enn til i dag", () => {
    expect(renterTilDato({ ...tom, planlagtSalgDato: "2027-01-01", planlagtFerdig: "2026-09-01" }, "2026-06-01")).toBe("2027-01-01");
    expect(renterTilDato({ ...tom, planlagtFerdig: "2026-09-01" }, "2026-06-01")).toBe("2026-09-01");
    expect(renterTilDato({ ...tom, planlagtFerdig: "2026-01-01" }, "2026-06-01")).toBe("2026-06-01");
    expect(renterTilDato(tom, "2026-06-01")).toBe("2026-06-01");
  });
});

describe("beregnFortjenestefordeling – omkostninger, salgskostnad og renter", () => {
  it("fordeler fortjenesten etter alle kostnadene, og viser skatten", async () => {
    const prisma = await createTestDb();
    const eiendom = await prisma.bolig.create({
      data: {
        tittel: "A", adresse: "A", by: "Ålesund", type: "salg", beskrivelse: "",
        kjopesum: 3_000_000, kjopsomkostninger: 76_000, salgssum: 4_500_000, salgsdato: new Date("2026-06-30T00:00:00.000Z"),
      },
    });
    await prisma.adminUser.create({ data: { brukernavn: "magnus", passord: "x", navn: "Magnus", rolle: "eier" } });
    await prisma.adminUser.create({ data: { brukernavn: "oskar", passord: "x", navn: "Oskar", rolle: "eier" } });
    await prisma.utgift.create({ data: { eiendomId: eiendom.id, dato: new Date("2026-02-01T00:00:00.000Z"), kategori: "x", belop: 600_000 } });
    await prisma.laan.create({
      data: { eiendomId: eiendom.id, navn: "Lån", belop: 2_400_000, rente: 6, type: "avdragsfri", lopetidAar: 25, startDato: new Date("2025-12-30T00:00:00.000Z"), termingebyr: 50 },
    });

    const resultat = await beregnFortjenestefordeling(prisma, eiendom.id, new Date("2026-12-16T12:00:00.000Z"));
    expect(resultat.beregnet).toBe(true);
    if (!resultat.beregnet) return;
    // Salgskostnad 2,5 % av 4 500 000 = 112 500. Renter og gebyr til salgsdatoen: 72 300.
    // 4 500 000 − 112 500 − 3 000 000 − 76 000 − 600 000 − 72 300
    expect(resultat).toMatchObject({
      salgskostnad: 112_500, salgskostnadEstimert: true, kjopsomkostninger: 76_000, finanskostnad: 72_300, renterTil: "2026-06-30",
      fortjeneste: 639_200, skatt: 140_624, fortjenesteEtterSkatt: 498_576,
    });
    expect(resultat.perEier.reduce((s, e) => s + e.totalt, 0)).toBeCloseTo(639_200);
  });
});
