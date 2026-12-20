import { describe, it, expect } from "vitest";
import { createTestDb } from "../tests/helpers/testDb";
import { byggBurnup, hentProsjektoversikt } from "./oversikt";

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

describe("byggBurnup", () => {
  const grunnlag = {
    start: d("2025-08-15"),
    planlagtFerdig: d("2025-10-10"), // 4 perioder à 14 dager
    planlagtUtgift: 40000,
    planlagteTimer: 100,
  };

  it("fordeler planen jevnt og akkumulerer faktisk forbruk per 14-dagersperiode", () => {
    const punkter = byggBurnup({
      ...grunnlag,
      utgifter: [
        { dato: d("2025-08-19"), belop: 890.1 },
        { dato: d("2025-08-29"), belop: 100 }, // på periodegrensen: teller i periode 1
        { dato: d("2025-09-01"), belop: 1000 },
      ],
      timer: [
        { dato: d("2025-08-20"), antallTimer: 42 },
        { dato: d("2025-09-30"), antallTimer: 8 },
      ],
      naa: d("2025-10-10"),
    });

    expect(punkter.map((p) => p.dato)).toEqual(["2025-08-29", "2025-09-12", "2025-09-26", "2025-10-10"]);
    expect(punkter.map((p) => p.planlagtUtgift)).toEqual([10000, 20000, 30000, 40000]);
    expect(punkter.map((p) => p.planlagteTimer)).toEqual([25, 50, 75, 100]);
    expect(punkter.map((p) => p.faktiskUtgift)).toEqual([990.1, 1990.1, 1990.1, 1990.1]);
    expect(punkter.map((p) => p.faktiskeTimer)).toEqual([42, 42, 42, 50]);
  });

  it("lar faktisk være null for perioder som ikke er påbegynt", () => {
    const punkter = byggBurnup({ ...grunnlag, utgifter: [], timer: [], naa: d("2025-09-01") });
    expect(punkter.map((p) => p.faktiskUtgift)).toEqual([0, 0, null, null]);
  });

  it("fortsetter forbi planlagt ferdig-dato når det fortsatt føres utgifter, med planen flat", () => {
    const punkter = byggBurnup({
      ...grunnlag,
      utgifter: [{ dato: d("2025-11-01"), belop: 50000 }],
      timer: [],
      naa: d("2025-11-02"),
    });
    expect(punkter).toHaveLength(6);
    expect(punkter[5]).toMatchObject({ dato: "2025-11-07", planlagtUtgift: 40000, faktiskUtgift: 50000 });
  });
});

