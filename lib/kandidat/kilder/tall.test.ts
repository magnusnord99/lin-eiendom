import { describe, it, expect } from "vitest";
import { tolkTall, tolkTallMedEnhet } from "./tall";

describe("tolkTall", () => {
  it.each([
    ["2 490 000 kr", 2490000],
    ["2 490 000 kr", 2490000],
    ["2 490 000 kr", 2490000],
    ["2.490.000", 2490000],
    ["20 410 kr per år", 20410],
    ["74 m² (BRA-i)", 74],
    ["1 574,-", 1574],
    ["1 574,50 kr", 1574],
    ["879 m² (eiet)", 879],
    ["1957", 1957],
  ])("leser %j som %i", (tekst, forventet) => {
    expect(tolkTall(tekst)).toBe(forventet);
  });

  it.each(["", "Ikke oppgitt", "kr", "m²"])("gir null for %j", (tekst) => {
    expect(tolkTall(tekst)).toBeNull();
  });

  it("gir null for tall som ikke er trygge heltall", () => {
    expect(tolkTall("9".repeat(40))).toBeNull();
  });
});

describe("tolkTallMedEnhet", () => {
  it.each([
    ["1 200 kr per måned", "aar", 14_400],
    ["1 200 kr per mnd", "aar", 14_400],
    ["1 200 kr/mnd.", "aar", 14_400],
    ["1 200 kr pr. md.", "aar", 14_400],
    ["1 200 kr månedlig", "aar", 14_400],
    ["20 410 kr per år", "aar", 20_410],
    ["20 410 kr", "aar", 20_410],
    ["48 000 kr per år", "mnd", 4_000],
    ["48 000 kr årlig", "mnd", 4_000],
    ["10 000 kr/år", "mnd", 833],
    ["3 450 kr per mnd", "mnd", 3_450],
    // Begge perioder i samme tekst: det første tallet gjelder feltets egen periode.
    ["20 410 kr per år (1 701 kr per mnd)", "aar", 20_410],
    ["3 450 kr/mnd. Årlig justering", "mnd", 3_450],
    ["3 450 kr", "mnd", 3_450],
    ["2 490 000 kr", null, 2_490_000],
    ["Byggeår 1957", null, 1957],
  ] as const)("leser %j for et felt per %s som %i", (tekst, periode, forventet) => {
    expect(tolkTallMedEnhet(tekst, periode)).toBe(forventet);
  });

  it.each(["1,5 mill", "1,5 mill. kr", "2 MILL", "Ikke oppgitt"])("gir null for %j", (tekst) => {
    expect(tolkTallMedEnhet(tekst, null)).toBeNull();
    expect(tolkTallMedEnhet(tekst, "aar")).toBeNull();
  });
});
