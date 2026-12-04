import { describe, it, expect } from "vitest";
import { createTestDb } from "../tests/helpers/testDb";
import { hentPakker, lagrePakke, slettPakke, validerPakke, forslagMengde, PAKKE_FEIL, type PakkeInput } from "./oppussingspakke";

const gyldig: PakkeInput = { navn: "Tak", enhet: "m2", enhetspris: 1000, standardMengde: null, mengdeFraAreal: true, aktiv: true };

describe("hentPakker", () => {
  it("oppretter startsettet én gang", async () => {
    const prisma = await createTestDb();
    const forste = await hentPakker(prisma);
    expect(forste).toHaveLength(8);
    expect(forste[0].navn).toBe("Kjøkken");
    expect(await hentPakker(prisma)).toHaveLength(8);
  });

  it("en slettet pakke kommer ikke tilbake", async () => {
    const prisma = await createTestDb();
    const pakker = await hentPakker(prisma);
    await slettPakke(prisma, pakker[0].id);
    expect(await hentPakker(prisma)).toHaveLength(7);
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
