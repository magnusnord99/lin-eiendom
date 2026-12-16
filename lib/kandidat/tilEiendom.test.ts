import { describe, it, expect } from "vitest";
import { createTestDb } from "../../tests/helpers/testDb";
import { hentOffentligSynligeBoliger } from "../eiendom";
import { SCENARIO_FEIL } from "./kandidat";
import { gjorOmTilEiendom, ALLEREDE_EIENDOM_FEIL, MANGLER_KJOPESUM_FEIL, UGYLDIG_VALG_FEIL } from "./tilEiendom";

type Db = Awaited<ReturnType<typeof createTestDb>>;

async function nyKandidat(prisma: Db, felt: Record<string, unknown> = {}) {
  const kandidat = await prisma.kandidat.create({
    data: {
      adresse: "Testveien 1", poststed: "Bergen", braI: 70, rom: 3, lat: 60.1, lng: 5.2,
      kjopesum: 2_000_000, kommunaleAvgAar: 20_000,
      ...felt,
      scenarier: {
        create: {
          navn: "Total", verdiEtter: 2_600_000, leieMnd: 15_000,
          poster: {
            create: [
              { navn: "Kjøkken", enhet: "stk", mengde: 10, enhetspris: 12_000 },
              { navn: "Gulv", enhet: "m2", mengde: 70, enhetspris: 1_000 },
            ],
          },
        },
      },
    },
    include: { scenarier: true },
  });
  return { id: kandidat.id, scenarioId: kandidat.scenarier[0].id };
}

const IDAG = "2026-12-04";

