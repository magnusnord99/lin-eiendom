import type { PrismaClient } from "@/app/generated/prisma/client";
import { helemaneder, hentOkonomi, perManed, restgjeldEtter, type EiendomOkonomi, type LaanVilkaar, type PrognosePost } from "./okonomi";
import { hentKalkyleStandard } from "./innstilling";
import { MAKS_BELOP, rundTilOre } from "./penger";

// Langtidsprognose: kontantstrøm, boligverdi og gjeld flere år frem for boligene
// selskapet har, og for kjøp som vurderes. Regnes måned for måned og summeres per
// år. Tallene er nominelle kroner før skatt.

// ---------- Forutsetninger ----------

export type Forutsetninger = {
  // Prosent per år.
  prisvekst: number;
  leievekst: number;
  kostnadsvekst: number;
  // Endring i lånerenten fra i dag, prosentpoeng.
  renteendring: number;
};

export const STANDARD_FORUTSETNINGER: Forutsetninger = { prisvekst: 3, leievekst: 3, kostnadsvekst: 3, renteendring: 0 };

export const SCENARIER = ["forsiktig", "forventet", "optimistisk"] as const;
export type Scenario = (typeof SCENARIER)[number];
export const SCENARIO_LABELS: Record<Scenario, string> = { forsiktig: "Forsiktig", forventet: "Forventet", optimistisk: "Optimistisk" };

// Hva hvert scenario legger til forutsetningene (prosentpoeng). Justeringen
// gjelder også boliger som har egne forutsetninger.
export const SCENARIO_JUSTERING: Record<Scenario, Forutsetninger> = {
  forsiktig: { prisvekst: -2, leievekst: -1, kostnadsvekst: 1, renteendring: 2 },
  forventet: { prisvekst: 0, leievekst: 0, kostnadsvekst: 0, renteendring: 0 },
  optimistisk: { prisvekst: 1, leievekst: 1, kostnadsvekst: -0.5, renteendring: -1 },
};

export const HORISONTER = [5, 10, 20, 30] as const;

export const FORUTSETNING_FEIL = "Ugyldige forutsetninger.";

const erProsent = (verdi: unknown, min: number, maks: number): verdi is number =>
  typeof verdi === "number" && Number.isFinite(verdi) && verdi >= min && verdi <= maks;

// Norsk feilmelding, eller null når forutsetningene er gyldige.
export function validerForutsetninger(input: Forutsetninger): string | null {
  if (!erProsent(input.prisvekst, -20, 30)) return "Prisveksten må være mellom −20 og 30 prosent.";
  if (!erProsent(input.leievekst, -20, 30)) return "Leieveksten må være mellom −20 og 30 prosent.";
  if (!erProsent(input.kostnadsvekst, -20, 30)) return "Kostnadsveksten må være mellom −20 og 30 prosent.";
  if (!erProsent(input.renteendring, -10, 20)) return "Renteendringen må være mellom −10 og 20 prosentpoeng.";
  return null;
}

// ---------- Beregning ----------

export type PrognoseEiendom = {
  id: string;
  tittel: string;
  // Et kjøp som vurderes, ikke en bolig selskapet eier.
  planlagt: boolean;
  // Verdien i dag, eller ved kjøpet for et planlagt kjøp.
  verdiNa: number;
  // Verdien løftes til dette beløpet (i dagens kroner) fra og med datoen, f.eks. når oppussingen er ferdig.
  verdiloft?: { dato: string; verdi: number } | null;
  laan: LaanVilkaar[];
  poster: PrognosePost[];
  // Egne forutsetninger i prosent per år (null = standard).
  prisvekst?: number | null;
  leievekst?: number | null;
  kostnadsvekst?: number | null;
  // Planlagt salg. Uten sum selges boligen for beregnet verdi i salgsmåneden.
  // `kostnadProsent` er megler og andre salgskostnader i prosent av salgssummen.
  salg?: { dato: string; sum: number | null; kostnadProsent?: number } | null;
  // Kjøp frem i tid: egenkapitalen (kjøpesum + omkostninger − lån) går ut i kjøpsmåneden,
  // og ingenting teller før den. Et kjøp tilbake i tid regnes som en bolig selskapet eier.
  kjop?: { dato: string; kjopesum: number; omkostninger: number } | null;
};

