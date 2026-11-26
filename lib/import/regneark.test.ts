import { describe, it, expect } from "vitest";
import { createTestDb } from "../../tests/helpers/testDb";
import { validerRegnearkImport, kjorRegnearkImport, IMPORT_EIENDOM_IKKE_TOM, type RegnearkImport } from "./regneark";
import { hentProsjektoversikt } from "../oversikt";

const EIERE = ["Magnus", "Øystein", "Oskar", "Simen"];

function uttrekk(): RegnearkImport {
  return {
    eiendom: {
      tittel: "Spjelkavika", adresse: "Spjelkavik", by: "Ålesund", type: "salg", status: "under_oppussing",
      beskrivelse: "Test", kjopesum: 4_060_000, forventetSalgspris: 7_000_000, budsjettRamme: 1_000_000,
      estimerteTimer: 800, prosjektStart: "2025-08-15", planlagtFerdig: "2026-07-17",
    },
    budsjett: [
      { delprosjekt: "Kjøkken", kategori: "Kjøkken", beskrivelse: "Kjøkkenet", pris: 125000, antall: 1 },
      { delprosjekt: "Kjøkken", kategori: "Kjøkken", beskrivelse: "Gulv", pris: 150, antall: 10 },
      { delprosjekt: "Ute", kategori: "Bytte tak", beskrivelse: "Material", pris: 100000, antall: 0 },
    ],
    utgifter: [
      { dato: "2025-08-19", delprosjekt: "Verktøy", kategori: "Hus bruksting", beskrivelse: "Diverse", leverandor: "Europris", belop: 770.5, betaltAv: "Driftskonto" },
      { dato: "2025-09-18", delprosjekt: "Leilighet nede", kategori: "Annonse", beskrivelse: "Annonse finn", leverandor: "Finn", belop: 768, betaltAv: "Øystein" },
      { dato: "2026-03-11", delprosjekt: "kjøkken", kategori: null, beskrivelse: null, leverandor: "Byggern", belop: 641, betaltAv: null },
    ],
    timer: [
      { dato: "2025-08-19", navn: "Magnus", delprosjekt: "Underetasje", timer: 5, beskrivelse: null },
      { dato: "2025-09-01", navn: "Simen", delprosjekt: "Befaring", timer: 1.5, beskrivelse: "Felles arbeidsdag" },
    ],
    innskudd: [
      { dato: "2025-08-19", belop: 200000, betaltAv: "Øystein", beskrivelse: null },
      { dato: "2025-11-09", belop: 300000, betaltAv: null, beskrivelse: "Ført som «Driftskonto»" },
    ],
    tabeller: [{ navn: "Handleliste", kolonner: ["Butikk", "Vare"], rader: [{ ferdig: false, celler: ["Byggern", "Sponplate"] }], avkrysning: true }],
  };
}

describe("validerRegnearkImport", () => {
  it("bygger en plan med delprosjekter og avstemmingssummer", () => {
    const resultat = validerRegnearkImport(uttrekk(), EIERE);
    expect(resultat.ok).toBe(true);
    if (!resultat.ok) return;

    // «kjøkken» og «Kjøkken» er samme delprosjekt.
    expect(resultat.plan.delprosjekter).toEqual(["Kjøkken", "Ute", "Verktøy", "Leilighet nede", "Underetasje", "Befaring"]);
    expect(resultat.plan.avstemming).toMatchObject({
      antallBudsjettposter: 3,
      sumBudsjett: 126500,
      antallUtgifter: 3,
      sumUtgifter: 2179.5,
      sumUtgifterFraDriftskonto: 1411.5,
      sumTimer: 6.5,
      sumInnskudd: 500000,
      saldoDriftskonto: 498588.5,
      antallTabeller: 1,
    });
    expect(resultat.plan.avstemming.perPerson.find((p) => p.navn === "Øystein")).toEqual({
      navn: "Øystein", innskudd: 200000, utlegg: 768, investert: 200768, timer: 0,
    });
  });

  it("samler alle feil med kilde i stedet for å stoppe på den første", () => {
    const data = uttrekk();
    data.utgifter[0].belop = 0;
    data.utgifter[1].betaltAv = "Dima";
    data.utgifter[2].dato = "2026-02-30";
    data.timer[0].navn = "Ukjent";
    data.timer[1].timer = 25;
    data.innskudd[0].belop = 100.5;
    data.budsjett[0].pris = -1;
    data.eiendom.status = "utleid";

    const resultat = validerRegnearkImport(data, EIERE);
    expect(resultat.ok).toBe(false);
    if (resultat.ok) return;
    expect(resultat.feil).toHaveLength(8);
    expect(resultat.feil.join("\n")).toContain("ukjent betaler «Dima»");
    expect(resultat.feil.join("\n")).toContain("ugyldig dato «2026-02-30»");
  });

  it("avviser noe som ikke er et uttrekk", () => {
    expect(validerRegnearkImport(null, EIERE).ok).toBe(false);
    expect(validerRegnearkImport({ eiendom: uttrekk().eiendom }, EIERE).ok).toBe(false);
  });
});

