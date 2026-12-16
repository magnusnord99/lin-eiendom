import { describe, it, expect } from "vitest";
import { createTestDb } from "../tests/helpers/testDb";
import { beregnLaan, beregnPrognose, opprettLaan, opprettPost, hentOkonomi, type LaanVilkaar } from "./okonomi";
import {
  beregnLangtidsprognose, beregnSalg, tilPrognoseEiendom, hentPrognoseEiendommer, hentForutsetninger, oppdaterForutsetninger,
  oppdaterEiendomPrognose, validerForutsetninger, validerEiendomPrognose,
  SCENARIO_JUSTERING, STANDARD_FORUTSETNINGER, FORUTSETNING_FEIL, type Forutsetninger, type PrognoseEiendom,
} from "./langtidsprognose";

const FLATT: Forutsetninger = { prisvekst: 0, leievekst: 0, kostnadsvekst: 0, renteendring: 0 };
const iDag = "2026-12-04";
const laan = (felter: Partial<LaanVilkaar> = {}): LaanVilkaar => ({
  belop: 1_200_000, rente: 6, type: "annuitet", lopetidAar: 20, startDato: "2026-01-15", termingebyr: 50, ...felter,
});
const eiendom = (felter: Partial<PrognoseEiendom> = {}): PrognoseEiendom => ({
  id: "1", tittel: "Leilighet", planlagt: false, verdiNa: 2_000_000, laan: [], poster: [], ...felter,
});
const leie = { type: "inntekt", navn: "Leie", belop: 10_000, per: "maned" };
const forsikring = { type: "kostnad", navn: "Forsikring", belop: 6_000, per: "aar" };

