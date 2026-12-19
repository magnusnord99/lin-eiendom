import { describe, it, expect } from "vitest";
import { createTestDb } from "../tests/helpers/testDb";
import {
  angreSletting,
  delOppVarer,
  endreVare,
  erBrukerfeil,
  erGyldigDato,
  flyttTilDato,
  hentHandleliste,
  leggTilVarer,
  settKjopt,
  slettVare,
  sorterVarer,
  tolkVare,
  validerVaretekst,
  FOR_MANGE_VARER,
  LANG_VARE,
  TOM_VARE,
  UGYLDIG_DATO,
  VARE_FINNES_IKKE,
} from "./handleliste";

const I_DAG = "2026-12-19";
const I_GAR = "2026-12-18";
const I_MORGEN = "2026-12-20";

async function oppsett() {
  const prisma = await createTestDb();
  const bruker = (brukernavn: string, navn: string) =>
    prisma.adminUser.create({ data: { brukernavn, passord: "x", navn, rolle: "eier" } });
  const magnus = await bruker("magnus", "Magnus");
  const simen = await bruker("simen", "Simen");
  return { prisma, magnus, simen };
}

const tekster = (liste: { tekst: string }[]) => liste.map((v) => v.tekst);

describe("tolkVare", () => {
  it("lar fritekst være fritekst", () => {
    expect(tolkVare("2 pk skruer 4x40")).toEqual({ etikett: "2 pk skruer 4x40", url: null, domene: null });
    // Ser ut som et domene, men har ingen sti: ikke en lenke.
    expect(tolkVare("Kjøp tape.no i dag")).toEqual({ etikett: "Kjøp tape.no i dag", url: null, domene: null });
  });

  it("viser nettstedet når varen bare er en lenke", () => {
    expect(tolkVare("https://www.byggmakker.no/produkt/gipsplate-12-5mm/123")).toEqual({
      etikett: "byggmakker.no",
      url: "https://www.byggmakker.no/produkt/gipsplate-12-5mm/123",
      domene: "byggmakker.no",
    });
  });

  it("bruker teksten rundt lenken som etikett", () => {
    expect(tolkVare("Gipsplate https://www.byggmakker.no/p/1")).toMatchObject({ etikett: "Gipsplate", url: "https://www.byggmakker.no/p/1" });
    expect(tolkVare("https://montér.no/x - Maling hvit")).toMatchObject({ etikett: "Maling hvit", domene: "montér.no" });
    // Tegnsetting etter lenken hører ikke til adressen.
    expect(tolkVare("Se https://vg.no/a.").url).toBe("https://vg.no/a");
  });

  it("godtar adresser uten https:// når de har en sti", () => {
    expect(tolkVare("Lister www.obsbygg.no/lister/42")).toMatchObject({ etikett: "Lister", url: "https://www.obsbygg.no/lister/42", domene: "obsbygg.no" });
  });

  it("lager aldri farlige lenker", () => {
    expect(tolkVare("javascript:alert(1)").url).toBeNull();
    expect(tolkVare("<a href=x>").url).toBeNull();
    // Brukernavn foran @ skal ikke kunne lure noen om hvilken side lenken går til.
    expect(tolkVare("https://byggmakker.no@lureside.com/x").domene).toBe("lureside.com");
  });
});

describe("hjelpere", () => {
  it("deler en innlimt liste i varer og tar bort punkttegn", () => {
    expect(delOppVarer("- skruer\n* tape\n\n• lim\n1. maling\n2) pensel\n[ ] kost\n[x] bøtte\n  plater  ")).toEqual([
      "skruer",
      "tape",
      "lim",
      "maling",
      "pensel",
      "kost",
      "bøtte",
      "plater",
    ]);
  });

  it("sjekker tekst og dato", () => {
    expect(validerVaretekst("tape")).toBeNull();
    expect(validerVaretekst("  ")).toBe(TOM_VARE);
    expect(validerVaretekst(4)).toBe(TOM_VARE);
    expect(validerVaretekst("x".repeat(2001))).toBe(LANG_VARE);
    expect(erGyldigDato("2026-12-19")).toBe(true);
    expect(erGyldigDato("2026-02-31")).toBe(false);
    expect(erGyldigDato("i dag")).toBe(false);
    expect(erBrukerfeil(LANG_VARE)).toBe(true);
    expect(erBrukerfeil("Noe annet")).toBe(false);
  });
});

