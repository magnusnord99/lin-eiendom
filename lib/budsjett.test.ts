import { describe, it, expect } from "vitest";
import { createTestDb } from "../tests/helpers/testDb";
import {
  opprettBudsjettpost,
  oppdaterBudsjettpost,
  slettBudsjettpost,
  hentBudsjettForEiendom,
  hentKategoriforslag,
  validerBudsjettpost,
  BUDSJETTPOST_FEIL,
} from "./budsjett";

async function oppsett() {
  const prisma = await createTestDb();
  const eiendom = await prisma.bolig.create({ data: { tittel: "A", adresse: "A", by: "Ålesund", type: "salg", beskrivelse: "" } });
  const kjokken = await prisma.delprosjekt.create({ data: { eiendomId: eiendom.id, navn: "Kjøkken" } });
  const eier = await prisma.adminUser.create({ data: { brukernavn: "magnus", passord: "x", navn: "Magnus" } });
  return { prisma, eiendom, kjokken, eier };
}

describe("validerBudsjettpost", () => {
  it("godtar en gyldig post, også med antall 0", () => {
    expect(validerBudsjettpost({ kategori: "Gulv", beskrivelse: "Laminat", pris: 150, antall: 10 })).toBeNull();
    expect(validerBudsjettpost({ kategori: "Tak", beskrivelse: "Material", pris: 100000, antall: 0 })).toBeNull();
  });

  it("avviser manglende tekst, negativ pris, tre desimaler og negativt antall", () => {
    expect(validerBudsjettpost({ kategori: " ", beskrivelse: "x", pris: 1, antall: 1 })).not.toBeNull();
    expect(validerBudsjettpost({ kategori: "x", beskrivelse: "", pris: 1, antall: 1 })).not.toBeNull();
    expect(validerBudsjettpost({ kategori: "x", beskrivelse: "x", pris: -1, antall: 1 })).not.toBeNull();
    expect(validerBudsjettpost({ kategori: "x", beskrivelse: "x", pris: 1.234, antall: 1 })).not.toBeNull();
    expect(validerBudsjettpost({ kategori: "x", beskrivelse: "x", pris: 1, antall: -1 })).not.toBeNull();
  });
});

describe("budsjettposter holder Delprosjekt.budsjett i synk", () => {
  it("setter budsjettet til summen av pris x antall ved opprett, endring og sletting", async () => {
    const { prisma, kjokken } = await oppsett();

    const gulv = await opprettBudsjettpost(prisma, { delprosjektId: kjokken.id, kategori: "Kjøkken", beskrivelse: "Gulv", pris: 150, antall: 10 });
    const vindu = await opprettBudsjettpost(prisma, { delprosjektId: kjokken.id, kategori: "Kjøkken", beskrivelse: "Vindu", pris: 6000, antall: 1 });
    expect((await prisma.delprosjekt.findUnique({ where: { id: kjokken.id } }))?.budsjett).toBe(7500);

    await oppdaterBudsjettpost(prisma, gulv.id, { kategori: "Kjøkken", beskrivelse: "Gulv", pris: 150, antall: 20 });
    expect((await prisma.delprosjekt.findUnique({ where: { id: kjokken.id } }))?.budsjett).toBe(9000);

    await slettBudsjettpost(prisma, gulv.id);
    expect((await prisma.delprosjekt.findUnique({ where: { id: kjokken.id } }))?.budsjett).toBe(6000);

    await slettBudsjettpost(prisma, vindu.id);
    expect((await prisma.delprosjekt.findUnique({ where: { id: kjokken.id } }))?.budsjett).toBeNull();
  });

  it("kaster BUDSJETTPOST_FEIL for en post som ikke finnes", async () => {
    const { prisma } = await oppsett();
    await expect(slettBudsjettpost(prisma, 999)).rejects.toThrow(BUDSJETTPOST_FEIL);
    await expect(oppdaterBudsjettpost(prisma, 999, { kategori: "x", beskrivelse: "x", pris: 1, antall: 1 })).rejects.toThrow(BUDSJETTPOST_FEIL);
    await expect(slettBudsjettpost(prisma, 0)).rejects.toThrow(BUDSJETTPOST_FEIL);
  });
});

describe("hentBudsjettForEiendom", () => {
  it("stiller budsjett mot faktisk per delprosjekt og per post, uavhengig av store/små bokstaver", async () => {
    const { prisma, eiendom, kjokken, eier } = await oppsett();
    const ute = await prisma.delprosjekt.create({ data: { eiendomId: eiendom.id, navn: "Ute", budsjett: 5000 } });
    const dato = new Date("2026-01-10T00:00:00.000Z");

    await opprettBudsjettpost(prisma, { delprosjektId: kjokken.id, kategori: "Kjøkken", beskrivelse: "Kjøkkenet", pris: 125000, antall: 1 });
    await opprettBudsjettpost(prisma, { delprosjektId: kjokken.id, kategori: "Gulv", beskrivelse: "Laminat", pris: 150, antall: 10 });
    await prisma.utgift.createMany({
      data: [
        { eiendomId: eiendom.id, delprosjektId: kjokken.id, dato, kategori: "kjøkken ", belop: 57029 },
        { eiendomId: eiendom.id, delprosjektId: kjokken.id, dato, kategori: "Lekter", belop: 270.14 },
        { eiendomId: eiendom.id, delprosjektId: ute.id, dato, kategori: "Maling", belop: 100.1 },
        { eiendomId: eiendom.id, dato, kategori: "Strøm", belop: 215.84 },
      ],
    });
    await prisma.timeregistrering.create({ data: { delprosjektId: kjokken.id, brukerId: eier.id, dato, antallTimer: 7.5 } });

    const oversikt = await hentBudsjettForEiendom(prisma, eiendom.id);
    const k = oversikt.delprosjekter.find((d) => d.id === kjokken.id)!;
    const u = oversikt.delprosjekter.find((d) => d.id === ute.id)!;

    expect(k.budsjett).toBe(126500);
    expect(k.harPoster).toBe(true);
    expect(k.faktisk).toBe(57299.14);
    expect(k.timer).toBe(7.5);
    expect(k.kategorier.map((kat) => [kat.kategori, kat.budsjett, kat.faktisk])).toEqual([
      ["Kjøkken", 125000, 57029],
      ["Gulv", 1500, 0],
      ["Lekter", 0, 270.14],
    ]);
    expect(u.budsjett).toBe(5000);
    expect(u.harPoster).toBe(false);
    expect(oversikt.faktiskUtenDelprosjekt).toBe(215.84);
    expect(oversikt.totalBudsjett).toBe(131500);
    expect(oversikt.totalFaktisk).toBe(57615.08);
    expect(oversikt.totalTimer).toBe(7.5);
  });

  it("foreslår kategorier fra både budsjettposter og tidligere utgifter, uten duplikater", async () => {
    const { prisma, eiendom, kjokken } = await oppsett();
    await opprettBudsjettpost(prisma, { delprosjektId: kjokken.id, kategori: "Gulv", beskrivelse: "Laminat", pris: 1, antall: 1 });
    await prisma.utgift.createMany({
      data: [
        { eiendomId: eiendom.id, dato: new Date(), kategori: "gulv", belop: 1 },
        { eiendomId: eiendom.id, dato: new Date(), kategori: "Søppel", belop: 1 },
      ],
    });
    expect(await hentKategoriforslag(prisma, eiendom.id)).toEqual(["Gulv", "Søppel"]);
  });
});
