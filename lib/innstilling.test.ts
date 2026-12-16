import { describe, it, expect } from "vitest";
import { createTestDb } from "../tests/helpers/testDb";
import { hentInnstilling, oppdaterInnstilling, INNSTILLING_FEIL, hentKalkyleStandard, oppdaterKalkyleStandard, KALKYLE_FEIL, type KalkyleStandard } from "./innstilling";

describe("hentInnstilling", () => {
  it("oppretter raden med standardverdier {10, 10} på en fersk database", async () => {
    const prisma = await createTestDb();

    const innstilling = await hentInnstilling(prisma);

    expect(innstilling).toEqual({ arbeidstimerAndelProsent: 10, kapitalAndelProsent: 10 });
  });

  it("returnerer samme rad uendret ved andre kall (nullstiller ikke til standardverdier)", async () => {
    const prisma = await createTestDb();

    await oppdaterInnstilling(prisma, { arbeidstimerAndelProsent: 15, kapitalAndelProsent: 5 });
    const forste = await hentInnstilling(prisma);
    const andre = await hentInnstilling(prisma);

    expect(forste).toEqual({ arbeidstimerAndelProsent: 15, kapitalAndelProsent: 5 });
    expect(andre).toEqual({ arbeidstimerAndelProsent: 15, kapitalAndelProsent: 5 });
  });
});

describe("oppdaterInnstilling", () => {
  it("lagrer gyldige prosentandeler, og en etterfølgende hentInnstilling returnerer dem", async () => {
    const prisma = await createTestDb();

    await oppdaterInnstilling(prisma, { arbeidstimerAndelProsent: 15, kapitalAndelProsent: 5 });

    expect(await hentInnstilling(prisma)).toEqual({ arbeidstimerAndelProsent: 15, kapitalAndelProsent: 5 });
  });

  it("kaster feil når summen overstiger 100", async () => {
    const prisma = await createTestDb();

    await expect(
      oppdaterInnstilling(prisma, { arbeidstimerAndelProsent: 60, kapitalAndelProsent: 60 })
    ).rejects.toThrow(INNSTILLING_FEIL);

    expect(await hentInnstilling(prisma)).toEqual({ arbeidstimerAndelProsent: 10, kapitalAndelProsent: 10 });
  });

  it("kaster feil for en negativ verdi", async () => {
    const prisma = await createTestDb();

    await expect(
      oppdaterInnstilling(prisma, { arbeidstimerAndelProsent: -1, kapitalAndelProsent: 10 })
    ).rejects.toThrow(INNSTILLING_FEIL);
  });

  it("kaster feil for en verdi over 100", async () => {
    const prisma = await createTestDb();

    await expect(
      oppdaterInnstilling(prisma, { arbeidstimerAndelProsent: 101, kapitalAndelProsent: 0 })
    ).rejects.toThrow(INNSTILLING_FEIL);
  });

  it("tillater en sum på nøyaktig 100 (grensetilfellet er gyldig)", async () => {
    const prisma = await createTestDb();

    await oppdaterInnstilling(prisma, { arbeidstimerAndelProsent: 50, kapitalAndelProsent: 50 });

    expect(await hentInnstilling(prisma)).toEqual({ arbeidstimerAndelProsent: 50, kapitalAndelProsent: 50 });
  });

  it("sprer ikke kall-input direkte inn i Prisma-skrivingen (ignorerer ekstra felt som id)", async () => {
    const prisma = await createTestDb();

    const kallMedEkstraFelt = { arbeidstimerAndelProsent: 20, kapitalAndelProsent: 30, id: 2 };
    await oppdaterInnstilling(prisma, kallMedEkstraFelt as never);

    expect(await hentInnstilling(prisma)).toEqual({ arbeidstimerAndelProsent: 20, kapitalAndelProsent: 30 });
    expect(await prisma.innstilling.count()).toBe(1);
    expect(await prisma.innstilling.findUnique({ where: { id: 2 } })).toBeNull();
  });
});

describe("kalkylestandard", () => {
  const standard: KalkyleStandard = {
    rente: 5.5, belaaningsgrad: 85, lopetidAar: 25, salgskostnadProsent: 2.5,
    skattProsent: 22, ledighetProsent: 5, vedlikeholdProsent: 5, leiePerM2: 200,
  };

  it("leser standardverdiene fra en fersk database", async () => {
    const prisma = await createTestDb();
    expect(await hentKalkyleStandard(prisma)).toEqual(standard);
  });

  it("lagrer oppdaterte verdier og lar fordelingsnøkkelen være urørt", async () => {
    const prisma = await createTestDb();
    const ny = { ...standard, rente: 6.1, lopetidAar: 30, leiePerM2: 250 };
    await oppdaterKalkyleStandard(prisma, ny);
    expect(await hentKalkyleStandard(prisma)).toEqual(ny);
    expect(await hentInnstilling(prisma)).toEqual({ arbeidstimerAndelProsent: 10, kapitalAndelProsent: 10 });
  });

  it("oppdaterInnstilling rører ikke kalkylekolonnene", async () => {
    const prisma = await createTestDb();
    await oppdaterKalkyleStandard(prisma, { ...standard, rente: 7 });
    await oppdaterInnstilling(prisma, { arbeidstimerAndelProsent: 20, kapitalAndelProsent: 20 });
    expect((await hentKalkyleStandard(prisma)).rente).toBe(7);
  });

  it("kaster KALKYLE_FEIL for ugyldige verdier", async () => {
    const prisma = await createTestDb();
    await expect(oppdaterKalkyleStandard(prisma, { ...standard, rente: 101 })).rejects.toThrow(KALKYLE_FEIL);
    await expect(oppdaterKalkyleStandard(prisma, { ...standard, lopetidAar: 0 })).rejects.toThrow(KALKYLE_FEIL);
    await expect(oppdaterKalkyleStandard(prisma, { ...standard, leiePerM2: -1 })).rejects.toThrow(KALKYLE_FEIL);
    await expect(oppdaterKalkyleStandard(prisma, { ...standard, skattProsent: Number.NaN })).rejects.toThrow(KALKYLE_FEIL);
  });
});