describe("handlelisten", () => {
  it("legger til varer nederst, i riktig dag, og viser hvem som la dem til", async () => {
    const { prisma, magnus, simen } = await oppsett();
    await leggTilVarer(prisma, magnus.id, I_DAG, "skruer");
    await leggTilVarer(prisma, simen.id, I_DAG, "tape\nlim");
    await leggTilVarer(prisma, simen.id, I_MORGEN, "maling");

    const liste = await hentHandleliste(prisma, I_DAG, I_DAG);
    expect(tekster(liste.varer)).toEqual(["skruer", "tape", "lim"]);
    expect(liste.varer.map((v) => v.lagtTilAv)).toEqual(["Magnus", "Simen", "Simen"]);
    expect(tekster((await hentHandleliste(prisma, I_MORGEN, I_DAG)).varer)).toEqual(["maling"]);
  });

  it("avviser tom tekst, for mange varer og ugyldig dato", async () => {
    const { prisma, magnus } = await oppsett();
    await expect(leggTilVarer(prisma, magnus.id, I_DAG, "  \n ")).rejects.toThrow(TOM_VARE);
    await expect(leggTilVarer(prisma, magnus.id, I_DAG, Array(101).fill("x").join("\n"))).rejects.toThrow(FOR_MANGE_VARER);
    await expect(leggTilVarer(prisma, magnus.id, "2026-13-01", "x")).rejects.toThrow(UGYLDIG_DATO);
    await expect(leggTilVarer(prisma, magnus.id, I_DAG, "x".repeat(2001))).rejects.toThrow(LANG_VARE);
    expect((await hentHandleliste(prisma, I_DAG, I_DAG)).varer).toHaveLength(0);
  });

  it("endrer tekst og krysser av med navn på den som kjøpte", async () => {
    const { prisma, magnus, simen } = await oppsett();
    const [id] = await leggTilVarer(prisma, magnus.id, I_DAG, "skruer");
    await endreVare(prisma, id, "  skruer 4x40 ");
    await settKjopt(prisma, simen.id, id, true);
    let [vare] = (await hentHandleliste(prisma, I_DAG, I_DAG)).varer;
    expect(vare).toMatchObject({ tekst: "skruer 4x40", kjopt: true, kjoptAv: "Simen" });

    await settKjopt(prisma, magnus.id, id, false);
    [vare] = (await hentHandleliste(prisma, I_DAG, I_DAG)).varer;
    expect(vare).toMatchObject({ kjopt: false, kjoptAv: null });
    await expect(endreVare(prisma, id, "")).rejects.toThrow(TOM_VARE);
  });

  it("sletter, og slettingen kan angres", async () => {
    const { prisma, magnus } = await oppsett();
    const [a, b] = await leggTilVarer(prisma, magnus.id, I_DAG, "a\nb");
    await slettVare(prisma, a);
    expect(tekster((await hentHandleliste(prisma, I_DAG, I_DAG)).varer)).toEqual(["b"]);
    await expect(endreVare(prisma, a, "ny")).rejects.toThrow(VARE_FINNES_IKKE);
    await expect(slettVare(prisma, a)).rejects.toThrow(VARE_FINNES_IKKE);

    await angreSletting(prisma, a);
    expect(tekster((await hentHandleliste(prisma, I_DAG, I_DAG)).varer)).toEqual(["a", "b"]);
    await expect(settKjopt(prisma, magnus.id, 9999, true)).rejects.toThrow(VARE_FINNES_IKKE);
    expect(b).toBeGreaterThan(a);
  });

  it("rydder bort varer som ble slettet for over 30 dager siden", async () => {
    const { prisma, magnus } = await oppsett();
    const [gammel, ny] = await leggTilVarer(prisma, magnus.id, I_DAG, "gammel\nny");
    await prisma.handlelisteVare.update({ where: { id: gammel }, data: { slettet: new Date(Date.now() - 31 * 24 * 3600 * 1000) } });
    await slettVare(prisma, ny);
    expect(await prisma.handlelisteVare.findUnique({ where: { id: gammel } })).toBeNull();
    expect(await prisma.handlelisteVare.findUnique({ where: { id: ny } })).not.toBeNull();
  });

  it("sorterer på nytt, og varer andre har lagt til i mellomtiden havner bakerst", async () => {
    const { prisma, magnus, simen } = await oppsett();
    const [a, b, c] = await leggTilVarer(prisma, magnus.id, I_DAG, "a\nb\nc");
    const [annenDag] = await leggTilVarer(prisma, magnus.id, I_MORGEN, "x");
    await leggTilVarer(prisma, simen.id, I_DAG, "d");
    await sorterVarer(prisma, I_DAG, [c, a, b, annenDag]);
    expect(tekster((await hentHandleliste(prisma, I_DAG, I_DAG)).varer)).toEqual(["c", "a", "b", "d"]);
    expect(tekster((await hentHandleliste(prisma, I_MORGEN, I_DAG)).varer)).toEqual(["x"]);
    await expect(sorterVarer(prisma, I_DAG, ["a"])).rejects.toThrow(VARE_FINNES_IKKE);
  });

  it("viser varer som ikke ble kjøpt tidligere dager, og kan flytte dem til i dag", async () => {
    const { prisma, magnus } = await oppsett();
    const [glemt, kjopt] = await leggTilVarer(prisma, magnus.id, I_GAR, "glemt\nkjøpt");
    const [slettet] = await leggTilVarer(prisma, magnus.id, "2026-12-01", "slettet");
    await settKjopt(prisma, magnus.id, kjopt, true);
    await slettVare(prisma, slettet);
    await leggTilVarer(prisma, magnus.id, I_DAG, "dagens");

    let liste = await hentHandleliste(prisma, I_DAG, I_DAG);
    expect(tekster(liste.tidligere)).toEqual(["glemt"]);
    // Bare dagens liste viser glemte varer.
    expect((await hentHandleliste(prisma, I_MORGEN, I_DAG)).tidligere).toEqual([]);

    expect(await flyttTilDato(prisma, [glemt, kjopt], I_DAG)).toBe(1);
    liste = await hentHandleliste(prisma, I_DAG, I_DAG);
    expect(tekster(liste.varer)).toEqual(["dagens", "glemt"]);
    expect(liste.tidligere).toEqual([]);
    expect(tekster((await hentHandleliste(prisma, I_GAR, I_DAG)).varer)).toEqual(["kjøpt"]);
  });
});