export type PrognoseAar = {
  // 1 = de første tolv månedene fra og med måneden `iDag` ligger i.
  aar: number;
  // åååå-mm
  fra: string;
  til: string;
  inntekt: number;
  drift: number;
  renter: number;
  avdrag: number;
  gebyr: number;
  // Inntekt − drift − renter − gebyr − avdrag.
  driftskontantstrom: number;
  // Netto fra salg: salgssum − salgskostnader − innfridd lån.
  salg: number;
  // Egenkapital brukt på kjøp (negativt tall).
  kjop: number;
  // Driftskontantstrøm + salg + kjøp.
  kontantstrom: number;
  // Summen av kontantstrømmen fra og med år 1.
  akkumulert: number;
  // Ved utgangen av året.
  verdi: number;
  restgjeld: number;
  // Verdi − restgjeld.
  egenkapital: number;
  // Prosent, eller null uten verdi.
  belaaningsgrad: number | null;
};

export type Langtidsprognose = {
  samlet: PrognoseAar[];
  perEiendom: Array<{ id: string; tittel: string; planlagt: boolean; aar: PrognoseAar[] }>;
};

type Maned = { inntekt: number; drift: number; renter: number; avdrag: number; gebyr: number; salg: number; kjop: number; verdi: number; restgjeld: number };

const to = (tall: number) => String(tall).padStart(2, "0");
const sisteDagI = (aar: number, maned: number) => new Date(Date.UTC(aar, maned, 0)).getUTCDate();

function manedNr(start: string, i: number) {
  const [startAar, startManed] = start.split("-").map(Number);
  const aar = startAar + Math.floor((startManed - 1 + i) / 12);
  const maned = ((startManed - 1 + i) % 12) + 1;
  const nokkel = `${aar}-${to(maned)}`;
  return {
    nokkel,
    forste: `${nokkel}-01`,
    siste: `${nokkel}-${to(sisteDagI(aar, maned))}`,
    forrigeSiste: new Date(Date.UTC(aar, maned - 1, 0)).toISOString().slice(0, 10),
  };
}

