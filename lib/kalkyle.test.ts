import { describe, it, expect } from "vitest";
import { beregnKalkyle, beregnStresstest, type KalkyleInput } from "./kalkyle";

const grunn: KalkyleInput = {
  kjopesum: 2_000_000, omkostninger: 50_000, fellesgjeld: 0, lopendePerAar: 24_000,
  laan: { belop: 1_700_000, rente: 6, type: "avdragsfri", lopetidAar: 25 },
  poster: [{ mengde: 10, enhetspris: 12_000 }, { mengde: 70, enhetspris: 1_000 }],
  byggetidMnd: 2, verdiEtter: 2_600_000, leieMnd: 15_000,
  salgskostnadProsent: 2.5, skattProsent: 22, ledighetProsent: 5, vedlikeholdProsent: 5,
};

function alleTallErEndelige(verdi: unknown): boolean {
  if (typeof verdi === "number") return Number.isFinite(verdi);
  if (verdi && typeof verdi === "object") return Object.values(verdi).every(alleTallErEndelige);
  return true;
}

describe("beregnKalkyle", () => {
  it("regner investering, utleie og salg for et kjent eksempel", () => {
    expect(beregnKalkyle(grunn)).toEqual({
      oppussing: 190_000, baerekostnad: 21_000, totalinvestering: 2_261_000, laan: 1_700_000, egenkapital: 561_000,
      leie: { bruttoYield: 8.0, nettoYield: 6.1, kontantstromMnd: 3_000, egenkapitalavkastning: 6.4 },
      verdi: expect.objectContaining({ etter: 2_600_000, verdiskaping: 274_000 + 2_600_000 * 2.5 / 100 }),
      salg: { fortjenesteForSkatt: 274_000, skatt: 60_280, fortjeneste: 213_720, egenkapitalavkastning: 38.1, verdiPerOppussingskrone: 3.16 },
    });
  });

  it("annuitetslån trekker avdrag fra kontantstrømmen", () => {
    const avdragsfri = beregnKalkyle(grunn);
    const annuitet = beregnKalkyle({ ...grunn, laan: { ...grunn.laan, type: "annuitet" } });
    // Første termin regnet for hånd: lån 1 700 000, 6 % rente, 25 år = 300 terminer, r = 0,06 / 12 = 0,005.
    //   (1 + r)^300 = 1,005^300 ≈ 4,4649698
    //   terminbeløp = 1 700 000 × 0,005 × 4,4649698 / (4,4649698 − 1) ≈ 10 953,1238
    //   renter = 1 700 000 × 0,005 = 8 500,00, avdrag = 10 953,1238 − 8 500 ≈ 2 453,12
    // Netto per måned før lån: (15 000 × 12 × 0,95 − 24 000 − 15 000 × 12 × 0,05) / 12 = 138 000 / 12 = 11 500.
    //   kontantstrøm = 11 500 − 8 500,00 − 2 453,12 = 546,88
    expect(annuitet.leie.kontantstromMnd).toBe(546.88);
    expect(annuitet.leie.nettoYield).toBe(avdragsfri.leie.nettoYield);
  });

  it("fellesgjeld øker investeringen men ikke egenkapitalbehovet, og regnes ikke som kostnad ved salg", () => {
    const uten = beregnKalkyle(grunn);
    const k = beregnKalkyle({ ...grunn, fellesgjeld: 300_000 });
    expect(k.totalinvestering).toBe(2_561_000);
    expect(k.egenkapital).toBe(561_000);
    // Kjøper overtar fellesgjelden, så fortjenesten ved salg er den samme som uten.
    expect(k.salg.fortjenesteForSkatt).toBe(274_000);
    expect(k.salg.skatt).toBe(60_280);
    expect(k.salg.fortjeneste).toBe(213_720);
    expect(k.salg.egenkapitalavkastning).toBe(38.1);
    expect(k.leie.bruttoYield!).toBeLessThan(uten.leie.bruttoYield!);
    expect(k.leie.nettoYield!).toBeLessThan(uten.leie.nettoYield!);
  });

  it("tap gir ingen skatt", () => {
    const k = beregnKalkyle({ ...grunn, verdiEtter: 2_000_000 });
    expect(k.salg.skatt).toBe(0);
    expect(k.salg.fortjeneste).toBeLessThan(0);
  });

  it("tomt grunnlag gir null og aldri NaN", () => {
    const tomt: KalkyleInput = {
      ...grunn, kjopesum: 0, omkostninger: 0, lopendePerAar: 0, poster: [], leieMnd: 0, byggetidMnd: 0, verdiEtter: 0,
      laan: { belop: 0, rente: 6, type: "avdragsfri", lopetidAar: 25 },
    };
    const k = beregnKalkyle(tomt);
    expect(k.leie.bruttoYield).toBeNull();
    expect(k.leie.nettoYield).toBeNull();
    expect(k.leie.egenkapitalavkastning).toBeNull();
    expect(k.salg.egenkapitalavkastning).toBeNull();
    expect(k.salg.verdiPerOppussingskrone).toBeNull();
    expect(alleTallErEndelige(k)).toBe(true);
  });

  it("lån lik hele investeringen (egenkapital 0) gir null og aldri NaN", () => {
    const k = beregnKalkyle({
      ...grunn, poster: [], byggetidMnd: 0, lopendePerAar: 0, laan: { ...grunn.laan, belop: 2_050_000 },
    });
    expect(k.egenkapital).toBe(0);
    expect(k.leie.egenkapitalavkastning).toBeNull();
    expect(k.salg.egenkapitalavkastning).toBeNull();
    expect(k.salg.verdiPerOppussingskrone).toBeNull();
    expect(alleTallErEndelige(k)).toBe(true);
  });
});