describe("beregnLangtidsprognose", () => {
  it("stemmer med månedsprognosen og låneberegningen når ingenting vokser", () => {
    const e = eiendom({ laan: [laan()], poster: [leie, forsikring, { type: "inntekt", navn: "Leie 2", belop: 4_000, per: "maned", fraDato: "2027-06-01" }] });
    const { samlet, perEiendom } = beregnLangtidsprognose({ eiendommer: [e], forutsetninger: FLATT, iDag, aar: 2 });
    const maneder = beregnPrognose({ laan: e.laan, poster: e.poster, iDag, maneder: 24 });
    const sum = (fra: number, felt: "inntekt" | "drift" | "renter" | "avdrag" | "gebyr" | "kontantstrom") =>
      maneder.slice(fra, fra + 12).reduce((s, m) => s + m[felt], 0);

    expect(samlet).toHaveLength(2);
    expect(samlet[0]).toMatchObject({ aar: 1, fra: "2026-12", til: "2027-11" });
    expect(samlet[1]).toMatchObject({ aar: 2, fra: "2027-12", til: "2028-11" });
    for (const [i, aar] of samlet.entries()) {
      expect(aar.inntekt).toBeCloseTo(sum(i * 12, "inntekt"), 0);
      expect(aar.drift).toBeCloseTo(sum(i * 12, "drift"), 0);
      expect(aar.renter).toBeCloseTo(sum(i * 12, "renter"), 0);
      expect(aar.avdrag).toBeCloseTo(sum(i * 12, "avdrag"), 0);
      expect(aar.gebyr).toBe(600);
      expect(aar.kontantstrom).toBeCloseTo(sum(i * 12, "kontantstrom"), 0);
    }
    expect(samlet[1].akkumulert).toBeCloseTo(samlet[0].kontantstrom + samlet[1].kontantstrom, 1);
    // Restgjelden ved utgangen av år 1 (30.11.2027) er den samme som låneberegningen gir.
    expect(samlet[0].restgjeld).toBeCloseTo(beregnLaan(laan(), "2027-11-30").restgjeld, 0);
    expect(samlet[0].verdi).toBe(2_000_000);
    expect(samlet[0].egenkapital).toBeCloseTo(2_000_000 - samlet[0].restgjeld, 1);
    expect(perEiendom[0].aar).toEqual(samlet);
  });

  it("øker leie og kostnader én gang i året og boligverdien jevnt", () => {
    const { samlet } = beregnLangtidsprognose({
      eiendommer: [eiendom({ poster: [leie, forsikring, { type: "inntekt", navn: "Salg av bod", belop: 50_000, per: "engang", fraDato: "2029-01-10" }] })],
      forutsetninger: { prisvekst: 4, leievekst: 3, kostnadsvekst: 2, renteendring: 0 },
      iDag,
      aar: 10,
    });
    expect(samlet[0]).toMatchObject({ inntekt: 120_000, drift: 6_000 });
    expect(samlet[1].inntekt).toBeCloseTo(123_600, 2);
    expect(samlet[1].drift).toBeCloseTo(6_120, 2);
    // Engangsbeløpet i år 3 kommer i tillegg og vokser ikke.
    expect(samlet[2].inntekt).toBeCloseTo(120_000 * 1.03 ** 2 + 50_000, 2);
    expect(samlet[9].inntekt).toBeCloseTo(120_000 * 1.03 ** 9, 1);
    expect(samlet[0].verdi).toBeCloseTo(2_080_000, 0);
    expect(samlet[9].verdi).toBeCloseTo(2_000_000 * 1.04 ** 10, 0);
    expect(samlet[9].belaaningsgrad).toBe(0);
  });

  it("en renteøkning gir høyere renter og lavere avdrag, og lånet blir likevel nedbetalt til avtalt tid", () => {
    const e = eiendom({ laan: [laan({ lopetidAar: 5, startDato: "2026-11-15", termingebyr: 0 })] });
    const basis = beregnLangtidsprognose({ eiendommer: [e], forutsetninger: FLATT, iDag, aar: 6 }).samlet;
    const hoy = beregnLangtidsprognose({ eiendommer: [e], forutsetninger: { ...FLATT, renteendring: 2 }, iDag, aar: 6 }).samlet;
    expect(hoy[0].renter).toBeGreaterThan(basis[0].renter);
    expect(hoy[0].avdrag).toBeLessThan(basis[0].avdrag);
    expect(hoy[0].restgjeld).toBeGreaterThan(basis[0].restgjeld);
    for (const prognose of [basis, hoy]) {
      expect(prognose.reduce((s, a) => s + a.avdrag, 0)).toBeCloseTo(1_200_000, 0);
      expect(prognose[4].restgjeld).toBe(0);
      expect(prognose[5]).toMatchObject({ renter: 0, avdrag: 0, gebyr: 0, kontantstrom: 0 });
    }
  });

  it("et avdragsfritt lån betaler bare renter, og et lån som ikke er utbetalt teller ikke som gjeld", () => {
    const { samlet } = beregnLangtidsprognose({
      eiendommer: [eiendom({ laan: [laan({ type: "avdragsfri", belop: 1_000_000, rente: 6, startDato: "2028-01-01", termingebyr: 0 })] })],
      forutsetninger: FLATT, iDag, aar: 3,
    });
    expect(samlet[0]).toMatchObject({ renter: 0, restgjeld: 0 });
    // Utbetalt 01.01.2028, første termin 01.02.2028: ti terminer à 5 000 i år 2.
    expect(samlet[1]).toMatchObject({ renter: 50_000, avdrag: 0, restgjeld: 1_000_000 });
    expect(samlet[2]).toMatchObject({ renter: 60_000, restgjeld: 1_000_000 });
  });

  it("et salg innfrir lånet, gir netto salgssum det året og fjerner boligen etterpå", () => {
    const e = eiendom({ laan: [laan({ type: "avdragsfri", belop: 1_000_000, termingebyr: 0 })], poster: [leie], salg: { dato: "2028-06-15", sum: 2_500_000 } });
    const { samlet } = beregnLangtidsprognose({ eiendommer: [e], forutsetninger: FLATT, iDag, aar: 3 });
    expect(samlet[0]).toMatchObject({ salg: 0, verdi: 2_000_000, restgjeld: 1_000_000 });
    // Leie des 2027 til og med juni 2028: sju måneder.
    expect(samlet[1]).toMatchObject({ inntekt: 70_000, salg: 1_500_000, verdi: 0, restgjeld: 0, egenkapital: 0, belaaningsgrad: null });
    expect(samlet[1].kontantstrom).toBeCloseTo(70_000 - 7 * 5_000 + 1_500_000, 1);
    expect(samlet[2]).toMatchObject({ inntekt: 0, renter: 0, kontantstrom: 0, verdi: 0 });

    // Salgskostnader trekkes fra salgssummen før lånet innfris: 2 500 000 × 0,975 − 1 000 000.
    const medKostnad = beregnLangtidsprognose({ eiendommer: [{ ...e, salg: { dato: "2028-06-15", sum: 2_500_000, kostnadProsent: 2.5 } }], forutsetninger: FLATT, iDag, aar: 3 }).samlet;
    expect(medKostnad[1].salg).toBe(1_437_500);

    // Uten salgssum selges boligen for beregnet verdi.
    const utenSum = beregnLangtidsprognose({ eiendommer: [eiendom({ salg: { dato: "2027-11-30", sum: null } })], forutsetninger: { ...FLATT, prisvekst: 5 }, iDag, aar: 1 }).samlet;
    expect(utenSum[0].salg).toBeCloseTo(2_100_000, 0);
    // En bolig som er solgt før prognosen starter, er ikke med.
    const solgt = beregnLangtidsprognose({ eiendommer: [eiendom({ poster: [leie], salg: { dato: "2026-11-30", sum: null } })], forutsetninger: FLATT, iDag, aar: 1 }).samlet;
    expect(solgt[0]).toMatchObject({ inntekt: 0, salg: 0, verdi: 0 });
  });

  it("beregnSalg gir samme netto som prognosen, og månedsprognosen med salget summerer til det samme året", () => {
    const e = eiendom({
      verdiNa: 4_700_000, verdiloft: { dato: "2027-01-01", verdi: 7_000_000 },
      laan: [laan({ belop: 3_300_000, rente: 5.6, lopetidAar: 25, startDato: "2025-08-20", termingebyr: 0 })],
      poster: [{ type: "inntekt", navn: "Leie hybel", belop: 12_000, per: "maned" }],
      salg: { dato: "2027-02-17", sum: 6_800_000 },
    });
    const salg = beregnSalg(e, STANDARD_FORUTSETNINGER, iDag)!;
    expect(salg).toMatchObject({ dato: "2027-02-17", maned: "2027-02", salgssum: 6_800_000 });
    // Tre terminer forfaller før lånet innfris (20.12, 20.01 og 20.02).
    expect(salg.innfridd).toBeCloseTo(beregnLaan(e.laan[0], "2027-02-28").restgjeld, 0);
    expect(salg.netto).toBeCloseTo(6_800_000 - salg.innfridd, 1);

    const aar1 = beregnLangtidsprognose({ eiendommer: [e], forutsetninger: STANDARD_FORUTSETNINGER, iDag, aar: 1 }).samlet[0];
    expect(aar1.salg).toBeCloseTo(salg.netto, 1);
    expect(aar1).toMatchObject({ inntekt: 36_000, verdi: 0, restgjeld: 0 });
    const maneder = beregnPrognose({ laan: e.laan, poster: e.poster, iDag, maneder: 12, salg });
    expect(maneder[11].akkumulert).toBeCloseTo(aar1.kontantstrom, 0);

    // Uten salgssum selges boligen for beregnet verdi: 7 mill. løftet 01.01, med 3 % vekst i tre måneder.
    const utenSum = beregnSalg({ ...e, salg: { dato: "2027-02-17", sum: null } }, STANDARD_FORUTSETNINGER, iDag)!;
    expect(utenSum.salgssum).toBeCloseTo(7_000_000 * 1.03 ** (3 / 12), 0);
    // Salgskostnader i prosent trekkes fra salgssummen før lånet innfris.
    const medKostnad = beregnSalg({ ...e, salg: { dato: "2027-02-17", sum: 6_800_000, kostnadProsent: 2.5 } }, STANDARD_FORUTSETNINGER, iDag)!;
    expect(medKostnad).toMatchObject({ salgssum: 6_800_000, kostnad: 170_000 });
    expect(medKostnad.netto).toBeCloseTo(salg.netto - 170_000, 1);
    expect(beregnSalg(eiendom(), STANDARD_FORUTSETNINGER, iDag)).toBeNull();
    expect(beregnSalg(eiendom({ salg: { dato: "2026-11-30", sum: null } }), STANDARD_FORUTSETNINGER, iDag)).toBeNull();
  });

  it("et planlagt kjøp trekker egenkapitalen i kjøpsmåneden, og ingenting teller før den", () => {
    const kjop = eiendom({
      id: "plan-1", tittel: "Nytt kjøp", planlagt: true, verdiNa: 3_000_000,
      kjop: { dato: "2027-06-01", kjopesum: 3_000_000, omkostninger: 75_000 },
      laan: [laan({ type: "avdragsfri", belop: 2_250_000, rente: 6, startDato: "2027-06-01", termingebyr: 0 })],
      poster: [{ type: "inntekt", navn: "Leie", belop: 20_000, per: "maned" }],
    });
    const { samlet, perEiendom } = beregnLangtidsprognose({ eiendommer: [eiendom({ poster: [leie] }), kjop], forutsetninger: { ...FLATT, prisvekst: 12 }, iDag, aar: 2 });
    const plan = perEiendom[1].aar;
    // Kjøpt 01.06.2027: seks måneder leie, fem terminer renter, og 825 000 i egenkapital.
    expect(plan[0]).toMatchObject({ inntekt: 120_000, renter: 56_250, kjop: -825_000, restgjeld: 2_250_000 });
    expect(plan[0].kontantstrom).toBeCloseTo(120_000 - 56_250 - 825_000, 1);
    // Verdien vokser fra kjøpet: et halvt år ved utgangen av år 1.
    expect(plan[0].verdi).toBeCloseTo(3_000_000 * 1.12 ** 0.5, 0);
    expect(plan[1]).toMatchObject({ inntekt: 240_000, kjop: 0 });
    expect(samlet[0].kjop).toBe(-825_000);
    expect(samlet[0].inntekt).toBe(240_000);
    expect(samlet[0].verdi).toBeCloseTo(perEiendom[0].aar[0].verdi + plan[0].verdi, 1);
    expect(perEiendom[1]).toMatchObject({ id: "plan-1", planlagt: true });
  });

  it("løfter verdien når oppussingen er ferdig, og lar egne forutsetninger og scenario virke sammen", () => {
    const { samlet } = beregnLangtidsprognose({
      eiendommer: [eiendom({ verdiloft: { dato: "2027-03-01", verdi: 2_600_000 } })],
      forutsetninger: FLATT, iDag, aar: 1,
    });
    expect(samlet[0].verdi).toBe(2_600_000);

    const egen = eiendom({ poster: [leie], prisvekst: 5, leievekst: 4 });
    const forventet = beregnLangtidsprognose({ eiendommer: [egen], forutsetninger: STANDARD_FORUTSETNINGER, iDag, aar: 2 }).samlet;
    expect(forventet[1].inntekt).toBeCloseTo(124_800, 2);
    expect(forventet[0].verdi).toBeCloseTo(2_100_000, 0);
    const forsiktig = beregnLangtidsprognose({ eiendommer: [egen], forutsetninger: STANDARD_FORUTSETNINGER, justering: SCENARIO_JUSTERING.forsiktig, iDag, aar: 2 }).samlet;
    // Forsiktig: leievekst −1 og prisvekst −2 prosentpoeng, også på boligens egne tall.
    expect(forsiktig[1].inntekt).toBeCloseTo(123_600, 2);
    expect(forsiktig[0].verdi).toBeCloseTo(2_060_000, 0);
  });

  it("gir tomme år uten eiendommer", () => {
    const { samlet, perEiendom } = beregnLangtidsprognose({ eiendommer: [], forutsetninger: STANDARD_FORUTSETNINGER, iDag, aar: 5 });
    expect(samlet).toHaveLength(5);
    expect(samlet[4]).toMatchObject({ kontantstrom: 0, akkumulert: 0, verdi: 0, belaaningsgrad: null });
    expect(perEiendom).toEqual([]);
  });
});

