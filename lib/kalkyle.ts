import { beregnLaan, type LaanType } from "./okonomi";
import { rundTilOre } from "./penger";

// Regnemotor for kandidater: hva koster det å kjøpe, pusse opp og enten leie ut
// eller selge? Ren funksjon uten databasetilgang. Beløp i kroner, prosent som tall (6,1 = 6,1 %).

export type KalkyleInput = {
  kjopesum: number; omkostninger: number; fellesgjeld: number;
  lopendePerAar: number; // felleskost × 12 + kommunale avg. + eiendomsskatt + forsikring + annet
  laan: { belop: number; rente: number; type: LaanType; lopetidAar: number };
  poster: Array<{ mengde: number; enhetspris: number }>;
  byggetidMnd: number; verdiEtter: number; leieMnd: number;
  salgskostnadProsent: number; skattProsent: number; ledighetProsent: number; vedlikeholdProsent: number;
  // Leieinntekt per måned mens oppussingen pågår. Trekkes fra bærekostnaden.
  leieUnderOppussingMnd?: number;
  // Måneder boligen står ferdig før pengene kommer inn (salgstiden). Koster renter og drift.
  ventetidMnd?: number;
};

export type Kalkyle = {
  oppussing: number; baerekostnad: number; totalinvestering: number; laan: number; egenkapital: number;
  leie: { bruttoYield: number | null; nettoYield: number | null; kontantstromMnd: number; egenkapitalavkastning: number | null };
  // Boligen som verdi etter oppussingen, uansett om den leies ut eller selges.
  verdi: {
    etter: number;
    // Verdien minus alt eieren har lagt ut (uten fellesgjeld). Før salgskostnader og skatt.
    verdiskaping: number;
    // Verdien minus lånet: egenkapitalen som står i boligen.
    egenkapitalIBoligen: number;
    // Lån og andel fellesgjeld i prosent av verdien etter oppussingen med fellesgjeld.
    belaaningsgrad: number | null;
  };
  salg: { fortjenesteForSkatt: number; skatt: number; fortjeneste: number; egenkapitalavkastning: number | null; verdiPerOppussingskrone: number | null };
};

// Prosent med én desimal, eller null når nevneren ikke er positiv.
function prosent(teller: number, nevner: number): number | null {
  if (!(nevner > 0)) return null;
  return Math.round((teller / nevner) * 1000) / 10;
}

// Mellomregningen kalkylen og regnestykket deler, så tallene alltid stemmer overens.
function mellomregn(input: KalkyleInput) {
  const oppussing = input.poster.reduce((s, p) => s + p.mengde * p.enhetspris, 0);

  // Første termin brukes som månedlig rente og avdrag.
  const termin = beregnLaan({ ...input.laan, startDato: "2000-01-01", termingebyr: 0 }, "2000-01-01");
  const driftMnd = input.lopendePerAar / 12;
  // Måneder fra kjøp til boligen gir inntekt: byggetiden pluss salgstiden.
  const baereMnd = input.byggetidMnd + (input.ventetidMnd ?? 0);
  const renterIPerioden = termin.renter * baereMnd;
  const driftIPerioden = driftMnd * baereMnd;
  const leieUnderOppussing = (input.leieUnderOppussingMnd ?? 0) * input.byggetidMnd;
  // Netto: renter og drift fram til boligen gir inntekt, minus leie under oppussingen.
  const baerekostnad = renterIPerioden + driftIPerioden - leieUnderOppussing;

  const totalinvestering = input.kjopesum + input.omkostninger + input.fellesgjeld + oppussing + baerekostnad;
  const egenkapital = Math.max(0, totalinvestering - input.laan.belop - input.fellesgjeld);

  const aarsleie = input.leieMnd * 12;
  const vedlikehold = (aarsleie * input.vedlikeholdProsent) / 100;
  const ledighet = (aarsleie * input.ledighetProsent) / 100;
  const aarligNetto = aarsleie - ledighet - input.lopendePerAar - vedlikehold;

  const salgskostnad = (input.verdiEtter * input.salgskostnadProsent) / 100;
  // Kjøper overtar fellesgjelden og verdiEtter er pris uten den, så fortjenesten
  // regnes mot eierens egen utlegg: totalinvestering uten fellesgjeld.
  const fortjenesteForSkatt = input.verdiEtter - salgskostnad - (totalinvestering - input.fellesgjeld);
  const skatt = fortjenesteForSkatt > 0 ? (fortjenesteForSkatt * input.skattProsent) / 100 : 0;
  const fortjeneste = fortjenesteForSkatt - skatt;

  return {
    oppussing, termin, driftMnd, baereMnd, renterIPerioden, driftIPerioden, leieUnderOppussing, baerekostnad,
    totalinvestering, egenkapital, aarsleie, vedlikehold, ledighet, aarligNetto, salgskostnad, fortjenesteForSkatt, skatt, fortjeneste,
  };
}