describe("beregnStresstest", () => {
  it("øker renten, oppussingen og senker leien", () => {
    const s = beregnStresstest(grunn);
    // Rente 6 + 3 = 9 %: 1 700 000 × 0,09 / 12 = 12 750 i renter, + 2 000 i drift, i to måneder.
    expect(s.rente.baerekostnad).toBe(29_500);
    // (180 000 × 0,95 − 24 000 − 9 000) / 12 − 12 750
    expect(s.rente.leie.kontantstromMnd).toBe(-1_250);
    expect(s.oppussing.oppussing).toBe(228_000);
    expect(s.leie.leie.bruttoYield).toBe(7.2);
  });
});

describe("boligen som verdi", () => {
  it("regner verdiskaping, egenkapital i boligen og belåningsgrad", () => {
    const k = beregnKalkyle({
      kjopesum: 2_000_000, omkostninger: 50_000, fellesgjeld: 100_000, lopendePerAar: 0,
      laan: { belop: 1_700_000, rente: 0, type: "avdragsfri", lopetidAar: 25 },
      poster: [{ mengde: 1, enhetspris: 300_000 }], byggetidMnd: 0, verdiEtter: 2_800_000, leieMnd: 15_000,
      salgskostnadProsent: 2, skattProsent: 22, ledighetProsent: 0, vedlikeholdProsent: 0,
    });
    // 2 800 000 − (2 000 000 + 50 000 + 300 000). Fellesgjelden følger boligen og holdes utenfor.
    expect(k.verdi.verdiskaping).toBe(450_000);
    expect(k.verdi.egenkapitalIBoligen).toBe(1_100_000);
    // Fellesgjelden er med på begge sider: (1 700 000 + 100 000) / (2 800 000 + 100 000).
    expect(k.verdi.belaaningsgrad).toBe(62.1);
    // Verdiskapingen er fortjenesten før salgskostnader og skatt.
    expect(k.salg.fortjenesteForSkatt).toBe(450_000 - 56_000);
  });
});
