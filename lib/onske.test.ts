import { describe, it, expect } from "vitest";
import { createTestDb } from "../tests/helpers/testDb";
import {
  validerOnske,
  opprettOnske,
  hentOnsker,
  byttStemme,
  settOnskeStatus,
  slettOnske,
  tellApneOnsker,
  ONSKE_FEIL,
  ONSKE_IKKE_DITT,
} from "./onske";

const grunn = { tittel: "Eksport til Excel", beskrivelse: null, type: "onske" as const };

async function oppsett() {
  const prisma = await createTestDb();
  const magnus = await prisma.adminUser.create({ data: { brukernavn: "magnus", passord: "x", navn: "Magnus", rolle: "eier" } });
  const ola = await prisma.adminUser.create({ data: { brukernavn: "ola", passord: "x", navn: "Ola", rolle: "ansatt" } });
  return { prisma, magnus, ola };
}

describe("validerOnske", () => {
  it("krever tittel og kjent type, og setter grenser for lengde", () => {
    expect(validerOnske(grunn)).toBeNull();
    expect(validerOnske({ ...grunn, type: "feil", beskrivelse: "Knappen virker ikke" })).toBeNull();
    expect(validerOnske({ ...grunn, tittel: "  " })).toBe("Skriv kort hva du ønsker.");
    expect(validerOnske({ ...grunn, tittel: "x".repeat(201) })).not.toBeNull();
    expect(validerOnske({ ...grunn, beskrivelse: "x".repeat(4001) })).not.toBeNull();
    expect(validerOnske({ ...grunn, type: "annet" as never })).not.toBeNull();
  });
});

describe("ønsker i databasen", () => {
  it("lagrer ønsket med forfatter, og forfatteren støtter det selv", async () => {
    const { prisma, magnus, ola } = await oppsett();
    await opprettOnske(prisma, ola.id, { ...grunn, tittel: "  Eksport til Excel ", beskrivelse: " Av timelisten " });
    const [o] = await hentOnsker(prisma, magnus.id);
    expect(o).toMatchObject({
      tittel: "Eksport til Excel", beskrivelse: "Av timelisten", type: "onske", status: "ny", svar: null,
      forfatter: { id: ola.id, navn: "Ola" }, stemmer: 1, harStemt: false, erMitt: false,
    });
    const [somOla] = await hentOnsker(prisma, ola.id);
    expect(somOla).toMatchObject({ harStemt: true, erMitt: true });
  });

  it("lar andre støtte et ønske og trekke støtten", async () => {
    const { prisma, magnus, ola } = await oppsett();
    const { id } = await opprettOnske(prisma, ola.id, grunn);
    expect(await byttStemme(prisma, id, magnus.id)).toEqual({ stemt: true });
    expect((await hentOnsker(prisma, magnus.id))[0]).toMatchObject({ stemmer: 2, harStemt: true });
    expect(await byttStemme(prisma, id, magnus.id)).toEqual({ stemt: false });
    expect((await hentOnsker(prisma, magnus.id))[0]).toMatchObject({ stemmer: 1, harStemt: false });
    await expect(byttStemme(prisma, 9999, magnus.id)).rejects.toThrow(ONSKE_FEIL);
  });

  it("sorterer åpne ønsker etter støtte og så nyeste, med ferdige og avviste til slutt", async () => {
    const { prisma, magnus, ola } = await oppsett();
    const a = await opprettOnske(prisma, ola.id, { ...grunn, tittel: "A" }, new Date("2026-12-01T10:00:00Z"));
    const b = await opprettOnske(prisma, ola.id, { ...grunn, tittel: "B" }, new Date("2026-12-02T10:00:00Z"));
    const c = await opprettOnske(prisma, ola.id, { ...grunn, tittel: "C" }, new Date("2026-12-03T10:00:00Z"));
    const d = await opprettOnske(prisma, ola.id, { ...grunn, tittel: "D" }, new Date("2026-12-04T10:00:00Z"));
    await byttStemme(prisma, a.id, magnus.id);
    await byttStemme(prisma, d.id, magnus.id);
    await settOnskeStatus(prisma, d.id, { status: "ferdig", svar: null });
    expect((await hentOnsker(prisma, magnus.id)).map((o) => o.tittel)).toEqual(["A", "C", "B", "D"]);
    expect(await tellApneOnsker(prisma)).toBe(3);
    void b; void c;
  });

  it("setter status og svar, og avviser ukjent status og ukjent ønske", async () => {
    const { prisma, magnus, ola } = await oppsett();
    const { id } = await opprettOnske(prisma, ola.id, grunn);
    await settOnskeStatus(prisma, id, { status: "planlagt", svar: " Kommer i januar " });
    expect((await hentOnsker(prisma, magnus.id))[0]).toMatchObject({ status: "planlagt", svar: "Kommer i januar" });
    await settOnskeStatus(prisma, id, { status: "avvist", svar: "" });
    expect((await hentOnsker(prisma, magnus.id))[0]).toMatchObject({ status: "avvist", svar: null });
    await expect(settOnskeStatus(prisma, id, { status: "tull" as never, svar: null })).rejects.toThrow("Ugyldig status.");
    await expect(settOnskeStatus(prisma, 9999, { status: "ny", svar: null })).rejects.toThrow(ONSKE_FEIL);
  });

  it("lar forfatteren og eiere slette, men ikke andre", async () => {
    const { prisma, magnus, ola } = await oppsett();
    const kari = await prisma.adminUser.create({ data: { brukernavn: "kari", passord: "x", navn: "Kari", rolle: "ansatt" } });
    const mitt = await opprettOnske(prisma, ola.id, grunn);
    const annet = await opprettOnske(prisma, ola.id, { ...grunn, tittel: "Annet" });
    await expect(slettOnske(prisma, mitt.id, { id: kari.id, rolle: "ansatt" })).rejects.toThrow(ONSKE_IKKE_DITT);
    await slettOnske(prisma, mitt.id, { id: ola.id, rolle: "ansatt" });
    await slettOnske(prisma, annet.id, { id: magnus.id, rolle: "eier" });
    expect(await hentOnsker(prisma, magnus.id)).toEqual([]);
    await expect(slettOnske(prisma, 9999, { id: magnus.id, rolle: "eier" })).rejects.toThrow(ONSKE_FEIL);
  });

  it("beholder ønsket når brukeren som sendte det slettes", async () => {
    const { prisma, magnus, ola } = await oppsett();
    await opprettOnske(prisma, ola.id, grunn);
    await prisma.adminUser.delete({ where: { id: ola.id } });
    expect((await hentOnsker(prisma, magnus.id))[0]).toMatchObject({ tittel: "Eksport til Excel", forfatter: null, stemmer: 0 });
  });
});