// Én eiendom måned for måned. Lånene nedbetales termin for termin med renten som
// gjelder (avtalt rente + renteendring), så en renteendring flytter også avdragene.
function simulerEiendom(e: PrognoseEiendom, f: Forutsetninger, iDag: string, antall: number): Maned[] {
  const start = manedNr(iDag, 0);
  const pris = (e.prisvekst ?? STANDARD_FORUTSETNINGER.prisvekst) / 100;
  const leie = (e.leievekst ?? STANDARD_FORUTSETNINGER.leievekst) / 100;
  const kost = (e.kostnadsvekst ?? STANDARD_FORUTSETNINGER.kostnadsvekst) / 100;

  const kjopFrem = e.kjop != null && e.kjop.dato >= start.forste ? e.kjop : null;
  const alleredeSolgt = e.salg != null && e.salg.dato < start.forste;
  // Restgjeld og betalte terminer ved inngangen til prognosen, etter avtalte vilkår.
  const laan = e.laan.map((l) => {
    const betalt = Math.min(l.lopetidAar * 12, Math.max(0, helemaneder(l.startDato, start.forrigeSiste)));
    return { vilkaar: l, betalt, rest: restgjeldEtter(l, betalt) };
  });

  const maneder: Maned[] = [];
  let eid = kjopFrem == null;
  let solgt = alleredeSolgt;
  let kjopIndeks = 0;

  for (let i = 0; i < antall; i++) {
    const m = manedNr(iDag, i);
    const rad: Maned = { inntekt: 0, drift: 0, renter: 0, avdrag: 0, gebyr: 0, salg: 0, kjop: 0, verdi: 0, restgjeld: 0 };
    maneder.push(rad);
    if (solgt) continue;

    if (!eid) {
      if (kjopFrem!.dato > m.siste) continue;
      eid = true;
      kjopIndeks = i;
      const laant = e.laan.reduce((sum, l) => sum + l.belop, 0);
      rad.kjop = -(kjopFrem!.kjopesum + kjopFrem!.omkostninger - laant);
    }

    // Leie og kostnader justeres én gang i året, tolv måneder etter prognosestart.
    const aarGaatt = Math.floor(i / 12);
    for (const post of e.poster) {
      let belop: number;
      if (post.per === "engang") {
        if (post.fraDato?.slice(0, 7) !== m.nokkel) continue;
        belop = post.belop;
      } else {
        if ((post.fraDato != null && post.fraDato > m.siste) || (post.tilDato != null && post.tilDato < m.forste)) continue;
        belop = perManed(post) * Math.pow(1 + (post.type === "inntekt" ? leie : kost), aarGaatt);
      }
      if (post.type === "inntekt") rad.inntekt += belop;
      else rad.drift += belop;
    }

    for (const l of laan) {
      const v = l.vilkaar;
      const n = v.lopetidAar * 12;
      const forfalt = Math.max(0, helemaneder(v.startDato, m.siste));
      // Avdragsfrie lån betaler renter også etter løpetiden; andre lån er ferdige etter n terminer.
      const tak = v.type === "avdragsfri" ? Infinity : n;
      while (l.betalt < Math.min(forfalt, tak) && l.rest > 0.005) {
        const r = Math.max(0, v.rente + f.renteendring) / 100 / 12;
        const renter = l.rest * r;
        let avdrag = 0;
        if (v.type === "serie") avdrag = Math.min(l.rest, v.belop / n);
        else if (v.type === "annuitet") {
          const igjen = n - l.betalt;
          avdrag = Math.min(l.rest, r === 0 ? l.rest / igjen : (l.rest * r) / (1 - Math.pow(1 + r, -igjen)) - renter);
        }
        rad.renter += renter;
        rad.avdrag += avdrag;
        rad.gebyr += v.termingebyr;
        l.rest -= avdrag;
        l.betalt++;
      }
      if (v.type !== "avdragsfri" && l.betalt >= n) l.rest = 0;
    }

    const grunnverdi = e.verdiloft != null && e.verdiloft.dato <= m.siste ? e.verdiloft.verdi : e.verdiNa;
    rad.verdi = grunnverdi * Math.pow(1 + pris, (i - kjopIndeks + 1) / 12);
    // Et lån teller som gjeld fra det er utbetalt.
    rad.restgjeld = laan.reduce((sum, l) => sum + (l.vilkaar.startDato <= m.siste ? l.rest : 0), 0);

    if (e.salg != null && e.salg.dato <= m.siste) {
      rad.salg = (e.salg.sum ?? rad.verdi) * (1 - (e.salg.kostnadProsent ?? 0) / 100) - rad.restgjeld;
      rad.verdi = 0;
      rad.restgjeld = 0;
      solgt = true;
    }
  }
  return maneder;
}

const FLYT = ["inntekt", "drift", "renter", "avdrag", "gebyr", "salg", "kjop"] as const;

