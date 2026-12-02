import { describe, it, expect } from "vitest";
import { createTestDb } from "../tests/helpers/testDb";
import {
  beregnLaan, beregnNokkeltall, helemaneder, validerLaan, validerPost, hentOkonomi, nokkeltallFor,
  opprettLaan, oppdaterLaan, slettLaan, opprettPost, oppdaterPost, slettPost, LAAN_FEIL, POST_FEIL,
  type LaanInput, type LaanVilkaar,
} from "./okonomi";

const laan = (felter: Partial<LaanVilkaar> = {}): LaanVilkaar => ({
  belop: 1_200_000, rente: 6, type: "annuitet", lopetidAar: 20, startDato: "2026-01-15", termingebyr: 0, ...felter,
});

describe("helemaneder", () => {
  it("teller hele måneder, og er negativ før start", () => {
    expect(helemaneder("2026-01-15", "2026-01-15")).toBe(0);
    expect(helemaneder("2026-01-15", "2026-02-14")).toBe(0);
    expect(helemaneder("2026-01-15", "2026-02-15")).toBe(1);
    expect(helemaneder("2026-01-15", "2027-01-20")).toBe(12);
    expect(helemaneder("2026-01-15", "2025-12-20")).toBe(-1);
  });
});

describe("beregnLaan", () => {
  it("annuitetslån: fast terminbeløp der renter og avdrag summerer til terminen, og restgjelden faller", () => {
    // 1,2 mill. over 20 år til 6 %: terminbeløp 8 597,17 kr.
    const start = beregnLaan(laan(), "2026-01-15");
    expect(start).toMatchObject({ terminerBetalt: 0, terminerTotalt: 240, restgjeld: 1_200_000, renter: 6000 });
    expect(start.terminbelop).toBeCloseTo(8597.17, 2);
    expect(start.avdrag).toBeCloseTo(2597.17, 2);

    const etterEttAar = beregnLaan(laan(), "2027-01-15");
    expect(etterEttAar.terminerBetalt).toBe(12);
    expect(etterEttAar.terminbelop).toBeCloseTo(8597.17, 1);
    // Kontrollregnet måned for måned: 1 167 962,41.
    expect(etterEttAar.restgjeld).toBeCloseTo(1_167_962.41, 2);
    expect(etterEttAar.renter).toBeLessThan(start.renter);
  });

  it("serielån: faste avdrag og fallende renter", () => {
    const start = beregnLaan(laan({ type: "serie" }), "2026-01-15");
    expect(start).toMatchObject({ avdrag: 5000, renter: 6000, terminbelop: 11000 });
    const senere = beregnLaan(laan({ type: "serie" }), "2036-01-15");
    expect(senere).toMatchObject({ restgjeld: 600_000, avdrag: 5000, renter: 3000 });
  });

  it("avdragsfritt: bare renter og gebyr, og restgjelden står urørt også etter løpetiden", () => {
    const status = beregnLaan(laan({ type: "avdragsfri", termingebyr: 50 }), "2050-01-15");
    expect(status).toMatchObject({ restgjeld: 1_200_000, renter: 6000, avdrag: 0, gebyr: 50, terminbelop: 6050 });
  });

  it("er nedbetalt etter løpetiden, og ikke begynt før startdatoen", () => {
    expect(beregnLaan(laan(), "2046-01-15")).toMatchObject({ restgjeld: 0, renter: 0, avdrag: 0, terminbelop: 0, terminerBetalt: 240 });
    expect(beregnLaan(laan({ termingebyr: 50 }), "2046-01-15").gebyr).toBe(0);
    expect(beregnLaan(laan(), "2025-06-01")).toMatchObject({ terminerBetalt: 0, restgjeld: 1_200_000 });
  });

  it("tåler 0 % rente, og regner neste termin med et rentetillegg", () => {
    expect(beregnLaan(laan({ rente: 0 }), "2026-01-15")).toMatchObject({ renter: 0, avdrag: 5000, terminbelop: 5000 });
    const medTillegg = beregnLaan(laan(), "2026-01-15", 2);
    expect(medTillegg.renter).toBe(8000);
    expect(medTillegg.terminbelop).toBeCloseTo(10037.28, 2);
    expect(medTillegg.restgjeld).toBe(1_200_000);
  });
});