describe("validering", () => {
  it("godtar rimelige forutsetninger og avviser resten", () => {
    expect(validerForutsetninger(STANDARD_FORUTSETNINGER)).toBeNull();
    expect(validerForutsetninger({ ...STANDARD_FORUTSETNINGER, prisvekst: 31 })).not.toBeNull();
    expect(validerForutsetninger({ ...STANDARD_FORUTSETNINGER, leievekst: Number.NaN })).not.toBeNull();
    expect(validerForutsetninger({ ...STANDARD_FORUTSETNINGER, renteendring: 25 })).not.toBeNull();
    const tom = { prisvekst: null, leievekst: null, kostnadsvekst: null, planlagtSalgDato: null, planlagtSalgssum: null };
    expect(validerEiendomPrognose(tom)).toBeNull();
    expect(validerEiendomPrognose({ ...tom, prisvekst: 4.5, planlagtSalgDato: "2030-06-01", planlagtSalgssum: 3_000_000 })).toBeNull();
    expect(validerEiendomPrognose({ ...tom, kostnadsvekst: 50 })).not.toBeNull();
    expect(validerEiendomPrognose({ ...tom, planlagtSalgDato: "2030-02-30" })).not.toBeNull();
    expect(validerEiendomPrognose({ ...tom, planlagtSalgssum: 3_000_000 })).not.toBeNull();
  });
});

