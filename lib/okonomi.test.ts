import { describe, it, expect } from "vitest";
import { createTestDb } from "../tests/helpers/testDb";
import {
  beregnLaan, beregnNokkeltall, helemaneder, validerLaan, validerPost, hentOkonomi, nokkeltallFor,
  opprettLaan, oppdaterLaan, slettLaan, opprettPost, oppdaterPost, slettPost, LAAN_FEIL, POST_FEIL,
  beregnPrognose, summerPrognoser, forstePlussManed, erAktiv, harKommendePoster,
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

  it("regner kjøpsomkostningene med i totalkostnaden, egenkapitalen og yielden", () => {
    const tall = beregnNokkeltall({ ...grunn, kjopsomkostninger: 100_000 });
    // 240 000 i årsleie av 2 500 000, og 192 000 etter drift.
    expect(tall).toMatchObject({ totalkostnad: 2_500_000, egenkapital: 1_300_000, bruttoYield: 9.6, nettoYield: 7.7 });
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

describe("poster med datoer", () => {
  const leie = { type: "inntekt", navn: "Leie", belop: 12_000, per: "maned", fraDato: "2027-03-01", sikkerhet: "forventet" };
  const forsikring = { type: "kostnad", navn: "Forsikring", belop: 6_000, per: "aar" };

  it("en post løper fra og med fra-datoen til og med til-datoen, og engangsposter løper aldri", () => {
    expect(erAktiv({ per: "maned" }, "2026-12-04")).toBe(true);
    expect(erAktiv({ per: "maned", fraDato: "2027-03-01" }, "2027-02-28")).toBe(false);
    expect(erAktiv({ per: "maned", fraDato: "2027-03-01" }, "2027-03-01")).toBe(true);
    expect(erAktiv({ per: "maned", tilDato: "2027-03-31" }, "2027-03-31")).toBe(true);
    expect(erAktiv({ per: "maned", tilDato: "2027-03-31" }, "2027-04-01")).toBe(false);
    expect(erAktiv({ per: "engang", fraDato: "2026-12-04" }, "2026-12-04")).toBe(false);
  });

  it("nøkkeltallene regner bare med det som løper i dag, og med kommende poster når det bes om", () => {
    const grunnlag = { kjopesum: 2_000_000, sumUtgifter: 400_000, estimertVerdiNa: null, laan: [], poster: [leie, forsikring], iDag: "2026-12-04" };
    const na = beregnNokkeltall(grunnlag);
    expect(na).toMatchObject({ inntekt: 0, drift: 500, kontantstrom: -500, bruttoYield: 0 });
    const kommende = beregnNokkeltall({ ...grunnlag, medKommende: true });
    expect(kommende).toMatchObject({ inntekt: 12_000, drift: 500, kontantstrom: 11_500, bruttoYield: 6 });
    // En post som er avsluttet teller ikke, heller ikke som kommende.
    const avsluttet = beregnNokkeltall({ ...grunnlag, poster: [{ ...leie, fraDato: "2025-01-01", tilDato: "2026-11-30" }], medKommende: true });
    expect(avsluttet.inntekt).toBe(0);
  });

  it("validerer datoer, sikkerhet og notat", () => {
    const post = { type: "inntekt" as const, navn: "Leie", belop: 12_000, per: "maned" as const };
    expect(validerPost({ ...post, fraDato: "2027-03-01", tilDato: "2028-02-29", sikkerhet: "forventet", notat: "Etter oppussing" })).toBeNull();
    expect(validerPost({ ...post, fraDato: "2027-02-30" })).not.toBeNull();
    expect(validerPost({ ...post, fraDato: "2027-03-01", tilDato: "2027-02-28" })).not.toBeNull();
    expect(validerPost({ ...post, sikkerhet: "kanskje" as never })).not.toBeNull();
    expect(validerPost({ ...post, notat: "x".repeat(501) })).not.toBeNull();
    expect(validerPost({ ...post, per: "engang" })).not.toBeNull();
    expect(validerPost({ ...post, per: "engang", fraDato: "2027-03-01" })).toBeNull();
  });
});

describe("beregnPrognose med planlagt salg", () => {
  const l = laan({ type: "avdragsfri", belop: 1_000_000, rente: 6, startDato: "2026-01-01", termingebyr: 0 });
  const leie = { type: "inntekt" as const, navn: "Leie", belop: 10_000, per: "maned" as const, fraDato: null, tilDato: null };

  it("innfrir lånet i salgsmåneden og stopper alt etterpå", () => {
    const p = beregnPrognose({ laan: [l], poster: [leie], iDag: "2026-12-17", maneder: 5, salg: { dato: "2027-02-17", sum: 3_000_000, kostnadProsent: 2 } });
    // Før salget: leie inn, renter ut.
    expect(p[1]).toMatchObject({ maned: "2027-01", inntekt: 10_000, renter: 5_000, salg: 0, kontantstrom: 5_000 });
    // Salgsmåneden: vanlig måned pluss 3 000 000 − 2 % − 1 000 000 i lån.
    expect(p[2]).toMatchObject({ maned: "2027-02", inntekt: 10_000, renter: 5_000, salg: 1_940_000, kontantstrom: 1_945_000 });
    expect(p[2].hendelser).toContain("Salg, lånene innfris");
    // Etter salget: ingenting, og akkumulert står stille.
    expect(p[3]).toMatchObject({ maned: "2027-03", inntekt: 0, renter: 0, avdrag: 0, salg: 0, kontantstrom: 0, akkumulert: p[2].akkumulert });
    expect(p[4].akkumulert).toBe(p[2].akkumulert);
  });

  it("et salg teller ikke som første måned i pluss, men summeres på tvers av boliger", () => {
    const utenLeie = beregnPrognose({ laan: [l], poster: [], iDag: "2026-12-17", maneder: 4, salg: { dato: "2027-02-17", sum: 3_000_000 } });
    expect(forstePlussManed(utenLeie)).toBeNull();
    const annen = beregnPrognose({ laan: [l], poster: [], iDag: "2026-12-17", maneder: 4 });
    const samlet = summerPrognoser([{ tittel: "A", maneder: utenLeie }, { tittel: "B", maneder: annen }]);
    expect(samlet[2]).toMatchObject({ salg: 2_000_000, renter: 10_000, kontantstrom: 1_990_000 });
    expect(samlet[3]).toMatchObject({ salg: 0, renter: 5_000, kontantstrom: -5_000 });
    expect(samlet[2].hendelser).toContain("A: Salg, lånene innfris");
  });

  it("en bolig som alt er solgt gir bare tomme måneder", () => {
    const p = beregnPrognose({ laan: [l], poster: [leie], iDag: "2026-12-17", maneder: 2, salg: { dato: "2026-11-30", sum: 3_000_000 } });
    expect(p.map((m) => m.kontantstrom)).toEqual([0, 0]);
  });
});

describe("beregnPrognose", () => {
  it("legger leie fra startmåneden, årsbeløp hver måned og engangsposter i sin måned", () => {
    const prognose = beregnPrognose({
      laan: [],
      poster: [
        { type: "inntekt", navn: "Leie", belop: 12_000, per: "maned", fraDato: "2027-02-15", sikkerhet: "forventet" },
        { type: "inntekt", navn: "Leie hybel", belop: 5_000, per: "maned", tilDato: "2027-01-31" },
        { type: "kostnad", navn: "Forsikring", belop: 6_000, per: "aar" },
        { type: "kostnad", navn: "Megler", belop: 20_000, per: "engang", fraDato: "2027-01-10" },
        { type: "inntekt", navn: "Gammel engang", belop: 99_000, per: "engang", fraDato: "2026-11-01" },
      ],
      iDag: "2026-12-04",
      maneder: 4,
    });
    expect(prognose.map((m) => m.maned)).toEqual(["2026-12", "2027-01", "2027-02", "2027-03"]);
    expect(prognose.map((m) => m.inntekt)).toEqual([5_000, 5_000, 12_000, 12_000]);
    expect(prognose.map((m) => m.inntektAvtalt)).toEqual([5_000, 5_000, 0, 0]);
    expect(prognose.map((m) => m.drift)).toEqual([500, 20_500, 500, 500]);
    expect(prognose.map((m) => m.kontantstrom)).toEqual([4_500, -15_500, 11_500, 11_500]);
    expect(prognose.map((m) => m.akkumulert)).toEqual([4_500, -11_000, 500, 12_000]);
    expect(prognose[1].hendelser).toEqual(["Leie hybel slutter", "Megler"]);
    expect(prognose[2].hendelser).toEqual(["Leie starter"]);
    expect(forstePlussManed(prognose)).toBe("2026-12");
  });

  it("betaler lånets terminer fra måneden etter utbetaling, med fallende renter på serielån", () => {
    // 1,2 mill. serielån over 20 år til 6 %: avdrag 5 000, renter 6 000 første termin og 5 975 andre.
    const prognose = beregnPrognose({ laan: [laan({ type: "serie", startDato: "2027-01-15", termingebyr: 50 })], poster: [], iDag: "2026-12-04", maneder: 4 });
    expect(prognose.map((m) => m.avdrag)).toEqual([0, 0, 5_000, 5_000]);
    expect(prognose.map((m) => m.renter)).toEqual([0, 0, 6_000, 5_975]);
    expect(prognose.map((m) => m.gebyr)).toEqual([0, 0, 50, 50]);
    expect(prognose[3].kontantstrom).toBe(-11_025);
    expect(forstePlussManed(prognose)).toBeNull();
  });

  it("stemmer med nøkkeltallene for et lån som løper, og stopper når lånet er nedbetalt", () => {
    const l = laan({ startDato: "2026-01-15" });
    const prognose = beregnPrognose({ laan: [l], poster: [], iDag: "2027-01-20", maneder: 2 });
    // Terminen som forfaller 15.02.2027 er den som er «neste» per 20.01.2027.
    const neste = beregnLaan(l, "2027-01-20");
    expect(prognose[1].renter).toBe(neste.renter);
    expect(prognose[1].avdrag).toBe(neste.avdrag);

    const kort = beregnPrognose({ laan: [laan({ lopetidAar: 1, startDato: "2026-01-15" })], poster: [], iDag: "2026-12-04", maneder: 3 });
    expect(kort.map((m) => m.avdrag > 0)).toEqual([true, true, false]);
  });

  it("summerer prognoser for flere eiendommer og merker hendelsene med eiendommen", () => {
    const a = beregnPrognose({ laan: [], poster: [{ type: "inntekt", navn: "Leie", belop: 10_000, per: "maned", fraDato: "2027-01-01" }], iDag: "2026-12-04", maneder: 2 });
    const b = beregnPrognose({ laan: [], poster: [{ type: "kostnad", navn: "Strøm", belop: 1_000, per: "maned" }], iDag: "2026-12-04", maneder: 2 });
    const sum = summerPrognoser([{ tittel: "A", maneder: a }, { tittel: "B", maneder: b }]);
    expect(sum.map((m) => m.kontantstrom)).toEqual([-1_000, 9_000]);
    expect(sum.map((m) => m.akkumulert)).toEqual([-1_000, 8_000]);
    expect(sum[1].hendelser).toEqual(["A: Leie starter"]);
    expect(summerPrognoser([])).toEqual([]);
  });
});

describe("poster med datoer i databasen", () => {
  it("lagrer og leser periode, sikkerhet og notat, og eldre poster løper som før", async () => {
    const prisma = await createTestDb();
    const bolig = await prisma.bolig.create({ data: { tittel: "Leilighet", adresse: "Gata 1", by: "Ålesund", type: "leie", beskrivelse: "x", kjopesum: 2_000_000 } });
    await opprettPost(prisma, bolig.id, { type: "kostnad", navn: "Forsikring", belop: 6_000, per: "aar" });
    const leie = await opprettPost(prisma, bolig.id, {
      type: "inntekt", navn: "Leie", belop: 12_000, per: "maned", fraDato: "2027-03-01", tilDato: "2030-02-28", sikkerhet: "forventet", notat: "  Etter oppussing ",
    });
    await opprettPost(prisma, bolig.id, { type: "inntekt", navn: "Depositum", belop: 36_000, per: "engang", fraDato: "2027-03-01", tilDato: "2027-04-01" });

    const [eiendom] = await hentOkonomi(prisma, bolig.id);
    expect(eiendom.poster).toEqual([
      expect.objectContaining({ navn: "Forsikring", fraDato: null, tilDato: null, sikkerhet: "avtalt", notat: null }),
      expect.objectContaining({ navn: "Leie", fraDato: "2027-03-01", tilDato: "2030-02-28", sikkerhet: "forventet", notat: "Etter oppussing" }),
      // En engangspost har ingen til-dato.
      expect.objectContaining({ navn: "Depositum", per: "engang", fraDato: "2027-03-01", tilDato: null }),
    ]);
    expect(harKommendePoster(eiendom, "2026-12-04")).toBe(true);
    expect(harKommendePoster(eiendom, "2027-03-01")).toBe(false);
    expect(nokkeltallFor(eiendom, "2026-12-04").inntekt).toBe(0);
    expect(nokkeltallFor(eiendom, "2026-12-04", 0, true).inntekt).toBe(12_000);

    await oppdaterPost(prisma, bolig.id, leie.id, { type: "inntekt", navn: "Leie", belop: 13_000, per: "maned" });
    const [etter] = await hentOkonomi(prisma, bolig.id);
    expect(etter.poster[1]).toMatchObject({ belop: 13_000, fraDato: null, tilDato: null, sikkerhet: "avtalt", notat: null });
    await prisma.$disconnect();
  });
});
