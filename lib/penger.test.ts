import { describe, it, expect } from "vitest";
import { erGyldigBelop, formatKr, rundTilOre, summerBelop, tolkBelop } from "./penger";

describe("penger", () => {
  it("runder til nærmeste øre uten flyttallsstøy", () => {
    expect(rundTilOre(0.1 + 0.2)).toBe(0.3);
    expect(rundTilOre(1.005)).toBe(1.01);
    expect(summerBelop([770.5, 119.6, 129.8])).toBe(1019.9);
  });

  it("godtar positive beløp med høyst to desimaler", () => {
    expect(erGyldigBelop(770.5)).toBe(true);
    expect(erGyldigBelop(5312.03)).toBe(true);
    expect(erGyldigBelop(1)).toBe(true);
  });

  it("avviser 0, negative tall, tre desimaler, overløp og ikke-tall", () => {
    for (const verdi of [0, -1, 1.234, 2_147_483_648, Number.NaN, Number.POSITIVE_INFINITY, "100", null, undefined]) {
      expect(erGyldigBelop(verdi)).toBe(false);
    }
  });

  it("viser hele kroner uten desimaler og øre med to desimaler", () => {
    expect(formatKr(1000).replace(/\s/g, " ")).toBe("1 000 kr");
    expect(formatKr(770.5).replace(/\s/g, " ")).toBe("770,50 kr");
  });

  it("tolker norsk og engelsk desimaltegn", () => {
    expect(tolkBelop("1 234,50")).toBe(1234.5);
    expect(tolkBelop("1234.5")).toBe(1234.5);
    expect(tolkBelop("abc")).toBeNull();
    expect(tolkBelop("")).toBeNull();
  });
});
