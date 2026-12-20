import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { tolkFinnTekst } from "./finnTekst";
import { tolkFinnHtml } from "./finnHtml";
import { ALLE_FELT } from "./felles";

const les = (navn: string) => readFileSync(join(process.cwd(), "tests/fixtures/finn", navn), "utf8");

describe("tolkFinnTekst", () => {
  it("leser innlimt annonse", () => {
    const u = tolkFinnTekst(les("481806339.txt"));
    const fraHtml = tolkFinnHtml(les("481806339.html"));
    expect(u.finnkode).toBe("481806339");
    expect(u.fakta).toMatchObject({
      adresse: "Kvernhusåkeren 13", postnummer: "6016", poststed: "Ålesund",
      prisantydning: 2490000, omkostninger: 63340, kommunaleAvgAar: 20410, eiendomsskattAar: 4013,
      formuesverdi: 716932, boligtype: "Tomannsbolig", eieform: "Selveier", soverom: 2, rom: 3,
      braI: 74, bra: 146, tomteareal: 879, byggeaar: 1957,
    });
    expect(u.fakta.tittel).toBe(fraHtml.fakta.tittel);
    expect(u.fakta.beskrivelse).toBe(fraHtml.fakta.beskrivelse);
    expect(u.mangler).toEqual(expect.arrayContaining(["lat", "lng", "bilder", "fellesgjeld", "felleskostMnd"]));
  });

  it("leser etikett og verdi skilt med tabulator", () => {
    const u = tolkFinnTekst("FINN-kode\t481806339\nBoligtype\tLeilighet\nFelleskost/mnd.\t3 450 kr\nFellesgjeld\t100 000 kr");
    expect(u.finnkode).toBe("481806339");
    expect(u.fakta).toMatchObject({ boligtype: "Leilighet", felleskostMnd: 3450, fellesgjeld: 100000 });
  });

  it("tar hensyn til enhet: per måned blir per år, per år blir per måned, og «mill» leses ikke", () => {
    const u = tolkFinnTekst(
      "Prisantydning\n1,5 mill\nKommunale avg.\n1 200 kr per måned\nFelleskost/mnd.\n48 000 kr per år\nEiendomsskatt\n300 kr per mnd",
    );
    expect(u.fakta.kommunaleAvgAar).toBe(14_400);
    expect(u.fakta.felleskostMnd).toBe(4_000);
    expect(u.fakta.eiendomsskattAar).toBe(3_600);
    expect(u.fakta).not.toHaveProperty("prisantydning");
    expect(u.mangler).toContain("prisantydning");
  });

  it("leser ikke en etikett som verdi", () => {
    const u = tolkFinnTekst("Boligtype\nEieform\nSelveier");
    expect(u.fakta).not.toHaveProperty("boligtype");
    expect(u.fakta.eieform).toBe("Selveier");
  });

  it("tar aldri en FINN-etikett som verdi", () => {
    const u = tolkFinnTekst("Boligtype\nEtasje\n1\nEieform\nEksternt bruksareal\n72 m² (BRA-e)");
    expect(u.fakta).not.toHaveProperty("boligtype");
    expect(u.fakta).not.toHaveProperty("eieform");
    expect(u.mangler).toEqual(expect.arrayContaining(["boligtype", "eieform"]));
  });

  it("kaster aldri", () => {
    const tomt = { finnkode: null, fakta: {}, mangler: ALLE_FELT };
    expect(tolkFinnTekst("")).toEqual(tomt);
    expect(tolkFinnTekst("Dette er bare en vanlig setning.\nOg en til.")).toEqual(tomt);
    for (const inn of ["\u0000�".repeat(5000), "Rom\n".repeat(200_000), "y".repeat(3_000_000), undefined as unknown as string]) {
      expect(() => tolkFinnTekst(inn)).not.toThrow();
    }
  });

  it("bruker lineær tid på patologisk input", () => {
    for (const inn of [
      "x".repeat(500_000),
      ", ".repeat(250_000),
      "a, 1234 ".repeat(60_000),
      "Rom\n".repeat(200_000),
      "ab\n".repeat(200_000),
      "1 ".repeat(250_000) + "1111",
      "\t".repeat(300_000),
      ("Prisantydning\n" + "9".repeat(100) + "\n").repeat(5_000),
    ]) {
      const start = Date.now();
      tolkFinnTekst(inn);
      expect(Date.now() - start).toBeLessThan(2000);
    }
  });
});

// Teksten slik nettleseren faktisk gir den ved Cmd+A og kopier (hentet 2026-12-04), med
// navigasjon og bildegalleri foran annonsen og finnkoden skilt med tabulator.
describe("tolkFinnTekst mot ekte innlimt tekst", () => {
  it("leser en selveierannonse limt inn fra nettleseren", () => {
    const u = tolkFinnTekst(les("481806339-innlimt.txt"));
    expect(u.finnkode).toBe("481806339");
    expect(u.fakta).toMatchObject({
      adresse: "Kvernhusåkeren 13", postnummer: "6016", poststed: "Ålesund",
      boligtype: "Tomannsbolig", eieform: "Selveier",
      prisantydning: 2490000, omkostninger: 63340, kommunaleAvgAar: 20410, eiendomsskattAar: 4013, formuesverdi: 716932,
      soverom: 2, rom: 3, braI: 74, bra: 146, tomteareal: 879, byggeaar: 1957,
    });
    expect(u.fakta.tittel).toContain("Tomannsbolig");
    // «Energimerking» står uten verdi (merket er et bilde), og neste etikett «Rom» tas ikke som verdi.
    expect(u.mangler).toEqual(expect.arrayContaining(["energimerke", "fellesgjeld", "felleskostMnd", "lat", "lng", "bilder"]));
  });

  it("leser fellesgjeld og felleskostnader slik en borettslagsannonse oppgir dem", () => {
    const u = tolkFinnTekst([
      "Eksempelvegen 43 E, 6419 Molde", "Prisantydning", "2 450 000 kr", "Totalpris", "2 552 021 kr",
      "Omkostninger", "1 090 kr", "Fellesgjeld", "100 931 kr", "Felleskost/mnd.", "6 418 kr",
      "Formuesverdi", "659 199 kr", "Nøkkelinfo", "Boligtype", "Leilighet", "Eieform", "Andel",
      "Soverom", "2", "Internt bruksareal", "66 m² (BRA-i)", "Bruksareal", "79 m²",
    ].join("\n"));
    expect(u.fakta).toMatchObject({
      prisantydning: 2450000, omkostninger: 1090, fellesgjeld: 100931, felleskostMnd: 6418,
      formuesverdi: 659199, boligtype: "Leilighet", eieform: "Andel", soverom: 2, braI: 66, bra: 79,
    });
    expect(u.mangler).toEqual(expect.arrayContaining(["kommunaleAvgAar", "eiendomsskattAar"]));
  });
});