describe("hentProsjektoversikt", () => {
  it("returnerer null for en eiendom som ikke finnes", async () => {
    const prisma = await createTestDb();
    expect(await hentProsjektoversikt(prisma, 999)).toBeNull();
  });

  it("regner nøkkeltall, driftskonto og andeler som i regnearkets oversikt", async () => {
    const prisma = await createTestDb();
    const eiendom = await prisma.bolig.create({
      data: {
        tittel: "A", adresse: "A", by: "Ålesund", type: "salg", beskrivelse: "",
        kjopesum: 4_000_000, estimertVerdiEtterOppussing: 7_000_000, budsjettRamme: 1_000_000, estimerteTimer: 800,
        prosjektStart: d("2025-08-15"), planlagtFerdig: d("2025-09-12"),
      },
    });
    const magnus = await prisma.adminUser.create({ data: { brukernavn: "magnus", passord: "x", navn: "Magnus" } });
    const oskar = await prisma.adminUser.create({ data: { brukernavn: "oskar", passord: "x", navn: "Oskar" } });
    const bad = await prisma.delprosjekt.create({ data: { eiendomId: eiendom.id, navn: "Bad", budsjett: 300_000 } });

    await prisma.kapitalinnskudd.createMany({
      data: [
        { eiendomId: eiendom.id, brukerId: magnus.id, dato: d("2025-08-19"), belop: 100_000 },
        { eiendomId: eiendom.id, brukerId: null, dato: d("2025-08-20"), belop: 300_000 },
      ],
    });
    await prisma.utgift.createMany({
      data: [
        { eiendomId: eiendom.id, delprosjektId: bad.id, dato: d("2025-08-20"), kategori: "Fliser", belop: 25_000.5 },
        { eiendomId: eiendom.id, delprosjektId: bad.id, dato: d("2025-08-21"), kategori: "Dusj", belop: 75_000, betaltAvBrukerId: oskar.id },
      ],
    });
    await prisma.timeregistrering.createMany({
      data: [
        { delprosjektId: bad.id, brukerId: magnus.id, dato: d("2025-08-20"), antallTimer: 30 },
        { delprosjektId: bad.id, brukerId: oskar.id, dato: d("2025-08-20"), antallTimer: 10 },
      ],
    });

    const o = (await hentProsjektoversikt(prisma, eiendom.id, d("2025-09-01")))!;

    expect(o.planlagteKostnader).toBe(300_000);
    expect(o.totalUtgifter).toBe(100_000.5);
    // 7 000 000 − 175 000 salgskostnad (2,5 %) − 4 000 000 − max(300 000 budsjett, 100 000,50 faktisk)
    expect(o.estimertFortjeneste).toBe(2_525_000);
    expect(o.resultat).toMatchObject({ salgskostnad: 175_000, salgskostnadEstimert: true, kjopsomkostninger: 0, finanskostnad: 0 });
    expect(o.fortjenesteErEstimat).toBe(true);
    expect(o.totaleTimer).toBe(40);
    // Innbetalt 400 000 (inkl. lånet) − 25 000,50 betalt fra driftskonto. Oskars utlegg trekkes ikke.
    expect(o.driftskonto).toEqual({ innbetalt: 400_000, betaltFraDriftskonto: 25_000.5, saldo: 374_999.5 });
    expect(o.totalInvestert).toBe(175_000);

    const m = o.perEier.find((p) => p.brukerNavn === "Magnus")!;
    const os = o.perEier.find((p) => p.brukerNavn === "Oskar")!;
    expect(m).toMatchObject({ innskudd: 100_000, utlegg: 0, investert: 100_000, timer: 30 });
    expect(os).toMatchObject({ innskudd: 0, utlegg: 75_000, investert: 75_000, timer: 10 });
    expect(m.kapitalandelProsent).toBeCloseTo(57.142857);
    expect(m.timeandelProsent).toBeCloseTo(75);

    expect(o.burnup?.map((p) => p.faktiskUtgift)).toEqual([100_000.5, 100_000.5]);
    expect(o.burnupMangler).toBeNull();
  });

  it("trekker kostnadsrammen fra estimert fortjeneste når ingen delprosjekter er budsjettert", async () => {
    const prisma = await createTestDb();
    const eiendom = await prisma.bolig.create({
      data: { tittel: "V", adresse: "V", by: "Ålesund", type: "salg", beskrivelse: "", kjopesum: 3_000_000, estimertVerdiEtterOppussing: 4_500_000, budsjettRamme: 800_000 },
    });
    const o = (await hentProsjektoversikt(prisma, eiendom.id))!;
    expect(o.planlagteKostnader).toBe(0);
    // 4 500 000 − 2,5 % salgskostnad (112 500) − 3 000 000 − kostnadsrammen 800 000
    expect(o.estimertFortjeneste).toBe(587_500);
  });

  it("forklarer hvorfor burn-up mangler når prosjektperioden ikke er satt", async () => {
    const prisma = await createTestDb();
    const eiendom = await prisma.bolig.create({ data: { tittel: "A", adresse: "A", by: "Ålesund", type: "salg", beskrivelse: "" } });
    const o = (await hentProsjektoversikt(prisma, eiendom.id))!;
    expect(o.burnup).toBeNull();
    expect(o.burnupMangler).toContain("prosjektstart");
    expect(o.estimertFortjeneste).toBeNull();
  });
});
