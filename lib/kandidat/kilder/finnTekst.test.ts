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

  it("leser ikke en etikett som verdi", () => {
    const u = tolkFinnTekst("Boligtype\nEieform\nSelveier");
    expect(u.fakta).not.toHaveProperty("boligtype");
    expect(u.fakta.eieform).toBe("Selveier");
  });

  it("kaster aldri", () => {
    const tomt = { finnkode: null, fakta: {}, mangler: ALLE_FELT };
    expect(tolkFinnTekst("")).toEqual(tomt);
    expect(tolkFinnTekst("Dette er bare en vanlig setning.\nOg en til.")).toEqual(tomt);
    for (const inn of ["\u0000�".repeat(5000), "Rom\n".repeat(200_000), "y".repeat(3_000_000), undefined as unknown as string]) {
      expect(() => tolkFinnTekst(inn)).not.toThrow();
    }
  });
});