describe("beregnNokkeltall", () => {
  const grunn = {
    kjopesum: 2_000_000, sumUtgifter: 400_000, estimertVerdiNa: 3_000_000, iDag: "2026-01-15",
    laan: [laan({ type: "avdragsfri" })],
    poster: [
      { type: "inntekt", belop: 15_000, per: "maned" }, { type: "inntekt", belop: 5_000, per: "maned" },
      { type: "kostnad", belop: 2_000, per: "maned" }, { type: "kostnad", belop: 24_000, per: "aar" },
    ],
  };

  it("regner kontantstrøm, yield, egenkapitalavkastning og belåningsgrad", () => {
    expect(beregnNokkeltall(grunn)).toMatchObject({
      inntekt: 20_000, drift: 4_000, renter: 6_000, avdrag: 0, laanekostnad: 6_000,
      kontantstrom: 10_000, resultatForAvdrag: 10_000,
      restgjeld: 1_200_000, totalkostnad: 2_400_000, egenkapital: 1_200_000, verdi: 3_000_000,
      bruttoYield: 10, nettoYield: 8, egenkapitalavkastning: 10, belaaningsgrad: 40,
    });
  });

  it("trekker avdrag fra kontantstrømmen, men ikke fra resultatet før avdrag", () => {
    const tall = beregnNokkeltall({ ...grunn, laan: [laan({ type: "serie" })] });
    expect(tall).toMatchObject({ avdrag: 5_000, laanekostnad: 11_000, kontantstrom: 5_000, resultatForAvdrag: 10_000 });
  });

  it("gir tomme nøkkeltall i stedet for å dele på null når grunnlaget mangler", () => {
    const tall = beregnNokkeltall({ kjopesum: null, sumUtgifter: 0, estimertVerdiNa: null, laan: [], poster: [], iDag: "2026-01-15" });
    expect(tall).toMatchObject({ kontantstrom: 0, bruttoYield: null, nettoYield: null, egenkapitalavkastning: null, belaaningsgrad: null });
    // Fullfinansiert: ingen egenkapital å regne avkastning av. Uten verdianslag brukes totalkostnaden.
    const full = beregnNokkeltall({ ...grunn, estimertVerdiNa: null, laan: [laan({ belop: 2_400_000, type: "avdragsfri" })] });
    expect(full).toMatchObject({ egenkapital: 0, egenkapitalavkastning: null, verdi: 2_400_000, belaaningsgrad: 100 });
  });
});

describe("validering", () => {
  const gyldig: LaanInput = { navn: "Boliglån", belop: 1_000_000, rente: 5.5, type: "annuitet", lopetidAar: 25, startDato: "2026-01-01", termingebyr: 50 };

  it("godtar et vanlig lån og avviser ugyldige felt", () => {
    expect(validerLaan(gyldig)).toBeNull();
    expect(validerLaan({ ...gyldig, navn: " " })).not.toBeNull();
    expect(validerLaan({ ...gyldig, belop: 0 })).not.toBeNull();
    expect(validerLaan({ ...gyldig, belop: 1000.5 })).not.toBeNull();
    expect(validerLaan({ ...gyldig, rente: -1 })).not.toBeNull();
    expect(validerLaan({ ...gyldig, type: "ballong" as never })).toBe("Ugyldig lånetype.");
    expect(validerLaan({ ...gyldig, lopetidAar: 0 })).not.toBeNull();
    expect(validerLaan({ ...gyldig, startDato: "2026-02-30" })).toBe("Ugyldig dato.");
    expect(validerLaan({ ...gyldig, termingebyr: -1 })).not.toBeNull();
  });

  it("godtar en post og avviser ugyldige felt", () => {
    expect(validerPost({ type: "inntekt", navn: "Leie", belop: 12_000, per: "maned" })).toBeNull();
    expect(validerPost({ type: "annet" as never, navn: "Leie", belop: 1, per: "maned" })).not.toBeNull();
    expect(validerPost({ type: "kostnad", navn: "", belop: 1, per: "aar" })).not.toBeNull();
    expect(validerPost({ type: "kostnad", navn: "Forsikring", belop: 0, per: "aar" })).not.toBeNull();
    expect(validerPost({ type: "kostnad", navn: "Forsikring", belop: 1, per: "uke" as never })).not.toBeNull();
  });
});