export function beregnKalkyle(input: KalkyleInput): Kalkyle {
  const { oppussing, termin, baerekostnad, totalinvestering, egenkapital, aarsleie, aarligNetto, fortjenesteForSkatt, skatt, fortjeneste } =
    mellomregn(input);

  const verdiPerOppussingskrone =
    oppussing > 0 ? Math.round(((input.verdiEtter - input.kjopesum) / oppussing) * 100) / 100 : null;

  return {
    oppussing: rundTilOre(oppussing),
    baerekostnad: rundTilOre(baerekostnad),
    totalinvestering: rundTilOre(totalinvestering),
    laan: rundTilOre(input.laan.belop),
    egenkapital: rundTilOre(egenkapital),
    leie: {
      bruttoYield: prosent(aarsleie, totalinvestering),
      nettoYield: prosent(aarligNetto, totalinvestering),
      kontantstromMnd: rundTilOre(aarligNetto / 12 - termin.renter - termin.avdrag),
      egenkapitalavkastning: prosent(aarligNetto - termin.renter * 12, egenkapital),
    },
    verdi: {
      etter: rundTilOre(input.verdiEtter),
      verdiskaping: rundTilOre(input.verdiEtter - (totalinvestering - input.fellesgjeld)),
      egenkapitalIBoligen: rundTilOre(input.verdiEtter - input.laan.belop),
      belaaningsgrad: prosent(input.laan.belop + input.fellesgjeld, input.verdiEtter + input.fellesgjeld),
    },
    salg: {
      fortjenesteForSkatt: rundTilOre(fortjenesteForSkatt),
      skatt: rundTilOre(skatt),
      fortjeneste: rundTilOre(fortjeneste),
      egenkapitalavkastning: prosent(fortjeneste, egenkapital),
      verdiPerOppussingskrone,
    },
  };
}

export type Stresstest = { rente: Kalkyle; oppussing: Kalkyle; leie: Kalkyle };

// Renteøkningen i prosentpoeng en låntaker skal tåle etter utlånsforskriften.
export const STRESSTEST_RENTE = 3;

// Rente +3 prosentpoeng, oppussing +20 %, leie −10 %.
export function beregnStresstest(input: KalkyleInput): Stresstest {
  return {
    rente: beregnKalkyle({ ...input, laan: { ...input.laan, rente: input.laan.rente + STRESSTEST_RENTE } }),
    oppussing: beregnKalkyle({ ...input, poster: input.poster.map((p) => ({ ...p, enhetspris: p.enhetspris * 1.2 })) }),
    leie: beregnKalkyle({ ...input, leieMnd: input.leieMnd * 0.9 }),
  };
}

// Én linje i et regnestykke. Beløpet har fortegn: inntekter er positive, kostnader negative.
export type RegneLinje = { navn: string; belop: number; hjelp?: string };
export type Regnestykke = {
  // Fra salgspris til fortjeneste etter skatt. Linjene summerer seg til `forSkatt`.
  salg: { linjer: RegneLinje[]; forSkatt: number; skatt: RegneLinje; etterSkatt: number };
  // En vanlig måned med utleie. Linjene summerer seg til `kontantstrom`.
  leie: { linjer: RegneLinje[]; kontantstrom: number };
};

const mndTekst = (antall: number) => (antall === 1 ? "1 måned" : `${String(antall).replace(".", ",")} måneder`);
const pstTekst = (verdi: number) => `${String(verdi).replace(".", ",")} %`;

// Regnestykket bak hovedtallene, linje for linje. Bruker samme mellomregning som
// `beregnKalkyle`, så summen er alltid tallet som vises på resultatkortet.
export function beregnRegnestykke(input: KalkyleInput): Regnestykke {
  const m = mellomregn(input);
  const linje = (navn: string, belop: number, hjelp?: string): RegneLinje => ({ navn, belop: rundTilOre(belop), ...(hjelp ? { hjelp } : {}) });

  const salg = [
    linje("Salgspris", input.verdiEtter, input.fellesgjeld > 0 ? "Uten fellesgjeld, som kjøperen overtar" : undefined),
    linje("Salgskostnader", -m.salgskostnad, `${pstTekst(input.salgskostnadProsent)} av salgsprisen`),
    linje("Kjøpesum", -input.kjopesum),
    linje("Omkostninger ved kjøpet", -input.omkostninger),
    linje("Oppussing", -m.oppussing),
    linje("Renter til boligen er solgt", -m.renterIPerioden, `${mndTekst(m.baereMnd)} à ${Math.round(m.termin.renter).toLocaleString("nb-NO")} kr`),
    linje("Felleskost, avgifter og forsikring", -m.driftIPerioden, `${mndTekst(m.baereMnd)} à ${Math.round(m.driftMnd).toLocaleString("nb-NO")} kr`),
    ...(m.leieUnderOppussing !== 0 ? [linje("Leie under oppussingen", m.leieUnderOppussing, mndTekst(input.byggetidMnd))] : []),
  ];

  const leie = [
    linje("Leie", input.leieMnd),
    linje("Ledighet", -m.ledighet / 12, `${pstTekst(input.ledighetProsent)} av leien`),
    linje("Felleskost, avgifter og forsikring", -m.driftMnd),
    linje("Vedlikehold", -m.vedlikehold / 12, `${pstTekst(input.vedlikeholdProsent)} av leien`),
    linje("Renter", -m.termin.renter, `${pstTekst(input.laan.rente)} av ${Math.round(input.laan.belop).toLocaleString("nb-NO")} kr`),
    linje("Avdrag", -m.termin.avdrag, m.termin.avdrag > 0 ? "Nedbetaling av lånet, ikke en kostnad" : undefined),
  ];

  return {
    salg: {
      linjer: salg,
      forSkatt: rundTilOre(m.fortjenesteForSkatt),
      skatt: linje("Skatt på gevinsten", -m.skatt, m.fortjenesteForSkatt > 0 ? pstTekst(input.skattProsent) : "Ingen skatt når det går med tap"),
      etterSkatt: rundTilOre(m.fortjeneste),
    },
    leie: { linjer: leie, kontantstrom: rundTilOre(m.aarligNetto / 12 - m.termin.renter - m.termin.avdrag) },
  };
}