describe("gjorOmTilEiendom", () => {
  it("oppretter eiendom med lån, poster og delprosjekter", async () => {
    const prisma = await createTestDb();
    const { id, scenarioId } = await nyKandidat(prisma, { omkostninger: 51_000 });
    const { eiendomId } = await gjorOmTilEiendom(prisma, id, { scenarioId, type: "leie" }, IDAG);

    const bolig = await prisma.bolig.findUniqueOrThrow({ where: { id: eiendomId } });
    expect(bolig).toMatchObject({
      kjopsomkostninger: 51_000,
      tittel: "Testveien 1", adresse: "Testveien 1", by: "Bergen", status: "kjopt", type: "leie", aktiv: true,
      kjopesum: 2_000_000, estimertVerdiNa: 2_000_000, estimertVerdiEtterOppussing: 2_600_000,
      budsjettRamme: 190_000, bilder: "[]", storrelse: 70, rom: 3, lat: 60.1, lng: 5.2,
      beskrivelse: "Kjøpt etter vurdering i Kandidater.",
    });

    const laan = await prisma.laan.findMany({ where: { eiendomId } });
    expect(laan).toHaveLength(1);
    expect(laan[0]).toMatchObject({ navn: "Boliglån", belop: 1_700_000, rente: 5.5, type: "annuitet", lopetidAar: 25 });
    expect(laan[0].startDato.toISOString().slice(0, 10)).toBe(IDAG);

    const poster = await prisma.okonomipost.findMany({ where: { eiendomId } });
    expect(poster.map((p) => [p.type, p.navn, p.belop, p.per]).sort()).toEqual([
      ["inntekt", "Leie", 15_000, "maned"],
      ["kostnad", "Kommunale avgifter", 20_000, "aar"],
      // 5 % av leien, som i kalkylen.
      ["kostnad", "Vedlikehold (avsetning)", 750, "maned"],
    ]);

    const delprosjekter = await prisma.delprosjekt.findMany({
      where: { eiendomId }, include: { budsjettposter: true }, orderBy: { id: "asc" },
    });
    expect(delprosjekter.map((d) => [d.navn, d.status, d.budsjett])).toEqual([
      ["Kjøkken", "planlagt", 120_000],
      ["Gulv", "planlagt", 70_000],
    ]);
    expect(delprosjekter[0].budsjettposter).toMatchObject([{ kategori: "Ukategorisert", beskrivelse: "Kjøkken", pris: 12_000, antall: 10 }]);

    const kandidat = await prisma.kandidat.findUniqueOrThrow({ where: { id } });
    expect(kandidat).toMatchObject({ status: "kjopt", eiendomId });
  });

  it("scenario uten oppussing gir ingen delprosjekter og ramme 0, men leie fra første dag", async () => {
    const prisma = await createTestDb();
    const { id, scenarioId } = await nyKandidat(prisma);
    await prisma.scenario.update({ where: { id: scenarioId }, data: { utenOppussing: true } });
    const { eiendomId } = await gjorOmTilEiendom(prisma, id, { scenarioId, type: "leie" }, IDAG);

    expect(await prisma.delprosjekt.count({ where: { eiendomId } })).toBe(0);
    expect((await prisma.bolig.findUniqueOrThrow({ where: { id: eiendomId } })).budsjettRamme).toBe(0);
    const leie = await prisma.okonomipost.findFirst({ where: { eiendomId, type: "inntekt" } });
    expect(leie).toMatchObject({ navn: "Leie", belop: 15_000 });
  });

  it("salg gir ingen leieinntekt", async () => {
    const prisma = await createTestDb();
    const { id, scenarioId } = await nyKandidat(prisma);
    const { eiendomId } = await gjorOmTilEiendom(prisma, id, { scenarioId, type: "salg" }, IDAG);
    expect(await prisma.okonomipost.count({ where: { eiendomId, type: "inntekt" } })).toBe(0);
    expect((await prisma.bolig.findUniqueOrThrow({ where: { id: eiendomId } })).type).toBe("salg");
  });

  it("eiendommen er ikke offentlig synlig", async () => {
    const prisma = await createTestDb();
    const { id, scenarioId } = await nyKandidat(prisma);
    await gjorOmTilEiendom(prisma, id, { scenarioId, type: "leie" }, IDAG);
    expect(await hentOffentligSynligeBoliger(prisma)).toEqual([]);
  });

  it("kan ikke gjøres om to ganger", async () => {
    const prisma = await createTestDb();
    const { id, scenarioId } = await nyKandidat(prisma);
    await gjorOmTilEiendom(prisma, id, { scenarioId, type: "leie" }, IDAG);
    await expect(gjorOmTilEiendom(prisma, id, { scenarioId, type: "leie" }, IDAG)).rejects.toThrow(ALLEREDE_EIENDOM_FEIL);
    expect(await prisma.bolig.count()).toBe(1);
  });

  it("to samtidige omgjøringer gir én eiendom og én avvisning", async () => {
    const prisma = await createTestDb();
    const { id, scenarioId } = await nyKandidat(prisma);
    const kall = () => gjorOmTilEiendom(prisma, id, { scenarioId, type: "leie" }, IDAG);
    const resultat = await Promise.allSettled([kall(), kall()]);
    expect(resultat.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const avvist = resultat.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(avvist).toHaveLength(1);
    expect((avvist[0].reason as Error).message).toBe(ALLEREDE_EIENDOM_FEIL);
    expect(await prisma.bolig.count()).toBe(1);
    expect(await prisma.laan.count()).toBe(1);
    expect(await prisma.delprosjekt.count()).toBe(2);
    expect(await prisma.okonomipost.count()).toBe(3);
  });

  it("ukjent scenario eller scenario fra en annen kandidat gir SCENARIO_FEIL og oppretter ingenting", async () => {
    const prisma = await createTestDb();
    const a = await nyKandidat(prisma);
    const b = await nyKandidat(prisma, { adresse: "Annen vei 2" });
    await expect(gjorOmTilEiendom(prisma, a.id, { scenarioId: 9999, type: "leie" }, IDAG)).rejects.toThrow(SCENARIO_FEIL);
    await expect(gjorOmTilEiendom(prisma, a.id, { scenarioId: b.scenarioId, type: "leie" }, IDAG)).rejects.toThrow(SCENARIO_FEIL);
    expect(await prisma.bolig.count()).toBe(0);
    expect(await prisma.delprosjekt.count()).toBe(0);
    expect(await prisma.kandidat.count({ where: { eiendomId: { not: null } } })).toBe(0);
    expect((await prisma.kandidat.findUniqueOrThrow({ where: { id: a.id } })).status).toBe("ny");
  });

  it("uten kjøpesum og prisantydning kastes MANGLER_KJOPESUM_FEIL og ingenting opprettes", async () => {
    const prisma = await createTestDb();
    const { id, scenarioId } = await nyKandidat(prisma, { kjopesum: null, prisantydning: null });
    await expect(gjorOmTilEiendom(prisma, id, { scenarioId, type: "leie" }, IDAG)).rejects.toThrow(MANGLER_KJOPESUM_FEIL);
    expect(await prisma.bolig.count()).toBe(0);
    expect((await prisma.kandidat.findUniqueOrThrow({ where: { id } })).status).toBe("ny");
  });

  it("bruker prisantydning når kjøpesum mangler, og lager ikke lån når beløpet er 0", async () => {
    const prisma = await createTestDb();
    const a = await nyKandidat(prisma, { kjopesum: null, prisantydning: 1_000_000 });
    const r = await gjorOmTilEiendom(prisma, a.id, { scenarioId: a.scenarioId, type: "leie" }, IDAG);
    expect((await prisma.bolig.findUniqueOrThrow({ where: { id: r.eiendomId } })).kjopesum).toBe(1_000_000);

    const b = await nyKandidat(prisma, { belaaningsgrad: 0 });
    const r2 = await gjorOmTilEiendom(prisma, b.id, { scenarioId: b.scenarioId, type: "leie" }, IDAG);
    expect(await prisma.laan.count({ where: { eiendomId: r2.eiendomId } })).toBe(0);
  });

  it("gjettet leie gir ingen leieinntekt, men kostnadspostene opprettes", async () => {
    const prisma = await createTestDb();
    const { id, scenarioId } = await nyKandidat(prisma);
    await prisma.scenario.update({ where: { id: scenarioId }, data: { leieMnd: null } });
    const { eiendomId } = await gjorOmTilEiendom(prisma, id, { scenarioId, type: "leie" }, IDAG);
    const poster = await prisma.okonomipost.findMany({ where: { eiendomId } });
    expect(poster.map((p) => [p.type, p.navn, p.belop, p.per])).toEqual([["kostnad", "Kommunale avgifter", 20_000, "aar"]]);
    expect((await prisma.bolig.findUniqueOrThrow({ where: { id: eiendomId } })).type).toBe("leie");
  });

  it("satt leie gir leieinntekt som før", async () => {
    const prisma = await createTestDb();
    const { id, scenarioId } = await nyKandidat(prisma);
    const { eiendomId } = await gjorOmTilEiendom(prisma, id, { scenarioId, type: "leie" }, IDAG);
    const inntekt = await prisma.okonomipost.findMany({ where: { eiendomId, type: "inntekt" } });
    expect(inntekt.map((p) => [p.navn, p.belop, p.per])).toEqual([["Leie", 15_000, "maned"]]);
  });

  it("gjettet verdi etter oppussing føres ikke over", async () => {
    const prisma = await createTestDb();
    const { id, scenarioId } = await nyKandidat(prisma);
    await prisma.scenario.update({ where: { id: scenarioId }, data: { verdiEtter: null } });
    const { eiendomId } = await gjorOmTilEiendom(prisma, id, { scenarioId, type: "salg" }, IDAG);
    const bolig = await prisma.bolig.findUniqueOrThrow({ where: { id: eiendomId } });
    expect(bolig.estimertVerdiEtterOppussing).toBeNull();
    expect(bolig.kjopesum).toBe(2_000_000);
  });

  it("ugyldig type gir UGYLDIG_VALG_FEIL og oppretter ingenting", async () => {
    const prisma = await createTestDb();
    const { id, scenarioId } = await nyKandidat(prisma);
    await expect(gjorOmTilEiendom(prisma, id, { scenarioId, type: "utleie" as never }, IDAG)).rejects.toThrow(UGYLDIG_VALG_FEIL);
    expect(UGYLDIG_VALG_FEIL).toBe("Ugyldig valg.");
    expect(await prisma.bolig.count()).toBe(0);
    expect(await prisma.okonomipost.count()).toBe(0);
    expect((await prisma.kandidat.findUniqueOrThrow({ where: { id } })).status).toBe("ny");
  });

  it("annonsebilder følger ikke med", async () => {
    const prisma = await createTestDb();
    const { id, scenarioId } = await nyKandidat(prisma, { bilder: JSON.stringify(["https://images.finncdn.no/a.jpg"]) });
    const { eiendomId } = await gjorOmTilEiendom(prisma, id, { scenarioId, type: "leie" }, IDAG);
    expect((await prisma.bolig.findUniqueOrThrow({ where: { id: eiendomId } })).bilder).toBe("[]");
  });
});
