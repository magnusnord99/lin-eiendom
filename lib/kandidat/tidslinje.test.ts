import { describe, it, expect } from "vitest";
import { beregnKalkyle, type KalkyleInput } from "../kalkyle";
import { beregnTidslinje, leggPaaSelskapet, leggTilManeder, manederMellom } from "./tidslinje";

const grunn: KalkyleInput = {
  kjopesum: 2_000_000, omkostninger: 50_000, fellesgjeld: 0, lopendePerAar: 36_000,
  laan: { belop: 1_700_000, rente: 6, type: "avdragsfri", lopetidAar: 25 },
  poster: [{ mengde: 1, enhetspris: 300_000 }],
  byggetidMnd: 3, verdiEtter: 2_800_000, leieMnd: 15_000,
  salgskostnadProsent: 2, skattProsent: 22, ledighetProsent: 0, vedlikeholdProsent: 0,
};
const sum = (tall: number[]) => tall.reduce((a, b) => a + b, 0);

describe("måneder", () => {
  it("regner over årsskifter", () => {
    expect(leggTilManeder("2026-12", 1)).toBe("2027-01");
    expect(leggTilManeder("2026-11", 14)).toBe("2028-01");
    expect(manederMellom("2026-12", "2027-03")).toBe(3);
  });
});

describe("beregnTidslinje, utleie", () => {
  const t = beregnTidslinje({ kalkyle: grunn, strategi: "leie", start: "2027-01", maneder: 12 });

  it("betaler egenkapitalen ved kjøpet og oppussingen jevnt mens den pågår", () => {
    expect(t.maneder[0].kjop).toBe(350_000);
    expect(t.maneder.map((m) => m.oppussing).slice(0, 4)).toEqual([100_000, 100_000, 100_000, 0]);
    expect(t.maneder[0].hendelser).toEqual(["Kjøp", "Oppussing starter"]);
  });

  it("gir ingen leie før oppussingen er ferdig", () => {
    expect(t.maneder.slice(0, 3).map((m) => m.leie)).toEqual([0, 0, 0]);
    expect(t.maneder[3].leie).toBe(15_000);
    expect(t.maneder[3].hendelser).toContain("Oppussing ferdig, utleie starter");
    expect(t.ferdig).toBe("2027-04");
    expect(t.solgt).toBeNull();
  });

  it("betaler drift hver måned og renter fra måneden etter kjøpet", () => {
    expect(t.maneder[0]).toMatchObject({ drift: 3_000, renter: 0 });
    expect(t.maneder[1]).toMatchObject({ drift: 3_000, renter: 8_500, avdrag: 0 });
    // 15 000 leie − 3 000 drift − 8 500 renter
    expect(t.maneder[5].kontantstrom).toBe(3_500);
    expect(t.driftMnd).toBe(3_500);
  });

  it("finner hvor mye kjøpet binder på det meste", () => {
    // Kjøp 350 000 + oppussing 300 000 + tre måneder drift + to terminer renter.
    expect(t.bundet).toBe(-(350_000 + 300_000 + 9_000 + 17_000));
    expect(t.bundetManed).toBe("2027-03");
    expect(t.tjentInn).toBeNull();
  });

  it("tar med leie under oppussingen, ledighet og vedlikehold", () => {
    const med = beregnTidslinje({
      kalkyle: { ...grunn, leieUnderOppussingMnd: 8_000, ledighetProsent: 10, vedlikeholdProsent: 5 },
      strategi: "leie", start: "2027-01", maneder: 6,
    });
    expect(med.maneder.slice(0, 4).map((m) => m.leie)).toEqual([8_000, 8_000, 8_000, 13_500]);
    expect(med.maneder[0].hendelser).toContain("Leie under oppussingen");
    expect(med.maneder[2].drift).toBe(3_000);
    expect(med.maneder[3].drift).toBe(3_750);
  });

  it("starter utleien med en gang uten oppussingstid", () => {
    const uten = beregnTidslinje({ kalkyle: { ...grunn, byggetidMnd: 0 }, strategi: "leie", start: "2027-01", maneder: 3 });
    expect(uten.maneder[0]).toMatchObject({ oppussing: 300_000, leie: 15_000 });
    expect(uten.byggeMnd).toBe(0);
  });
});

