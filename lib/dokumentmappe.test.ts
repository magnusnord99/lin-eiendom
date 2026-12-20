import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { createTestDb } from "../tests/helpers/testDb";
import { opprettDokument } from "./dokument";
import {
  MAPPE_FINNES, MAPPE_IKKE_FUNNET, MAPPE_IKKE_TOM, MAPPE_I_SEG_SELV, UGYLDIG_DELPROSJEKT, UGYLDIG_KATEGORI,
  endreDokument, flyttDokument, flyttMappe, hentMapper, opprettMappe, sikreMapper, slettTomMappe,
} from "./dokumentmappe";

async function oppsett() {
  const prisma = await createTestDb();
  const bolig = (tittel: string) => prisma.bolig.create({ data: { tittel, adresse: tittel, by: "Ålesund", type: "salg", beskrivelse: "" } });
  const [a, b] = [await bolig("A"), await bolig("B")];
  const bruker = await prisma.adminUser.create({ data: { brukernavn: "m", passord: "x", navn: "M", rolle: "eier" } });
  let n = 0;
  const fil = (mappe: string | null, eiendomId = a.id, kategori: "annet" | "dokumentasjon" = "annet") =>
    opprettDokument(prisma, { eiendomId, kategori, navn: "f.pdf", blobPathname: `p${n++}`, mimeType: "application/pdf", storrelse: 1, opplastetAvBrukerId: bruker.id, mappe });
  const mappeTil = async (id: number) => (await prisma.dokument.findUniqueOrThrow({ where: { id } })).mappe;
  return { prisma, a, b, fil, mappeTil };
}

