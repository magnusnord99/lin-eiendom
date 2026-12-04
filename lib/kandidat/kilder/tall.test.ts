import { describe, it, expect } from "vitest";
import { tolkTall } from "./tall";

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