describe("beregnTidslinje, salg", () => {
  const kalkyle = { ...grunn, ventetidMnd: 2 };
  const t = beregnTidslinje({ kalkyle, strategi: "salg", start: "2027-01", maneder: 12 });

  it("får salgssummen først når boligen er pusset opp og solgt", () => {
    expect(t.solgt).toBe("2027-06");
    expect(t.maneder.slice(0, 5).every((m) => m.salg === 0 && m.leie === 0)).toBe(true);
    expect(t.maneder[3].hendelser).toContain("Oppussing ferdig, legges ut for salg");
    expect(t.maneder[5].hendelser).toContain("Salg");
    const skatt = beregnKalkyle(kalkyle).salg.skatt;
    // Salgspris − 2 % salgskostnad − innfrielse av lånet − skatt.
    expect(t.maneder[5].salg).toBe(2_800_000 - 56_000 - 1_700_000 - skatt);
  });

  it("har ingen kostnader etter salget", () => {
    expect(t.maneder.slice(6).every((m) => m.kontantstrom === 0)).toBe(true);
    expect(t.driftMnd).toBe(0);
  });

  it("ender på samme fortjeneste som kalkylen", () => {
    // Kalkylen regner renter og drift i fem måneder; tidslinjen betaler drift også i salgsmåneden.
    const fortjeneste = beregnKalkyle(kalkyle).salg.fortjeneste;
    expect(sum(t.maneder.map((m) => m.kontantstrom))).toBeCloseTo(fortjeneste - 3_000, 0);
    expect(t.tjentInn).toBe("2027-06");
  });

  it("selger samme måned som oppussingen er ferdig når salgstiden er 0", () => {
    const rett = beregnTidslinje({ kalkyle: { ...grunn, ventetidMnd: 0 }, strategi: "salg", start: "2027-01", maneder: 6 });
    expect(rett.solgt).toBe("2027-04");
    expect(rett.maneder[3].hendelser).toEqual(["Salg"]);
  });

  it("runder deler av en måned opp", () => {
    const delvis = beregnTidslinje({ kalkyle: { ...grunn, byggetidMnd: 2.3, ventetidMnd: 1.5 }, strategi: "salg", start: "2027-01", maneder: 8 });
    expect(delvis.byggeMnd).toBe(3);
    expect(delvis.solgt).toBe("2027-06");
  });
});

describe("leggPaaSelskapet", () => {
  it("legger scenariet oppå selskapets kontantstrøm fra kjøpsmåneden", () => {
    const selskap = ["2026-12", "2027-01", "2027-02", "2027-03"].map((maned) => ({ maned, kontantstrom: 10_000 }));
    const scenario = beregnTidslinje({ kalkyle: { ...grunn, byggetidMnd: 0, poster: [] }, strategi: "leie", start: "2027-01", maneder: 3 }).maneder;
    const rader = leggPaaSelskapet({ forste: "2026-12", selskap, scenario, disponibelt: 400_000 });

    expect(rader.map((r) => r.scenario)).toEqual([0, -338_000, 3_500, 3_500]);
    expect(rader.map((r) => r.saldoUten)).toEqual([410_000, 420_000, 430_000, 440_000]);
    expect(rader.map((r) => r.saldoMed)).toEqual([410_000, 82_000, 95_500, 109_000]);
    expect(rader[1].hendelser).toContain("Kjøp");
    expect(rader[0].hendelser).toEqual([]);
  });
});

describe("restgjeld", () => {
  it("følger lånet ved utleie og er 0 etter et salg", () => {
    const leie = beregnTidslinje({ kalkyle: grunn, strategi: "leie", start: "2027-01", maneder: 6 });
    expect(leie.maneder.map((m) => m.restgjeld)).toEqual(Array(6).fill(1_700_000));
    const salg = beregnTidslinje({ kalkyle: { ...grunn, ventetidMnd: 2 }, strategi: "salg", start: "2027-01", maneder: 8 });
    expect(salg.maneder[4].restgjeld).toBe(1_700_000);
    expect(salg.maneder[5].restgjeld).toBe(0);
    expect(salg.maneder[7].restgjeld).toBe(0);
  });
});
