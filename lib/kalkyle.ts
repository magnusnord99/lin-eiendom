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

export function beregnKalkyle(input: KalkyleInput): Kalkyle {
  const oppussing = input.poster.reduce((s, p) => s + p.mengde * p.enhetspris, 0);

  // Første termin brukes som månedlig rente og avdrag.
  const termin = beregnLaan({ ...input.laan, startDato: "2000-01-01", termingebyr: 0 }, "2000-01-01");
  // Netto: renter og drift fram til boligen gir inntekt, minus leie under oppussingen.
  const baerekostnad =
    (termin.renter + input.lopendePerAar / 12) * (input.byggetidMnd + (input.ventetidMnd ?? 0)) -
    (input.leieUnderOppussingMnd ?? 0) * input.byggetidMnd;

  const totalinvestering = input.kjopesum + input.omkostninger + input.fellesgjeld + oppussing + baerekostnad;
  const egenkapital = Math.max(0, totalinvestering - input.laan.belop - input.fellesgjeld);

  const aarsleie = input.leieMnd * 12;
  const vedlikehold = (aarsleie * input.vedlikeholdProsent) / 100;
  const aarligNetto = aarsleie * (1 - input.ledighetProsent / 100) - input.lopendePerAar - vedlikehold;

  const salgskostnad = (input.verdiEtter * input.salgskostnadProsent) / 100;
  // Kjøper overtar fellesgjelden og verdiEtter er pris uten den, så fortjenesten
  // regnes mot eierens egen utlegg: totalinvestering uten fellesgjeld.
  const fortjenesteForSkatt = input.verdiEtter - salgskostnad - (totalinvestering - input.fellesgjeld);
  const skatt = fortjenesteForSkatt > 0 ? (fortjenesteForSkatt * input.skattProsent) / 100 : 0;
  const fortjeneste = fortjenesteForSkatt - skatt;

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
