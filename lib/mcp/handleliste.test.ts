import { describe, it, expect } from "vitest";
import { mcpOppsett } from "../../tests/helpers/mcp";

const dato = "2026-12-21";

describe("MCP: handleliste", () => {
  it("legger til, endrer, krysser av, sletter, angrer og flytter varer", async () => {
    const { prisma, magnus, oskar } = await mcpOppsett();
    const lagt = (await magnus.kall("legg_til_varer", { dato, varer: ["10 gipsplater", "Skruer https://byggern.no/x"], butikk: "Byggern" })).data.lagtTil;
    expect(lagt.map((v: { tekst: string }) => v.tekst)).toEqual(["10 gipsplater", "Skruer https://byggern.no/x"]);
    const [gips, skruer] = lagt.map((v: { id: number }) => v.id);

    // Samme butikk selv om navnet skrives annerledes. Teksten står når bare butikken endres.
    await oskar.kall("oppdater_vare", { vareId: gips, kjopt: true });
    await magnus.kall("oppdater_vare", { vareId: skruer, butikk: null });
    await magnus.kall("legg_til_varer", { dato, varer: ["Sparkel"], butikk: " byggern " });
    let liste = (await magnus.kall("hent_handleliste", { dato })).data;
    expect(liste.butikker).toHaveLength(1);
    expect(liste.lister[0].varer).toEqual([
      expect.objectContaining({ id: gips, tekst: "10 gipsplater", kjopt: true, kjoptAv: "Oskar", butikk: "Byggern", lagtTilAv: "Magnus" }),
      expect.objectContaining({ id: skruer, tekst: "Skruer https://byggern.no/x", butikk: null }),
      expect.objectContaining({ tekst: "Sparkel", butikk: "Byggern" }),
    ]);

    await magnus.kall("slett_vare", { vareId: skruer });
    expect((await magnus.kall("oppdater_vare", { vareId: skruer, tekst: "x" })).tekst).toContain("finnes ikke");
    await magnus.kall("angre_slett_vare", { vareId: skruer });
    // Den kjøpte varen blir igjen.
    expect((await magnus.kall("flytt_varer", { vareIder: [gips, skruer], tilDato: "2026-12-22" })).data).toEqual({ flyttet: 1, dato: "2026-12-22" });
    liste = (await magnus.kall("hent_handleliste", { dato: "2026-12-22" })).data;
    expect(liste.lister[0].varer.map((v: { id: number }) => v.id)).toEqual([skruer]);

    const butikkId = liste.butikker[0].butikkId;
    expect((await magnus.kall("oppdater_butikk", { butikkId, navn: "Montér" })).feil).toBe(false);
    expect((await magnus.kall("slett_butikk", { butikkId })).feil).toBe(false);
    expect((await magnus.kall("slett_butikk", { butikkId })).feil).toBe(true);
    expect(await prisma.handlelisteVare.count({ where: { butikkId: { not: null } } })).toBe(0);
  }, 60000);

  it("lager og sletter lister, og lagrer ingenting når noe er ugyldig", async () => {
    const { prisma, magnus } = await mcpOppsett();
    const { listeId } = (await magnus.kall("opprett_handleliste", { dato, navn: "Kveldstur" })).data;
    const { id } = (await magnus.kall("legg_til_varer", { dato, varer: ["Maling"], listeId })).data.lagtTil[0];
    expect((await magnus.kall("slett_handleliste", { listeId })).tekst).toContain("har varer");

    // Listen hører til en annen dag: verken vare eller butikk lagres.
    expect((await magnus.kall("legg_til_varer", { dato: "2026-12-25", varer: ["X"], listeId, butikk: "Ny butikk" })).tekst).toContain("Lista finnes ikke");
    expect((await magnus.kall("oppdater_vare", { vareId: id, tekst: "  ", kjopt: true, butikk: "Ny butikk" })).feil).toBe(true);
    expect((await magnus.kall("legg_til_varer", { dato, varer: [" "], butikk: "Ny butikk" })).feil).toBe(true);
    expect((await magnus.kall("legg_til_varer", { dato: "2026-02-31", varer: ["X"], butikk: "Ny butikk" })).feil).toBe(true);
    expect(await prisma.handlelisteButikk.count()).toBe(0);
    expect(await prisma.handlelisteVare.findMany()).toMatchObject([{ tekst: "Maling", kjopt: false }]);

    await magnus.kall("slett_vare", { vareId: id });
    await magnus.kall("endre_handleliste", { listeId, navn: "Morgentur" });
    expect((await magnus.kall("hent_handleliste", { dato })).data.lister.map((l: { navn: string }) => l.navn)).toContain("Morgentur");
    expect((await magnus.kall("slett_handleliste", { listeId })).feil).toBe(false);
  }, 60000);
});
