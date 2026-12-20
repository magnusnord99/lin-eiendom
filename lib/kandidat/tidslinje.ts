import { beregnKalkyle, type KalkyleInput } from "../kalkyle";
import { restgjeldEtter, terminEtter, type LaanVilkaar } from "../okonomi";
import { rundTilOre } from "../penger";

// Måned for måned: hva et scenario tar ut av og gir tilbake til kassen. Kjøpet
// skjer i første måned, oppussingen betales jevnt mens den pågår, og leie eller
// salgssum kommer først når oppussingen er ferdig. Ren funksjon uten databasetilgang.

export type TidslinjeStrategi = "leie" | "salg";

export type ScenarioManed = {
  // åååå-mm
  maned: string;
  // Egenkapital ved kjøpet (kjøpesum og omkostninger minus lån). Utbetaling.
  kjop: number;
  oppussing: number;
  // Leieinntekt etter ledighet, også leie under oppussingen.
  leie: number;
  // Løpende kostnader og vedlikehold.
  drift: number;
  renter: number;
  avdrag: number;
  // Salgssum minus salgskostnad, innfrielse av lånet og skatt.
  salg: number;
  kontantstrom: number;
  // Summen av kontantstrømmen fra og med kjøpet.
  akkumulert: number;
  // Det som står igjen av lånet ved månedens slutt. 0 etter et salg.
  restgjeld: number;
  hendelser: string[];
};

export type Tidslinje = {
  maneder: ScenarioManed[];
  // Hele måneder oppussingen varer, og måneden den er ferdig (åååå-mm).
  byggeMnd: number;
  ferdig: string;
  // Måneden salgssummen kommer inn, eller null ved utleie.
  solgt: string | null;
  // Det laveste punktet i akkumulert kontantstrøm: så mye binder kjøpet på det meste.
  bundet: number;
  bundetManed: string;
  // Første måned etter kjøpet der pengene er tjent inn igjen, eller null innenfor perioden.
  tjentInn: string | null;
  // Kontantstrøm per måned når boligen er i vanlig utleie (0 ved salg).
  driftMnd: number;
};

const to = (tall: number) => String(tall).padStart(2, "0");

export function leggTilManeder(maned: string, antall: number): string {
  const [aar, m] = maned.split("-").map(Number);
  const indeks = aar * 12 + (m - 1) + antall;
  return `${Math.floor(indeks / 12)}-${to((indeks % 12) + 1)}`;
}

export const manederMellom = (fra: string, til: string): number => {
  const [fa, fm] = fra.split("-").map(Number);
  const [ta, tm] = til.split("-").map(Number);
  return (ta - fa) * 12 + (tm - fm);
};