describe("kjorRegnearkImport", () => {
  async function dbMedEiere() {
    const prisma = await createTestDb();
    for (const navn of EIERE) {
      await prisma.adminUser.create({ data: { brukernavn: navn.toLowerCase(), passord: "x", navn, rolle: "eier" } });
    }
    return prisma;
  }

  it("oppretter eiendommen med all historikk, og tallene i oversikten stemmer med planen", async () => {
    const prisma = await dbMedEiere();
    const resultat = validerRegnearkImport(uttrekk(), EIERE);
    if (!resultat.ok) throw new Error(resultat.feil.join("; "));

    const { eiendomId } = await kjorRegnearkImport(prisma, resultat.plan);

    const eiendom = await prisma.bolig.findUnique({ where: { id: eiendomId } });
    expect(eiendom).toMatchObject({ tittel: "Spjelkavika", status: "under_oppussing", kjopesum: 4_060_000, estimertVerdiEtterOppussing: 7_000_000, budsjettRamme: 1_000_000, estimerteTimer: 800 });
    expect(eiendom?.prosjektStart?.toISOString().slice(0, 10)).toBe("2025-08-15");

    expect(await prisma.delprosjekt.count({ where: { eiendomId } })).toBe(6);
    expect((await prisma.delprosjekt.findFirst({ where: { eiendomId, navn: "Kjøkken" } }))?.budsjett).toBe(126500);
    expect((await prisma.delprosjekt.findFirst({ where: { eiendomId, navn: "Ute" } }))?.budsjett).toBe(0);

    const utenKategori = await prisma.utgift.findFirst({ where: { eiendomId, belop: 641 }, include: { delprosjekt: true } });
    expect(utenKategori).toMatchObject({ kategori: "Ukategorisert", betaltAvBrukerId: null });
    expect(utenKategori?.delprosjekt?.navn).toBe("Kjøkken");

    const oversikt = (await hentProsjektoversikt(prisma, eiendomId))!;
    const a = resultat.plan.avstemming;
    expect(oversikt.totalUtgifter).toBe(a.sumUtgifter);
    expect(oversikt.totaleTimer).toBe(a.sumTimer);
    expect(oversikt.driftskonto.saldo).toBe(a.saldoDriftskonto);
    expect(oversikt.driftskonto.innbetalt).toBe(a.sumInnskudd);
    expect(oversikt.planlagteKostnader).toBe(a.sumBudsjett);
    expect(oversikt.perEier.find((p) => p.brukerNavn === "Øystein")).toMatchObject({ innskudd: 200000, utlegg: 768, investert: 200768 });
    expect(await prisma.tabell.count({ where: { eiendomId } })).toBe(1);
  });

  it("nekter å importere på nytt inn i en eiendom som allerede har data", async () => {
    const prisma = await dbMedEiere();
    const resultat = validerRegnearkImport(uttrekk(), EIERE);
    if (!resultat.ok) throw new Error("ugyldig testdata");

    const { eiendomId } = await kjorRegnearkImport(prisma, resultat.plan);
    await expect(kjorRegnearkImport(prisma, resultat.plan, { eiendomId })).rejects.toThrow(IMPORT_EIENDOM_IKKE_TOM);
    expect(await prisma.utgift.count()).toBe(3);
  });

  it("fyller en eksisterende, tom eiendom uten å endre tittel og adresse", async () => {
    const prisma = await dbMedEiere();
    const tom = await prisma.bolig.create({ data: { tittel: "Karl Johans veg", adresse: "Ekte adresse 1", by: "Ålesund", type: "salg", beskrivelse: "", status: "kjopt" } });
    const resultat = validerRegnearkImport(uttrekk(), EIERE);
    if (!resultat.ok) throw new Error("ugyldig testdata");

    const { eiendomId } = await kjorRegnearkImport(prisma, resultat.plan, { eiendomId: tom.id });
    expect(eiendomId).toBe(tom.id);
    expect(await prisma.bolig.findUnique({ where: { id: tom.id } })).toMatchObject({ tittel: "Karl Johans veg", adresse: "Ekte adresse 1", status: "kjopt", kjopesum: 4_060_000 });
    expect(await prisma.bolig.count()).toBe(1);
  });

  it("ruller tilbake alt hvis noe feiler underveis", async () => {
    const prisma = await createTestDb();
    await prisma.adminUser.create({ data: { brukernavn: "magnus", passord: "x", navn: "Magnus", rolle: "eier" } });
    // Planen er validert mot fire eiere, men databasen har bare én: timer for Simen feiler.
    const resultat = validerRegnearkImport(uttrekk(), EIERE);
    if (!resultat.ok) throw new Error("ugyldig testdata");

    await expect(kjorRegnearkImport(prisma, resultat.plan)).rejects.toThrow("Fant ingen eier med navn");
    expect(await prisma.bolig.count()).toBe(0);
    expect(await prisma.delprosjekt.count()).toBe(0);
  });
});
