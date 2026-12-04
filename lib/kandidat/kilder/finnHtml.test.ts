import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { tolkFinnHtml } from "./finnHtml";
import { ALLE_FELT } from "./felles";

const les = (navn: string) => readFileSync(join(process.cwd(), "tests/fixtures/finn", navn), "utf8");

describe("tolkFinnHtml", () => {
  it("leser testannonsen", () => {
    const u = tolkFinnHtml(les("481806339.html"));
    expect(u.finnkode).toBe("481806339");
    expect(u.fakta).toMatchObject({
      adresse: "Kvernhusåkeren 13", postnummer: "6016", poststed: "Ålesund",
      prisantydning: 2490000, omkostninger: 63340, kommunaleAvgAar: 20410, eiendomsskattAar: 4013,
      formuesverdi: 716932, boligtype: "Tomannsbolig", eieform: "Selveier", soverom: 2, rom: 3,
      braI: 74, bra: 146, tomteareal: 879, byggeaar: 1957, energimerke: "F",
    });
    expect(u.fakta.lat).toBeCloseTo(62.4606, 4);
    expect(u.fakta.lng).toBeCloseTo(6.2835, 4);
    expect(u.fakta.bilder!.length).toBeGreaterThan(0);
    expect(u.fakta.bilder!.every((b) => b.startsWith("https://images.finncdn.no/"))).toBe(true);
    expect(u.fakta.tittel).toContain("Tomannsbolig");
    expect(u.fakta.beskrivelse).toContain("Velkommen til Kvernhusåkeren 13!");
    expect(u.mangler).toContain("felleskostMnd");
    expect(u.mangler).toContain("fellesgjeld");
    expect(u.mangler).not.toContain("prisantydning");
  });

  it("tåler manglende felt", () => {
    const u = tolkFinnHtml(les("uten-felt.html"));
    for (const felt of ["kommunaleAvgAar", "eiendomsskattAar", "energimerke", "tomteareal"] as const) {
      expect(u.fakta).not.toHaveProperty(felt);
      expect(u.mangler).toContain(felt);
    }
    expect(u.fakta.prisantydning).toBe(2490000);
  });

  // Tar om lag 3 sekunder alene og over 10 under en belastet full kjøring, så grensen er 30 sekunder.
  it("kaster aldri", { timeout: 30_000 }, () => {
    const tomt = { finnkode: null, fakta: {}, mangler: ALLE_FELT };
    for (const inn of ["", "<html></html>", "ikke html"]) expect(tolkFinnHtml(inn)).toEqual(tomt);
    for (const inn of [
      "\u0000\u0001�".repeat(1000),
      "<div".repeat(50_000),
      "<dl><dt>Rom</dt>".repeat(20_000),
      "x".repeat(6_000_000),
      undefined as unknown as string,
      null as unknown as string,
    ]) {
      expect(() => tolkFinnHtml(inn)).not.toThrow();
    }
  });

  it("leser fellesgjeld og felleskostnader fra data-testid", () => {
    const u = tolkFinnHtml(
      `<dl><div data-testid="pricing-joint-debt"><dt>Fellesgjeld</dt><dd>312 500 kr</dd></div>` +
        `<div data-testid="pricing-common-monthly-cost"><dt>Felleskost/mnd.</dt><dd>3 450 kr</dd></div></dl>`,
    );
    expect(u.fakta.fellesgjeld).toBe(312500);
    expect(u.fakta.felleskostMnd).toBe(3450);
    expect(u.mangler).not.toContain("fellesgjeld");
    expect(u.mangler).not.toContain("felleskostMnd");
  });

  it("tar hensyn til enhet: per måned blir per år, per år blir per måned, og «mill» leses ikke", () => {
    const u = tolkFinnHtml(
      `<dl><div data-testid="pricing-incicative-price"><dt>Prisantydning</dt><dd>1,5 mill</dd></div>` +
        `<div data-testid="pricing-municipal-fees"><dt>Kommunale avg.</dt><dd>1 200 kr per måned</dd></div>` +
        `<div data-testid="pricing-common-monthly-cost"><dt>Felleskost/mnd.</dt><dd>48 000 kr per år</dd></div></dl>`,
    );
    expect(u.fakta.kommunaleAvgAar).toBe(14_400);
    expect(u.fakta.felleskostMnd).toBe(4_000);
    expect(u.fakta).not.toHaveProperty("prisantydning");
    expect(u.mangler).toContain("prisantydning");
  });

  it("faller tilbake på etiketten når data-testid er endret", () => {
    const u = tolkFinnHtml(
      `<dl><div data-testid="endret-1"><dt>Fellesgjeld</dt><dd>100 000 kr</dd></div>` +
        `<div data-testid="endret-2"><dt>Felleskost/mnd.</dt><dd>2 000 kr</dd></div>` +
        `<div data-testid="endret-3"><dt>Boligtype</dt><dd>Leilighet</dd></div></dl>`,
    );
    expect(u.fakta).toMatchObject({ fellesgjeld: 100000, felleskostMnd: 2000, boligtype: "Leilighet" });
  });

  it("bruker lineær tid på patologisk input", () => {
    for (const inn of [
      "\\".repeat(200_000),
      '"lat\\",1.1,'.repeat(20_000),
      "FINN-kode" + " ".repeat(200_000),
      "FINN-kode ".repeat(50_000),
      "lat=1." + "1".repeat(200_000),
      "<br" + " ".repeat(200_000),
    ]) {
      const start = Date.now();
      tolkFinnHtml(inn);
      expect(Date.now() - start).toBeLessThan(2000);
    }
  });

  it("leser koordinater og finnkode med vanlig mellomrom", () => {
    const u = tolkFinnHtml('<script>"lat\\",62.5,\\"lng\\",6.1</script><div data-testid="object-info">FINN-kode: 123456789</div>');
    expect(u.finnkode).toBe("123456789");
    expect(u.fakta.lat).toBe(62.5);
  });
});