export function beregnTidslinje(input: {
  kalkyle: KalkyleInput;
  strategi: TidslinjeStrategi;
  // Måneden kjøpet gjennomføres, åååå-mm.
  start: string;
  maneder: number;
}): Tidslinje {
  const k = input.kalkyle;
  const resultat = beregnKalkyle(k);
  const laan: LaanVilkaar = { ...k.laan, startDato: "2000-01-01", termingebyr: 0 };

  const byggeMnd = Math.max(0, Math.ceil(k.byggetidMnd - 1e-9));
  const salgMnd = input.strategi === "salg" ? byggeMnd + Math.max(0, Math.ceil((k.ventetidMnd ?? 0) - 1e-9)) : null;
  const oppussingsMnd = Math.max(1, byggeMnd);
  const leieUnder = k.leieUnderOppussingMnd ?? 0;
  const leieNetto = k.leieMnd * (1 - k.ledighetProsent / 100);
  const vedlikehold = (k.leieMnd * k.vedlikeholdProsent) / 100;

  const maneder: ScenarioManed[] = [];
  let akkumulert = 0;
  for (let i = 0; i < input.maneder; i++) {
    const rad: ScenarioManed = {
      maned: leggTilManeder(input.start, i),
      kjop: 0, oppussing: 0, leie: 0, drift: 0, renter: 0, avdrag: 0, salg: 0, kontantstrom: 0, akkumulert: 0, restgjeld: 0, hendelser: [],
    };
    // Etter salget er boligen ute av regnskapet.
    const eid = salgMnd == null || i <= salgMnd;

    if (i === 0) {
      rad.kjop = k.kjopesum + k.omkostninger - k.laan.belop;
      rad.hendelser.push("Kjøp");
    }
    if (i < oppussingsMnd && resultat.oppussing > 0) {
      rad.oppussing = resultat.oppussing / oppussingsMnd;
      if (i === 0) rad.hendelser.push(byggeMnd > 0 ? "Oppussing starter" : "Oppussing");
    }
    if (eid) {
      rad.drift = k.lopendePerAar / 12;
      if (i >= 1) {
        // Første termin forfaller måneden etter kjøpet.
        const termin = terminEtter(laan, i - 1);
        rad.renter = termin.renter;
        rad.avdrag = termin.avdrag;
      }
    }
    if (i < byggeMnd) {
      rad.leie = leieUnder;
      if (i === 0 && leieUnder > 0) rad.hendelser.push("Leie under oppussingen");
    } else if (input.strategi === "leie") {
      rad.leie = leieNetto;
      rad.drift += vedlikehold;
      if (i === byggeMnd) rad.hendelser.push(byggeMnd > 0 ? "Oppussing ferdig, utleie starter" : "Utleie starter");
    } else if (i === byggeMnd && byggeMnd > 0 && salgMnd !== byggeMnd) {
      rad.hendelser.push("Oppussing ferdig, legges ut for salg");
    }
    if (salgMnd != null && i === salgMnd) {
      const salgskostnad = (k.verdiEtter * k.salgskostnadProsent) / 100;
      rad.salg = k.verdiEtter - salgskostnad - restgjeldEtter(laan, i) - resultat.salg.skatt;
      rad.hendelser.push("Salg");
    }

    rad.restgjeld = salgMnd != null && i >= salgMnd ? 0 : restgjeldEtter(laan, i);
    rad.kontantstrom = rad.leie + rad.salg - rad.kjop - rad.oppussing - rad.drift - rad.renter - rad.avdrag;
    akkumulert += rad.kontantstrom;
    rad.akkumulert = akkumulert;
    for (const felt of ["kjop", "oppussing", "leie", "drift", "renter", "avdrag", "salg", "kontantstrom", "akkumulert", "restgjeld"] as const) {
      rad[felt] = rundTilOre(rad[felt]);
    }
    maneder.push(rad);
  }

  const lavest = maneder.reduce((min, m) => (m.akkumulert < min.akkumulert ? m : min), maneder[0]);
  const tjentInn = maneder.find((m, i) => i > 0 && m.akkumulert >= 0)?.maned ?? null;
  const forsteTermin = terminEtter(laan, 0);

  return {
    maneder,
    byggeMnd,
    ferdig: leggTilManeder(input.start, byggeMnd),
    solgt: salgMnd == null ? null : leggTilManeder(input.start, salgMnd),
    bundet: lavest ? Math.min(0, lavest.akkumulert) : 0,
    bundetManed: lavest?.maned ?? input.start,
    tjentInn,
    driftMnd:
      input.strategi === "leie"
        ? rundTilOre(leieNetto - vedlikehold - k.lopendePerAar / 12 - forsteTermin.renter - forsteTermin.avdrag)
        : 0,
  };
}

export type SelskapManed = {
  maned: string;
  // Selskapets kontantstrøm uten kjøpet, og det scenariet legger til.
  selskap: number;
  scenario: number;
  sum: number;
  // Penger på konto ved månedens slutt, uten og med kjøpet.
  saldoUten: number;
  saldoMed: number;
  hendelser: string[];
};

// Legger et scenario oppå selskapets egen prognose. Begge seriene er per måned;
// selskapets begynner i `forste`, scenariet i sin kjøpsmåned.
export function leggPaaSelskapet(input: {
  forste: string;
  selskap: Array<{ maned: string; kontantstrom: number }>;
  scenario: ScenarioManed[];
  disponibelt: number;
}): SelskapManed[] {
  const perManed = new Map(input.scenario.map((m) => [m.maned, m]));
  let saldoUten = input.disponibelt;
  let saldoMed = input.disponibelt;
  return input.selskap.map((s) => {
    const sc = perManed.get(s.maned);
    const scenario = sc?.kontantstrom ?? 0;
    saldoUten += s.kontantstrom;
    saldoMed += s.kontantstrom + scenario;
    return {
      maned: s.maned,
      selskap: rundTilOre(s.kontantstrom),
      scenario: rundTilOre(scenario),
      sum: rundTilOre(s.kontantstrom + scenario),
      saldoUten: rundTilOre(saldoUten),
      saldoMed: rundTilOre(saldoMed),
      hendelser: sc?.hendelser ?? [],
    };
  });
}