function tilAar(maneder: Maned[], iDag: string): PrognoseAar[] {
  const aar: PrognoseAar[] = [];
  let akkumulert = 0;
  for (let a = 0; a * 12 < maneder.length; a++) {
    const del = maneder.slice(a * 12, a * 12 + 12);
    const sum = (felt: (typeof FLYT)[number]) => del.reduce((s, m) => s + m[felt], 0);
    const siste = del[del.length - 1];
    const driftskontantstrom = sum("inntekt") - sum("drift") - sum("renter") - sum("gebyr") - sum("avdrag");
    const kontantstrom = driftskontantstrom + sum("salg") + sum("kjop");
    akkumulert += kontantstrom;
    aar.push({
      aar: a + 1,
      fra: manedNr(iDag, a * 12).nokkel,
      til: manedNr(iDag, a * 12 + del.length - 1).nokkel,
      inntekt: rundTilOre(sum("inntekt")),
      drift: rundTilOre(sum("drift")),
      renter: rundTilOre(sum("renter")),
      avdrag: rundTilOre(sum("avdrag")),
      gebyr: rundTilOre(sum("gebyr")),
      driftskontantstrom: rundTilOre(driftskontantstrom),
      salg: rundTilOre(sum("salg")),
      kjop: rundTilOre(sum("kjop")),
      kontantstrom: rundTilOre(kontantstrom),
      akkumulert: rundTilOre(akkumulert),
      verdi: rundTilOre(siste.verdi),
      restgjeld: rundTilOre(siste.restgjeld),
      egenkapital: rundTilOre(siste.verdi - siste.restgjeld),
      belaaningsgrad: siste.verdi > 0 ? Math.round((siste.restgjeld / siste.verdi) * 1000) / 10 : null,
    });
  }
  return aar;
}

// Eiendommen med vekstsatsene som faktisk gjelder: egne tall eller standard, pluss justeringen.
function medVekst(e: PrognoseEiendom, f: Forutsetninger, j: Forutsetninger): PrognoseEiendom {
  return {
    ...e,
    prisvekst: (e.prisvekst ?? f.prisvekst) + j.prisvekst,
    leievekst: (e.leievekst ?? f.leievekst) + j.leievekst,
    kostnadsvekst: (e.kostnadsvekst ?? f.kostnadsvekst) + j.kostnadsvekst,
  };
}

// Det planlagte salget slik prognosen regner det: måneden det skjer, salgskostnadene, lånene
// som innfris og det som blir igjen. Null uten planlagt salg, når salget ligger bak oss, eller mer enn 30 år frem.
export function beregnSalg(
  e: PrognoseEiendom,
  forutsetninger: Forutsetninger,
  iDag: string,
): { dato: string; maned: string; salgssum: number; kostnad: number; innfridd: number; netto: number } | null {
  if (e.salg == null) return null;
  const maneder = helemaneder(`${iDag.slice(0, 7)}-01`, `${e.salg.dato.slice(0, 7)}-01`);
  if (maneder < 0 || maneder >= 360) return null;
  // Simuler til og med måneden før salget for å finne gjelden som innfris, og så salgsmåneden.
  const utenSalg = simulerEiendom(medVekst({ ...e, salg: null }, forutsetninger, SCENARIO_JUSTERING.forventet), forutsetninger, iDag, maneder + 1)[maneder];
  const medSalg = simulerEiendom(medVekst(e, forutsetninger, SCENARIO_JUSTERING.forventet), forutsetninger, iDag, maneder + 1)[maneder];
  // Simuleringen gir nettoen; salgssummen før kostnader regnes tilbake fra den.
  const etterKostnad = medSalg.salg + utenSalg.restgjeld;
  const andel = 1 - (e.salg.kostnadProsent ?? 0) / 100;
  const salgssum = andel > 0 ? etterKostnad / andel : etterKostnad;
  return {
    dato: e.salg.dato,
    maned: e.salg.dato.slice(0, 7),
    salgssum: rundTilOre(salgssum),
    kostnad: rundTilOre(salgssum - etterKostnad),
    innfridd: rundTilOre(utenSalg.restgjeld),
    netto: rundTilOre(medSalg.salg),
  };
}