describe("dokumentmapper", () => {
  it("en tom mappe blir værende, og samme navn kan ikke brukes to ganger", async () => {
    const { prisma, a, b, fil } = await oppsett();
    expect(await opprettMappe(prisma, a.id, " Bad / Fliser ")).toBe("Bad/Fliser");
    await fil("Gammel/Mappe");
    expect(await hentMapper(prisma, a.id)).toEqual(["Bad", "Bad/Fliser", "Gammel", "Gammel/Mappe"]);
    expect(await hentMapper(prisma, b.id)).toEqual([]);
    await expect(opprettMappe(prisma, a.id, "Gammel")).rejects.toThrow(MAPPE_FINNES);
    await Promise.all([1, 2, 3].map(() => sikreMapper(prisma, a.id, "Samtidig/Under")));
    expect(await prisma.dokumentmappe.count({ where: { sti: "Samtidig/Under" } })).toBe(1);
  }, 30000);

  it("flytter en fil, og mappen den lå i blir værende", async () => {
    const { prisma, a, b, fil, mappeTil } = await oppsett();
    const f = await fil("Inn/Dyp");
    await opprettMappe(prisma, a.id, "Ut");
    await opprettMappe(prisma, b.id, "Bare hos B");
    await flyttDokument(prisma, f.id, "Ut");
    expect(await mappeTil(f.id)).toBe("Ut");
    expect(await hentMapper(prisma, a.id)).toEqual(["Inn", "Inn/Dyp", "Ut"]);
    await flyttDokument(prisma, f.id, "");
    expect(await mappeTil(f.id)).toBeNull();
    await expect(flyttDokument(prisma, f.id, "Bare hos B")).rejects.toThrow(MAPPE_IKKE_FUNNET);
    const bilde = await fil(null, a.id, "dokumentasjon");
    await expect(flyttDokument(prisma, bilde.id, "Ut")).rejects.toThrow("Fant ikke dokumentet.");
  }, 30000);

  it("flytter en mappe med alt innholdet, men ikke naboer med lignende navn", async () => {
    const { prisma, a, b, fil, mappeTil } = await oppsett();
    const [i, under, nabo, hosB] = [await fil("X/Bad"), await fil("X/Bad/Fliser"), await fil("X/Bad 2"), await fil("X/Bad", b.id)];
    await opprettMappe(prisma, a.id, "X/Bad/Tom");
    await opprettMappe(prisma, a.id, "Mål");
    expect(await flyttMappe(prisma, a.id, "X/Bad", "Mål")).toBe("Mål/Bad");
    expect(await Promise.all([i, under, nabo, hosB].map((d) => mappeTil(d.id)))).toEqual(["Mål/Bad", "Mål/Bad/Fliser", "X/Bad 2", "X/Bad"]);
    expect(await hentMapper(prisma, a.id)).toEqual(["Mål", "Mål/Bad", "Mål/Bad/Fliser", "Mål/Bad/Tom", "X", "X/Bad 2"]);
    await expect(flyttMappe(prisma, a.id, "Mål", "Mål/Bad")).rejects.toThrow(MAPPE_I_SEG_SELV);
    await opprettMappe(prisma, a.id, "Bad");
    await expect(flyttMappe(prisma, a.id, "Mål/Bad", "")).rejects.toThrow(MAPPE_FINNES);
    expect(await mappeTil(i.id)).toBe("Mål/Bad");
  }, 30000);

  it("sletter bare mapper uten filer", async () => {
    const { prisma, a, fil } = await oppsett();
    await opprettMappe(prisma, a.id, "Bad/Tom");
    await opprettMappe(prisma, a.id, "Bad 2");
    const f = await fil("Bad/Fliser");
    await expect(slettTomMappe(prisma, a.id, "Bad")).rejects.toThrow(MAPPE_IKKE_TOM);
    await prisma.dokument.delete({ where: { id: f.id } });
    await slettTomMappe(prisma, a.id, "Bad");
    expect(await hentMapper(prisma, a.id)).toEqual(["Bad 2"]);
    // Mapper alene hindrer ikke at en bolig slettes.
    await prisma.bolig.delete({ where: { id: a.id } });
    expect(await prisma.dokumentmappe.count()).toBe(0);
  }, 30000);

  it("endrer kategori og delprosjekt, men ikke til et delprosjekt på en annen bolig", async () => {
    const { prisma, a, b, fil } = await oppsett();
    const f = await fil(null);
    const egen = await prisma.delprosjekt.create({ data: { eiendomId: a.id, navn: "Bad" } });
    const annen = await prisma.delprosjekt.create({ data: { eiendomId: b.id, navn: "Bad" } });
    await endreDokument(prisma, f.id, { kategori: "faktura", delprosjektId: egen.id });
    expect(await prisma.dokument.findUniqueOrThrow({ where: { id: f.id } })).toMatchObject({ kategori: "faktura", delprosjektId: egen.id });
    await expect(endreDokument(prisma, f.id, { kategori: "faktura", delprosjektId: annen.id })).rejects.toThrow(UGYLDIG_DELPROSJEKT);
    await expect(endreDokument(prisma, f.id, { kategori: "dokumentasjon", delprosjektId: null })).rejects.toThrow(UGYLDIG_KATEGORI);
  }, 30000);

  it("migrasjonen tar med dagens mapper og overmappene deres", async () => {
    const { prisma, a, b, fil } = await oppsett();
    await Promise.all([fil("Boligmappe/Tegninger/Bad"), fil("Boligmappe/Tegninger"), fil(null), fil("Ærlig", b.id)]);
    const sql = readFileSync("prisma/migrations/20261220110000_dokumentmapper/migration.sql", "utf-8");
    await prisma.$executeRawUnsafe(sql.slice(sql.indexOf("WITH RECURSIVE")));
    const rader = await prisma.dokumentmappe.findMany({ orderBy: [{ eiendomId: "asc" }, { sti: "asc" }] });
    expect(rader.map((r) => [r.eiendomId, r.sti])).toEqual([
      [a.id, "Boligmappe"], [a.id, "Boligmappe/Tegninger"], [a.id, "Boligmappe/Tegninger/Bad"], [b.id, "Ærlig"],
    ]);
  }, 30000);
});