describe("prognosegrunnlag i databasen", () => {
  it("leser forutsetninger, egne tall per bolig, planlagt salg og boliger som vurderes", async () => {
    const prisma = await createTestDb();
    expect(await hentForutsetninger(prisma)).toEqual(STANDARD_FORUTSETNINGER);
    await oppdaterForutsetninger(prisma, { prisvekst: 4, leievekst: 2.5, kostnadsvekst: 3, renteendring: 1 });
    expect(await hentForutsetninger(prisma)).toEqual({ prisvekst: 4, leievekst: 2.5, kostnadsvekst: 3, renteendring: 1 });
    await expect(oppdaterForutsetninger(prisma, { prisvekst: 99, leievekst: 0, kostnadsvekst: 0, renteendring: 0 })).rejects.toThrow(FORUTSETNING_FEIL);
    // Fordelingsnøkkelen i samme rad er urørt.
    expect(await prisma.innstilling.findUnique({ where: { id: 1 } })).toMatchObject({ arbeidstimerAndelProsent: 10, kapitalAndelProsent: 10 });

    const felles = { adresse: "Gata 1", by: "Ålesund", type: "leie", beskrivelse: "x" };
    const eid = await prisma.bolig.create({
      data: { ...felles, tittel: "A eid", status: "under_oppussing", kjopesum: 2_000_000, kjopsomkostninger: 50_000, estimertVerdiEtterOppussing: 2_800_000, planlagtFerdig: new Date("2027-03-01T00:00:00Z") },
    });
    await prisma.bolig.create({ data: { ...felles, tittel: "B vurderes", status: "vurderes", kjopesum: 3_000_000, kjopsomkostninger: 75_000, kjopsdato: new Date("2027-06-01T00:00:00Z") } });
    await prisma.bolig.create({ data: { ...felles, tittel: "C solgt", status: "solgt", kjopesum: 1_000_000 } });
    await opprettLaan(prisma, eid.id, { navn: "Lån", belop: 1_500_000, rente: 5, type: "annuitet", lopetidAar: 25, startDato: "2026-06-01", termingebyr: 0 });
    await opprettPost(prisma, eid.id, { type: "inntekt", navn: "Leie", belop: 15_000, per: "maned", fraDato: "2027-03-01" });
    await oppdaterEiendomPrognose(prisma, eid.id, { prisvekst: 5, leievekst: null, kostnadsvekst: null, planlagtSalgDato: "2031-06-01", planlagtSalgssum: 3_500_000 });
    await expect(oppdaterEiendomPrognose(prisma, eid.id, { prisvekst: 99, leievekst: null, kostnadsvekst: null, planlagtSalgDato: null, planlagtSalgssum: null })).rejects.toThrow(FORUTSETNING_FEIL);

    const eiendommer = await hentPrognoseEiendommer(prisma, iDag);
    expect(eiendommer.map((e) => e.tittel)).toEqual(["A eid", "B vurderes"]);
    expect(eiendommer[0]).toMatchObject({
      id: String(eid.id), planlagt: false, verdiNa: 2_000_000, verdiloft: { dato: "2027-03-01", verdi: 2_800_000 },
      // Salgskostnaden er standardprosenten fra innstillingene. Kjøpsomkostninger er ikke en del av verdien.
      prisvekst: 5, leievekst: null, salg: { dato: "2031-06-01", sum: 3_500_000, kostnadProsent: 2.5 }, kjop: null,
    });
    expect(eiendommer[0].laan).toHaveLength(1);
    expect(eiendommer[0].poster).toHaveLength(1);
    expect(eiendommer[1]).toMatchObject({ planlagt: true, verdiNa: 3_000_000, kjop: { dato: "2027-06-01", kjopesum: 3_000_000, omkostninger: 75_000 } });

    // Et kjøp som vurderes uten kjøpsdato regnes som kjøpt i dag, og en ferdig oppusset bolig får ikke noe verdiløft.
    const [a, b] = await hentOkonomi(prisma);
    expect(tilPrognoseEiendom({ ...b, kjopsdato: null }, iDag)?.kjop?.dato).toBe(iDag);
    expect(tilPrognoseEiendom({ ...a, planlagtFerdig: "2026-11-01" }, iDag)?.verdiloft).toBeNull();
    await prisma.$disconnect();
  });
});
