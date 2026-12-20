import { describe, it, expect } from "vitest";
import { createTestDb } from "../tests/helpers/testDb";
import { hentPakker, lagrePakke, slettPakke, validerPakke, forslagMengde, PAKKE_FEIL, type PakkeInput } from "./oppussingspakke";

const gyldig: PakkeInput = { navn: "Tak", enhet: "m2", enhetspris: 1000, standardMengde: null, mengdeFraAreal: true, aktiv: true };

describe("hentPakker", () => {
  it("en ny database har startsettet fra migrasjonen, med «Kjøkken» først", async () => {
    const prisma = await createTestDb();
    // Lest rett fra tabellen, før hentPakker er kalt: startsettet ligger i migrasjonen.
    expect(await prisma.oppussingspakke.count()).toBe(8);
    const pakker = await hentPakker(prisma);
    expect(pakker.map((p) => [p.navn, p.enhet, p.enhetspris, p.standardMengde, p.mengdeFraAreal, p.rekkefolge, p.aktiv])).toEqual([
      ["Kjøkken", "m2", 15000, 10, false, 0, true],
      ["Bad", "stk", 250000, 1, false, 1, true],
      ["Gulv", "m2", 900, null, true, 2, true],
      ["Maling", "m2", 350, null, true, 3, true],
      ["Elektrisk", "m2", 1200, null, true, 4, true],
      ["Vinduer", "stk", 15000, 6, false, 5, true],
      ["Rør", "fast", 80000, null, false, 6, true],
      ["Diverse", "fast", 50000, null, false, 7, true],
    ]);
  });

  it("en slettet pakke kommer ikke tilbake", async () => {
    const prisma = await createTestDb();
    const pakker = await hentPakker(prisma);
    await slettPakke(prisma, pakker[0].id);
    expect(await hentPakker(prisma)).toHaveLength(7);
  });

  it("når alle pakkene er slettet, kommer ingen tilbake", async () => {
    const prisma = await createTestDb();
    for (const p of await hentPakker(prisma)) await slettPakke(prisma, p.id);
    expect(await hentPakker(prisma)).toHaveLength(0);
    expect(await hentPakker(prisma)).toHaveLength(0);
  });

  it("kunAktive utelater inaktive pakker", async () => {
    const prisma = await createTestDb();
    const pakker = await hentPakker(prisma);
    await lagrePakke(prisma, pakker[0].id, { ...gyldig, navn: pakker[0].navn, aktiv: false });
    expect(await hentPakker(prisma, { kunAktive: true })).toHaveLength(7);
  });
});

describe("lagrePakke og slettPakke", () => {
  it("legger ny pakke sist og oppdaterer eksisterende", async () => {
    const prisma = await createTestDb();
    await hentPakker(prisma);
    const { id } = await lagrePakke(prisma, null, gyldig);
    const alle = await hentPakker(prisma);
    expect(alle[alle.length - 1].id).toBe(id);
    await lagrePakke(prisma, id, { ...gyldig, navn: "Nytt tak" });
    expect((await hentPakker(prisma)).find((p) => p.id === id)?.navn).toBe("Nytt tak");
  });

  it("kaster PAKKE_FEIL for manglende id", async () => {
    const prisma = await createTestDb();
    await expect(lagrePakke(prisma, 9999, gyldig)).rejects.toThrow(PAKKE_FEIL);
    await expect(slettPakke(prisma, 9999)).rejects.toThrow(PAKKE_FEIL);
  });

  it("kaster for ugyldig input", async () => {
    const prisma = await createTestDb();
    await expect(lagrePakke(prisma, null, { ...gyldig, navn: "" })).rejects.toThrow();
  });

  it("slettPakke på pakke som er brukt i et scenario beholder scenarioposten", async () => {
    const prisma = await createTestDb();
    const pakker = await hentPakker(prisma);
    const kandidat = await prisma.kandidat.create({ data: { adresse: "Testveien 1" } });
    const scenario = await prisma.scenario.create({ data: { kandidatId: kandidat.id, navn: "A" } });
    const post = await prisma.scenarioPost.create({
      data: { scenarioId: scenario.id, pakkeId: pakker[0].id, navn: "Kjøkken", enhet: "m2", mengde: 10, enhetspris: 15000 },
    });
    await slettPakke(prisma, pakker[0].id);
    const etter = await prisma.scenarioPost.findUnique({ where: { id: post.id } });
    expect(etter).not.toBeNull();
    expect(etter?.pakkeId).toBeNull();
  });
});

describe("validerPakke", () => {
  it("godtar gyldig pakke", () => expect(validerPakke(gyldig)).toBeNull());
  it("avviser tomt navn", () => expect(validerPakke({ ...gyldig, navn: "  " })).not.toBeNull());
  it("avviser for langt navn", () => expect(validerPakke({ ...gyldig, navn: "x".repeat(101) })).not.toBeNull());
  it("avviser negativ pris", () => expect(validerPakke({ ...gyldig, enhetspris: -1 })).not.toBeNull());
  it("avviser desimalpris", () => expect(validerPakke({ ...gyldig, enhetspris: 1.5 })).not.toBeNull());
  it("avviser enhet kg", () => expect(validerPakke({ ...gyldig, enhet: "kg" as never })).not.toBeNull());
  it("avviser standardMengde 0", () => expect(validerPakke({ ...gyldig, standardMengde: 0 })).not.toBeNull());
  it("godtar standardMengde null", () => expect(validerPakke({ ...gyldig, standardMengde: null })).toBeNull());
});

describe("forslagMengde", () => {
  it("fast pris gir 1", () => expect(forslagMengde({ enhet: "fast", standardMengde: 5, mengdeFraAreal: true }, 74)).toBe(1));
  it("fra areal gir BRA-i", () => expect(forslagMengde({ enhet: "m2", standardMengde: null, mengdeFraAreal: true }, 74)).toBe(74));
  it("fra areal uten areal gir 0", () => expect(forslagMengde({ enhet: "m2", standardMengde: null, mengdeFraAreal: true }, null)).toBe(0));
  it("standardMengde brukes ellers", () => expect(forslagMengde({ enhet: "m2", standardMengde: 10, mengdeFraAreal: false }, 74)).toBe(10));
  it("uten standardMengde gir 1", () => expect(forslagMengde({ enhet: "stk", standardMengde: null, mengdeFraAreal: false }, 74)).toBe(1));
});

describe("standardtid", () => {
  it("startsettet har en anslått tid, og tiden kan endres og fjernes", async () => {
    const prisma = await createTestDb();
    const pakker = await hentPakker(prisma);
    expect(pakker.map((p) => p.standardUker)).toEqual([3, 4, 2, 2, 3, 1, 2, 1]);

    await lagrePakke(prisma, pakker[0].id, { ...gyldig, navn: "Kjøkken", standardUker: 5.5 });
    expect((await hentPakker(prisma))[0].standardUker).toBe(5.5);
    await lagrePakke(prisma, pakker[0].id, { ...gyldig, navn: "Kjøkken", standardUker: null });
    expect((await hentPakker(prisma))[0].standardUker).toBeNull();
  });

  it("avviser en tid utenfor 0 til 520 uker", () => {
    expect(validerPakke({ ...gyldig, standardUker: -1 })).toMatch(/uker/);
    expect(validerPakke({ ...gyldig, standardUker: 521 })).toMatch(/uker/);
    expect(validerPakke({ ...gyldig, standardUker: 0 })).toBeNull();
  });
});