// Prognose per år for hver eiendom og samlet. `forutsetninger` er selskapets
// standard; `justering` legges på toppen (et scenario) og gjelder også boliger
// med egne forutsetninger.
export function beregnLangtidsprognose(input: {
  eiendommer: PrognoseEiendom[];
  forutsetninger: Forutsetninger;
  justering?: Forutsetninger;
  iDag: string;
  aar: number;
}): Langtidsprognose {
  const j = input.justering ?? SCENARIO_JUSTERING.forventet;
  const antall = Math.max(1, Math.round(input.aar)) * 12;
  const f: Forutsetninger = { ...input.forutsetninger, renteendring: input.forutsetninger.renteendring + j.renteendring };

  const simulert = input.eiendommer.map((e) => ({
    e,
    maneder: simulerEiendom(medVekst(e, f, j), f, input.iDag, antall),
  }));

  const samlet: Maned[] = Array.from({ length: antall }, (_, i) => {
    const rad: Maned = { inntekt: 0, drift: 0, renter: 0, avdrag: 0, gebyr: 0, salg: 0, kjop: 0, verdi: 0, restgjeld: 0 };
    for (const { maneder } of simulert) {
      for (const felt of [...FLYT, "verdi", "restgjeld"] as const) rad[felt] += maneder[i][felt];
    }
    return rad;
  });

  return {
    samlet: tilAar(samlet, input.iDag),
    perEiendom: simulert.map(({ e, maneder }) => ({ id: e.id, tittel: e.tittel, planlagt: e.planlagt, aar: tilAar(maneder, input.iDag) })),
  };
}

// ---------- Grunnlag fra databasen ----------

// En bolig selskapet eier eller vurderer, slik prognosen trenger den. Boliger med
// status «vurderes» er planlagte kjøp: de kjøpes på kjøpsdatoen (i dag hvis den mangler).
// Solgte boliger er ikke med. `salgskostnadProsent` trekkes fra et planlagt salg.
export function tilPrognoseEiendom(e: EiendomOkonomi, iDag: string, salgskostnadProsent = 0): PrognoseEiendom | null {
  if (e.status === "solgt") return null;
  const planlagt = e.status === "vurderes";
  const totalkostnad = (e.kjopesum ?? 0) + e.sumUtgifter;
  const loft = e.estimertVerdiEtterOppussing != null && e.planlagtFerdig != null && e.planlagtFerdig > iDag;
  return {
    id: String(e.eiendomId),
    tittel: e.tittel,
    planlagt,
    verdiNa: e.estimertVerdiNa ?? (totalkostnad > 0 ? totalkostnad : (e.estimertVerdiEtterOppussing ?? 0)),
    verdiloft: loft ? { dato: e.planlagtFerdig!, verdi: e.estimertVerdiEtterOppussing! } : null,
    laan: e.laan,
    poster: e.poster,
    prisvekst: e.prisvekstProsent,
    leievekst: e.leievekstProsent,
    kostnadsvekst: e.kostnadsvekstProsent,
    salg: e.planlagtSalgDato ? { dato: e.planlagtSalgDato, sum: e.planlagtSalgssum, kostnadProsent: salgskostnadProsent } : null,
    kjop: planlagt
      ? { dato: e.kjopsdato != null && e.kjopsdato > iDag ? e.kjopsdato : iDag, kjopesum: e.kjopesum ?? 0, omkostninger: e.kjopsomkostninger ?? 0 }
      : null,
  };
}

// Kobling for kjøpsplanleggingen: kjøp som vurderes, men som ikke ligger som en
// bolig i systemet. Planleggingsmodulen fyller denne med sine egne data; hvert
// kjøp trenger en id som er unik og ikke bare et tall (f.eks. «plan-12»), kjøpsdato,
// kjøpesum, omkostninger, lån og forventede inntekter og kostnader.
export async function hentPlanlagteKjop(prisma: PrismaClient): Promise<PrognoseEiendom[]> {
  void prisma;
  return [];
}

