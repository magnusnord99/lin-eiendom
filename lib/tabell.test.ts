import { describe, it, expect } from "vitest";
import { createTestDb } from "../tests/helpers/testDb";
import {
  normaliserTabell,
  tolkTall,
  kolonneSum,
  opprettTabell,
  oppdaterTabell,
  slettTabell,
  hentTabellerForEiendom,
  TABELL_KONFLIKT,
  TABELL_FEIL,
  type TabellInnhold,
} from "./tabell";

const handleliste: TabellInnhold = {
  navn: "Handleliste",
  kolonner: ["Butikk", "Vare"],
  rader: [{ ferdig: false, celler: ["Byggern", "Gipsplater x12"] }],
  avkrysning: true,
};

describe("normaliserTabell", () => {
  it("fyller ut manglende celler og kutter overflødige slik at radene matcher kolonnene", () => {
    const resultat = normaliserTabell({
      navn: "  Mål  ",
      kolonner: ["Hva", "Mål"],
      rader: [{ celler: ["Stue"] }, { ferdig: true, celler: ["a", "b", "c"] }],
    });
    expect(resultat).toEqual({
      ok: true,
      data: {
        navn: "Mål",
        kolonner: ["Hva", "Mål"],
        rader: [
          { ferdig: false, celler: ["Stue", ""] },
          { ferdig: true, celler: ["a", "b"] },
        ],
        avkrysning: false,
      },
    });
  });

  it("avviser manglende navn, null kolonner og celler som ikke er tekst", () => {
    expect(normaliserTabell({ navn: "", kolonner: ["a"], rader: [] }).ok).toBe(false);
    expect(normaliserTabell({ navn: "x", kolonner: [], rader: [] }).ok).toBe(false);
    expect(normaliserTabell({ navn: "x", kolonner: ["a"], rader: [{ celler: [5] }] }).ok).toBe(false);
    expect(normaliserTabell(null).ok).toBe(false);
  });
});

describe("tolkTall og kolonneSum", () => {
  it("tolker norske og engelske tallformater, og avviser annen tekst", () => {
    expect(tolkTall("5 405,00")).toBe(5405);
    expect(tolkTall("2848,5")).toBe(2848.5);
    expect(tolkTall("6,165.90")).toBe(6165.9);
    expect(tolkTall("1.234,5")).toBe(1234.5);
    expect(tolkTall("6000 kr")).toBe(6000);
    expect(tolkTall("139x100")).toBeNull();
    expect(tolkTall("https://example.com/1")).toBeNull();
    expect(tolkTall("")).toBeNull();
  });

  it("summerer en tallkolonne og hopper over tomme celler", () => {
    const rader = [
      { ferdig: false, celler: ["Soverom", "5405", "139x100"] },
      { ferdig: false, celler: ["Takvindu", "2848,5", ""] },
      { ferdig: false, celler: ["Bad", "", ""] },
    ];
    expect(kolonneSum(rader, 1)).toBe(8253.5);
    expect(kolonneSum(rader, 0)).toBeNull();
    expect(kolonneSum(rader, 2)).toBeNull();
  });
});

describe("lagring av tabeller", () => {
  it("oppretter, henter, oppdaterer med versjonskontroll og sletter", async () => {
    const prisma = await createTestDb();
    const eiendom = await prisma.bolig.create({ data: { tittel: "A", adresse: "A", by: "Ålesund", type: "salg", beskrivelse: "" } });

    const { id, versjon } = await opprettTabell(prisma, eiendom.id, handleliste);
    expect(versjon).toBe(1);

    const endret = { ...handleliste, rader: [{ ferdig: true, celler: ["Byggern", "Gipsplater x12"] }] };
    expect(await oppdaterTabell(prisma, id, 1, endret)).toEqual({ versjon: 2 });

    // En klient som fortsatt sitter på versjon 1 får ikke overskrive.
    await expect(oppdaterTabell(prisma, id, 1, handleliste)).rejects.toThrow(TABELL_KONFLIKT);

    const hentet = await hentTabellerForEiendom(prisma, eiendom.id);
    expect(hentet).toHaveLength(1);
    expect(hentet[0]).toMatchObject({ id, versjon: 2, navn: "Handleliste", avkrysning: true });
    expect(hentet[0].rader[0].ferdig).toBe(true);

    await slettTabell(prisma, id);
    expect(await hentTabellerForEiendom(prisma, eiendom.id)).toEqual([]);
    await expect(slettTabell(prisma, id)).rejects.toThrow(TABELL_FEIL);
    await expect(oppdaterTabell(prisma, id, 2, handleliste)).rejects.toThrow(TABELL_FEIL);
  });

  it("slettes sammen med eiendommen (cascade)", async () => {
    const prisma = await createTestDb();
    const eiendom = await prisma.bolig.create({ data: { tittel: "A", adresse: "A", by: "Ålesund", type: "salg", beskrivelse: "" } });
    await opprettTabell(prisma, eiendom.id, handleliste);
    await prisma.bolig.delete({ where: { id: eiendom.id } });
    expect(await prisma.tabell.count()).toBe(0);
  });
});
