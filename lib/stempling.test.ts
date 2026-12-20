import { describe, it, expect } from "vitest";
import { createTestDb } from "../tests/helpers/testDb";
import { UGYLDIG_ANTALL_TIMER, hentTimeforingGrunnlag } from "./timeregistrering";
import {
  avbrytStempling, hentAktivStempling, klokkInn, klokkUt, osloDato, timerFraKlokke,
  ALLEREDE_INNE_FEIL, FOR_LENGE_FEIL, IKKE_INNE_FEIL, PROSJEKT_FEIL,
} from "./stempling";

async function oppsett() {
  const prisma = await createTestDb();
  const eiendom = await prisma.bolig.create({ data: { tittel: "Karl Johns Veg", adresse: "A", by: "Ålesund", type: "salg", beskrivelse: "" } });
  const bad = await prisma.delprosjekt.create({ data: { eiendomId: eiendom.id, navn: "Bad" } });
  const magnus = await prisma.adminUser.create({ data: { brukernavn: "magnus", passord: "x", navn: "Magnus" } });
  const simen = await prisma.adminUser.create({ data: { brukernavn: "simen", passord: "x", navn: "Simen" } });
  return { prisma, bad, magnus, simen };
}

const tid = (iso: string) => new Date(iso);

describe("timerFraKlokke og osloDato", () => {
  it("runder til nærmeste kvarter, og aldri under ett kvarter", () => {
    const start = tid("2026-12-17T07:00:00.000Z");
    expect(timerFraKlokke(start, tid("2026-12-17T07:01:00.000Z"))).toBe(0.25);
    expect(timerFraKlokke(start, tid("2026-12-17T07:22:00.000Z"))).toBe(0.25);
    expect(timerFraKlokke(start, tid("2026-12-17T07:23:00.000Z"))).toBe(0.5);
    expect(timerFraKlokke(start, tid("2026-12-17T14:34:00.000Z"))).toBe(7.5);
  });

  it("bruker norsk dato, også like etter midnatt", () => {
    expect(osloDato(tid("2026-12-16T23:30:00.000Z")).toISOString()).toBe("2026-12-17T00:00:00.000Z");
    expect(osloDato(tid("2026-06-30T21:59:00.000Z")).toISOString()).toBe("2026-06-30T00:00:00.000Z");
  });
});

describe("klokke inn og ut", () => {
  it("fører timene på dagen man klokket inn, med klokkeslettene", async () => {
    const { prisma, bad, magnus } = await oppsett();
    await klokkInn(prisma, { brukerId: magnus.id, delprosjektId: bad.id }, tid("2026-12-17T07:00:00.000Z"));
    expect(await hentAktivStempling(prisma, magnus.id)).toMatchObject({ delprosjektNavn: "Bad", eiendomTittel: "Karl Johns Veg", startet: "2026-12-17T07:00:00.000Z" });

    const ut = await klokkUt(prisma, { brukerId: magnus.id, beskrivelse: " Fliser " }, tid("2026-12-17T14:40:00.000Z"));
    expect(ut).toMatchObject({ antallTimer: 7.75, dato: "2026-12-17" });
    expect(await hentAktivStempling(prisma, magnus.id)).toBeNull();

    const rad = await prisma.timeregistrering.findUniqueOrThrow({ where: { id: ut.id } });
    expect(rad).toMatchObject({ brukerId: magnus.id, delprosjektId: bad.id, antallTimer: 7.75, beskrivelse: "Fliser" });
    expect(rad.klokketInn?.toISOString()).toBe("2026-12-17T07:00:00.000Z");
    expect(rad.klokketUt?.toISOString()).toBe("2026-12-17T14:40:00.000Z");

    const grunnlag = await hentTimeforingGrunnlag(prisma, magnus.id, tid("2026-12-17T00:00:00.000Z"));
    expect(grunnlag.mine[0]).toMatchObject({ klokketInn: "2026-12-17T07:00:00.000Z", klokketUt: "2026-12-17T14:40:00.000Z" });
    expect(grunnlag.timerDenneUken).toBe(7.75);
  });

  it("lar brukeren overstyre timene, og krever det etter over 24 timer", async () => {
    const { prisma, bad, magnus } = await oppsett();
    await klokkInn(prisma, { brukerId: magnus.id, delprosjektId: bad.id }, tid("2026-12-15T07:00:00.000Z"));
    const naa = tid("2026-12-17T08:00:00.000Z");
    await expect(klokkUt(prisma, { brukerId: magnus.id }, naa)).rejects.toThrow(FOR_LENGE_FEIL);
    await expect(klokkUt(prisma, { brukerId: magnus.id, antallTimer: 25 }, naa)).rejects.toThrow(UGYLDIG_ANTALL_TIMER);
    expect(await hentAktivStempling(prisma, magnus.id)).not.toBeNull();

    const ut = await klokkUt(prisma, { brukerId: magnus.id, antallTimer: 6.5 }, naa);
    expect(ut).toMatchObject({ antallTimer: 6.5, dato: "2026-12-15" });
  });

  it("én innstempling per bruker, og hver bruker har sin egen", async () => {
    const { prisma, bad, magnus, simen } = await oppsett();
    const naa = tid("2026-12-17T07:00:00.000Z");
    await klokkInn(prisma, { brukerId: magnus.id, delprosjektId: bad.id }, naa);
    await expect(klokkInn(prisma, { brukerId: magnus.id, delprosjektId: bad.id }, naa)).rejects.toThrow(ALLEREDE_INNE_FEIL);
    await expect(klokkInn(prisma, { brukerId: simen.id, delprosjektId: 9999 }, naa)).rejects.toThrow(PROSJEKT_FEIL);
    await klokkInn(prisma, { brukerId: simen.id, delprosjektId: bad.id }, naa);

    await expect(klokkUt(prisma, { brukerId: simen.id }, tid("2026-12-17T08:00:00.000Z"))).resolves.toMatchObject({ antallTimer: 1 });
    expect(await hentAktivStempling(prisma, magnus.id)).not.toBeNull();
    await expect(klokkUt(prisma, { brukerId: simen.id }, naa)).rejects.toThrow(IKKE_INNE_FEIL);
  });

  it("forkasting fører ingen timer", async () => {
    const { prisma, bad, magnus } = await oppsett();
    await klokkInn(prisma, { brukerId: magnus.id, delprosjektId: bad.id }, tid("2026-12-17T07:00:00.000Z"));
    await avbrytStempling(prisma, magnus.id);
    expect(await hentAktivStempling(prisma, magnus.id)).toBeNull();
    expect(await prisma.timeregistrering.count()).toBe(0);
    await expect(avbrytStempling(prisma, magnus.id)).rejects.toThrow(IKKE_INNE_FEIL);
  });
});