export async function hentPrognoseEiendommer(prisma: PrismaClient, iDag: string): Promise<PrognoseEiendom[]> {
  const [eiendommer, planlagte, standard] = await Promise.all([hentOkonomi(prisma), hentPlanlagteKjop(prisma), hentKalkyleStandard(prisma)]);
  return [...eiendommer.map((e) => tilPrognoseEiendom(e, iDag, standard.salgskostnadProsent)).filter((e) => e != null), ...planlagte.map((p) => ({ ...p, planlagt: true }))];
}

export async function hentForutsetninger(prisma: PrismaClient): Promise<Forutsetninger> {
  const rad = await prisma.innstilling.findUnique({
    where: { id: 1 },
    select: { prisvekstProsent: true, leievekstProsent: true, kostnadsvekstProsent: true, renteendringProsentpoeng: true },
  });
  if (!rad) return STANDARD_FORUTSETNINGER;
  return { prisvekst: rad.prisvekstProsent, leievekst: rad.leievekstProsent, kostnadsvekst: rad.kostnadsvekstProsent, renteendring: rad.renteendringProsentpoeng };
}

export async function oppdaterForutsetninger(prisma: PrismaClient, input: Forutsetninger): Promise<void> {
  if (validerForutsetninger(input) != null) throw new Error(FORUTSETNING_FEIL);
  const felter = {
    prisvekstProsent: input.prisvekst, leievekstProsent: input.leievekst,
    kostnadsvekstProsent: input.kostnadsvekst, renteendringProsentpoeng: input.renteendring,
  };
  await prisma.innstilling.upsert({ where: { id: 1 }, update: felter, create: { id: 1, ...felter } });
}

// Egne forutsetninger og planlagt salg for én bolig. Tomme felt betyr selskapets standard og ikke noe salg.
export type EiendomPrognoseInput = {
  prisvekst: number | null;
  leievekst: number | null;
  kostnadsvekst: number | null;
  // åååå-mm-dd
  planlagtSalgDato: string | null;
  planlagtSalgssum: number | null;
};

function tilDato(tekst: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(tekst)) return null;
  const dato = new Date(`${tekst}T00:00:00.000Z`);
  return !Number.isNaN(dato.getTime()) && dato.toISOString().slice(0, 10) === tekst ? dato : null;
}

export function validerEiendomPrognose(input: EiendomPrognoseInput): string | null {
  for (const verdi of [input.prisvekst, input.leievekst, input.kostnadsvekst]) {
    if (verdi != null && !erProsent(verdi, -20, 30)) return "Veksten må være mellom −20 og 30 prosent.";
  }
  if (input.planlagtSalgDato != null && tilDato(input.planlagtSalgDato) == null) return "Ugyldig salgsdato.";
  if (input.planlagtSalgssum != null) {
    if (!Number.isInteger(input.planlagtSalgssum) || input.planlagtSalgssum < 1 || input.planlagtSalgssum > MAKS_BELOP) return "Salgssummen må være et helt kronebeløp over 0.";
    if (input.planlagtSalgDato == null) return "Sett en salgsdato når salgssummen er fylt ut.";
  }
  return null;
}

export async function oppdaterEiendomPrognose(prisma: PrismaClient, eiendomId: number, input: EiendomPrognoseInput): Promise<void> {
  if (validerEiendomPrognose(input) != null) throw new Error(FORUTSETNING_FEIL);
  await prisma.bolig.update({
    where: { id: eiendomId },
    data: {
      prisvekstProsent: input.prisvekst, leievekstProsent: input.leievekst, kostnadsvekstProsent: input.kostnadsvekst,
      planlagtSalgDato: input.planlagtSalgDato ? tilDato(input.planlagtSalgDato) : null,
      planlagtSalgssum: input.planlagtSalgDato ? input.planlagtSalgssum : null,
    },
  });
}