describe("økonomi i databasen", () => {
  it("lagrer lån og poster per eiendom, summerer utgifter, og lar ikke én eiendom røre en annens", async () => {
    const prisma = await createTestDb();
    const hus = (tittel: string, kjopesum: number) => prisma.bolig.create({ data: { tittel, adresse: "A", by: "Ålesund", type: "leie", beskrivelse: "", kjopesum } });
    const [a, b] = [await hus("Blikkboksen", 820_000), await hus("KJV12", 4_060_000)];
    await prisma.utgift.create({ data: { eiendomId: a.id, dato: new Date("2026-01-01"), kategori: "Maling", belop: 80_000 } });

    const boliglaan = await opprettLaan(prisma, a.id, { navn: " Boliglån ", belop: 600_000, rente: 6, type: "avdragsfri", lopetidAar: 20, startDato: "2026-01-01", termingebyr: 0 });
    const leie = await opprettPost(prisma, a.id, { type: "inntekt", navn: "Leie", belop: 9_000, per: "maned" });
    await opprettPost(prisma, a.id, { type: "kostnad", navn: "Forsikring", belop: 6_000, per: "aar" });

    const [blikk, kjv] = await hentOkonomi(prisma);
    expect(blikk).toMatchObject({ tittel: "Blikkboksen", sumUtgifter: 80_000, laan: [{ navn: "Boliglån", startDato: "2026-01-01" }] });
    expect(kjv).toMatchObject({ tittel: "KJV12", sumUtgifter: 0, laan: [], poster: [] });
    expect(nokkeltallFor(blikk, "2026-06-01")).toMatchObject({
      inntekt: 9_000, drift: 500, renter: 3_000, kontantstrom: 5_500, totalkostnad: 900_000, egenkapital: 300_000, bruttoYield: 12, nettoYield: 11.3,
    });
    expect((await hentOkonomi(prisma, b.id)).map((e) => e.tittel)).toEqual(["KJV12"]);

    // Feil eiendom i kallet: ingenting endres.
    await expect(oppdaterLaan(prisma, b.id, boliglaan.id, { navn: "X", belop: 1, rente: 1, type: "serie", lopetidAar: 1, startDato: "2026-01-01", termingebyr: 0 })).rejects.toThrow(LAAN_FEIL);
    await expect(slettPost(prisma, b.id, leie.id)).rejects.toThrow(POST_FEIL);

    await oppdaterPost(prisma, a.id, leie.id, { type: "inntekt", navn: "Leie", belop: 10_000, per: "maned" });
    await slettLaan(prisma, a.id, boliglaan.id);
    const etter = (await hentOkonomi(prisma, a.id))[0];
    expect(etter.laan).toEqual([]);
    expect(nokkeltallFor(etter, "2026-06-01")).toMatchObject({ inntekt: 10_000, renter: 0, kontantstrom: 9_500 });

    // Sletting av eiendommen tar med seg lån og poster.
    await prisma.utgift.deleteMany({ where: { eiendomId: a.id } });
    await prisma.bolig.delete({ where: { id: a.id } });
    expect(await prisma.okonomipost.count()).toBe(0);
  });
});
