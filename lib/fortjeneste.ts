import type { PrismaClient } from "@/app/generated/prisma/client";
import { beregnEierandeler } from "./kapitalinnskudd";
import { beregnTotalUtgifter } from "./utgift";
import { hentInnstilling, hentKalkyleStandard } from "./innstilling";
import { LAAN_TYPER, laanekostnadTil, type LaanType, type LaanVilkaar } from "./okonomi";
import { rundTilOre } from "./penger";
import { planlagtKostnad } from "./budsjett";

// ---------- Prosjektresultat ----------

// Resultatet av å kjøpe, pusse opp og selge en bolig, slik en prosjektkalkyle
// vanligvis settes opp: salgssum minus salgskostnader, kjøpesum, kjøpsomkostninger,
// oppussing og finanskostnader i eiertiden. Selskapsskatten regnes av overskuddet.
export type ProsjektresultatInput = {
  kjopesum: number;
  kjopsomkostninger: number | null;
  // Faktisk salgssum, eller null når boligen ikke er solgt.
  salgssum: number | null;
  forventetSalgspris: number | null;
  // Faktiske salgskostnader, eller null når de skal regnes fra standardprosenten.
  salgskostnad: number | null;
  salgskostnadProsent: number;
  skattProsent: number;
  totalUtgifter: number;
  budsjettert: number;
  laan: LaanVilkaar[];
  // Renter og gebyrer regnes til og med denne datoen (åååå-mm-dd).
  renterTil: string;
};

export type Prosjektresultat = {
  // true når boligen ikke er solgt og tallene bygger på forventet salgspris.
  estimert: boolean;
  kjopesum: number;
  kjopsomkostninger: number;
  // false når feltet står tomt på eiendommen; da teller det som 0.
  kjopsomkostningerSatt: boolean;
  // Faktisk salgssum, eller forventet salgspris når `estimert` er true.
  salgssum: number;
  salgskostnad: number;
  // true når salgskostnaden er regnet fra standardprosenten.
  salgskostnadEstimert: boolean;
  // Faktisk påløpte utgifter.
  totalUtgifter: number;
  // Sum av delprosjektenes budsjett, eller eiendommens kostnadsramme når
  // ingen delprosjekter er budsjettert.
  budsjettert: number;
  // Kostnaden som trekkes fra: faktiske utgifter ved salg; ved estimat det
  // høyeste av budsjett og faktiske utgifter (resten av budsjettet antas brukt).
  kostnadsgrunnlag: number;
  // Renter og termingebyr på lånene frem til `renterTil`.
  finanskostnad: number;
  renterTil: string;
  // Før skatt.
  fortjeneste: number;
  skattProsent: number;
  skatt: number;
  fortjenesteEtterSkatt: number;
};

// Null når salgssum og forventet salgspris begge mangler.
export function beregnProsjektresultat(input: ProsjektresultatInput): Prosjektresultat | null {
  const estimert = input.salgssum == null;
  const salgssum = input.salgssum ?? input.forventetSalgspris;
  if (salgssum == null) return null;

  const salgskostnadEstimert = input.salgskostnad == null;
  const salgskostnad = input.salgskostnad ?? (salgssum * input.salgskostnadProsent) / 100;
  const kjopsomkostninger = input.kjopsomkostninger ?? 0;
  const kostnadsgrunnlag = estimert ? Math.max(input.totalUtgifter, input.budsjettert) : input.totalUtgifter;
  const finanskostnad = input.laan.reduce((sum, l) => {
    const kostnad = laanekostnadTil(l, input.renterTil);
    return sum + kostnad.renter + kostnad.gebyr;
  }, 0);

  const fortjeneste = rundTilOre(salgssum - salgskostnad - input.kjopesum - kjopsomkostninger - kostnadsgrunnlag - finanskostnad);
  const skatt = fortjeneste > 0 ? rundTilOre((fortjeneste * input.skattProsent) / 100) : 0;

  return {
    estimert,
    kjopesum: input.kjopesum,
    kjopsomkostninger,
    kjopsomkostningerSatt: input.kjopsomkostninger != null,
    salgssum,
    salgskostnad: rundTilOre(salgskostnad),
    salgskostnadEstimert,
    totalUtgifter: input.totalUtgifter,
    budsjettert: input.budsjettert,
    kostnadsgrunnlag,
    finanskostnad: rundTilOre(finanskostnad),
    renterTil: input.renterTil,
    fortjeneste,
    skattProsent: input.skattProsent,
    skatt,
    fortjenesteEtterSkatt: rundTilOre(fortjeneste - skatt),
  };
}

const iso = (dato: Date) => dato.toISOString().slice(0, 10);
const osloDato = (naa: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Oslo" }).format(naa);

// Datoen rentene regnes til: salgsdatoen for en solgt bolig, ellers planlagt salg
// eller planlagt ferdig når den ligger frem i tid, og aldri tidligere enn i dag.
export function renterTilDato(
  bolig: { salgssum: number | null; salgsdato: string | null; planlagtSalgDato: string | null; planlagtFerdig: string | null },
  iDag: string
): string {
  if (bolig.salgsdato != null) return bolig.salgsdato;
  if (bolig.salgssum != null) return iDag;
  const planlagt = bolig.planlagtSalgDato ?? bolig.planlagtFerdig;
  return planlagt != null && planlagt > iDag ? planlagt : iDag;
}

// Det prosjektresultatet trenger fra eiendommen, lånene og innstillingene. Utgifter og
// budsjett legger kalleren til. Null når eiendommen ikke finnes eller mangler kjøpesum.
export async function hentResultatgrunnlag(
  prisma: PrismaClient,
  eiendomId: number,
  naa: Date = new Date()
): Promise<Omit<ProsjektresultatInput, "totalUtgifter" | "budsjettert"> | null> {
  const [bolig, standard] = await Promise.all([
    prisma.bolig.findUnique({
      where: { id: eiendomId },
      select: {
        kjopesum: true, kjopsomkostninger: true, salgssum: true, salgskostnad: true, salgsdato: true,
        estimertVerdiEtterOppussing: true, planlagtSalgDato: true, planlagtFerdig: true,
        laan: { orderBy: { id: "asc" } },
      },
    }),
    hentKalkyleStandard(prisma),
  ]);
  if (!bolig || bolig.kjopesum == null) return null;

  return {
    kjopesum: bolig.kjopesum,
    kjopsomkostninger: bolig.kjopsomkostninger,
    salgssum: bolig.salgssum,
    forventetSalgspris: bolig.estimertVerdiEtterOppussing,
    salgskostnad: bolig.salgskostnad,
    salgskostnadProsent: standard.salgskostnadProsent,
    skattProsent: standard.skattProsent,
    laan: bolig.laan.map((l) => ({
      belop: l.belop, rente: l.rente,
      type: ((LAAN_TYPER as readonly string[]).includes(l.type) ? l.type : "annuitet") as LaanType,
      lopetidAar: l.lopetidAar, startDato: iso(l.startDato), termingebyr: l.termingebyr,
    })),
    renterTil: renterTilDato(
      {
        salgssum: bolig.salgssum,
        salgsdato: bolig.salgsdato ? iso(bolig.salgsdato) : null,
        planlagtSalgDato: bolig.planlagtSalgDato ? iso(bolig.planlagtSalgDato) : null,
        planlagtFerdig: bolig.planlagtFerdig ? iso(bolig.planlagtFerdig) : null,
      },
      osloDato(naa)
    ),
  };
}

export type FortjenesteResultat =
  | { beregnet: false; grunn: string }
  | (Prosjektresultat & {
      beregnet: true;
      // Fordelingen under gjelder fortjenesten før skatt.
      likedelProsent: number;
      arbeidstimerAndelProsent: number;
      kapitalAndelProsent: number;
      arbeidstimerFallbackBrukt: boolean;
      kapitalFallbackBrukt: boolean;
      perEier: Array<{
        brukerId: number;
        brukerNavn: string;
        arbeidsandelProsent: number;
        kapitalandelProsent: number;
        likedel: number;
        arbeidsdel: number;
        kapitaldel: number;
        totalt: number;
      }>;
    });

export async function beregnArbeidstimerAndeler(
  prisma: PrismaClient,
  eiendomId: number
): Promise<Array<{ brukerId: number; brukerNavn: string; timer: number; andelProsent: number }>> {
  const eiere = await prisma.adminUser.findMany({ where: { rolle: "eier" } });
  const eierIder = new Set(eiere.map((e) => e.id));

  const registreringer = await prisma.timeregistrering.findMany({
    where: { brukerId: { in: [...eierIder] }, delprosjekt: { eiendomId } },
  });

  const timerPerBruker = new Map<number, number>();
  for (const rad of registreringer) {
    timerPerBruker.set(rad.brukerId, (timerPerBruker.get(rad.brukerId) ?? 0) + rad.antallTimer);
  }

  const totalTimer = registreringer.reduce((sum, rad) => sum + rad.antallTimer, 0);

  const resultat = eiere.map((eier) => {
    const timer = timerPerBruker.get(eier.id) ?? 0;
    return {
      brukerId: eier.id,
      brukerNavn: eier.navn,
      timer,
      andelProsent: totalTimer > 0 ? (timer / totalTimer) * 100 : 0,
    };
  });

  return resultat.sort((a, b) => b.timer - a.timer || a.brukerNavn.localeCompare(b.brukerNavn));
}

const MANGLER_GRUNNLAG =
  "Kjøpesum og salgssum må være satt for å beregne fortjenestefordeling. Før salget kan du sette forventet salgspris for å få et estimat.";

export async function beregnFortjenestefordeling(
  prisma: PrismaClient,
  eiendomId: number,
  naa: Date = new Date()
): Promise<FortjenesteResultat> {
  const bolig = await prisma.bolig.findUnique({ where: { id: eiendomId }, select: { budsjettRamme: true } });
  if (!bolig) {
    return { beregnet: false, grunn: "Fant ikke eiendommen." };
  }

  const grunnlag = await hentResultatgrunnlag(prisma, eiendomId, naa);
  if (!grunnlag) return { beregnet: false, grunn: MANGLER_GRUNNLAG };

  const [totalUtgifter, budsjettAggregat, kapitalandeler, arbeidstimerAndeler, innstilling] = await Promise.all([
    beregnTotalUtgifter(prisma, eiendomId),
    prisma.delprosjekt.aggregate({ where: { eiendomId }, _sum: { budsjett: true } }),
    beregnEierandeler(prisma, eiendomId),
    beregnArbeidstimerAndeler(prisma, eiendomId),
    hentInnstilling(prisma),
  ]);

  // Det detaljerte budsjettet, eller kostnadsrammen når ingen delprosjekter er budsjettert.
  const budsjettert = planlagtKostnad(budsjettAggregat._sum.budsjett ?? 0, bolig.budsjettRamme);
  const resultat = beregnProsjektresultat({ ...grunnlag, totalUtgifter, budsjettert });
  if (!resultat) return { beregnet: false, grunn: MANGLER_GRUNNLAG };

  const { arbeidstimerAndelProsent, kapitalAndelProsent } = innstilling;
  const likedelProsent = 100 - arbeidstimerAndelProsent - kapitalAndelProsent;
  const { fortjeneste } = resultat;

  const totalKapital = kapitalandeler.reduce((sum, e) => sum + e.belop, 0);
  const totalTimer = arbeidstimerAndeler.reduce((sum, e) => sum + e.timer, 0);
  const kapitalFallbackBrukt = totalKapital === 0;
  const arbeidstimerFallbackBrukt = totalTimer === 0;

  const antallEiere = kapitalandeler.length;
  const arbeidsandelPerBruker = new Map(arbeidstimerAndeler.map((e) => [e.brukerId, e.andelProsent]));

  const perEier = kapitalandeler.map((eier) => {
    const kapitalandelProsent = kapitalFallbackBrukt ? 100 / antallEiere : eier.andelProsent;
    const arbeidsandelProsent = arbeidstimerFallbackBrukt
      ? 100 / antallEiere
      : arbeidsandelPerBruker.get(eier.brukerId) ?? 0;

    const likedel = (fortjeneste * (likedelProsent / 100)) / antallEiere;
    const arbeidsdel = fortjeneste * (arbeidstimerAndelProsent / 100) * (arbeidsandelProsent / 100);
    const kapitaldel = fortjeneste * (kapitalAndelProsent / 100) * (kapitalandelProsent / 100);
    const totalt = likedel + arbeidsdel + kapitaldel;

    return {
      brukerId: eier.brukerId,
      brukerNavn: eier.brukerNavn,
      arbeidsandelProsent,
      kapitalandelProsent,
      likedel,
      arbeidsdel,
      kapitaldel,
      totalt,
    };
  });

  return {
    ...resultat,
    beregnet: true,
    likedelProsent,
    arbeidstimerAndelProsent,
    kapitalAndelProsent,
    arbeidstimerFallbackBrukt,
    kapitalFallbackBrukt,
    perEier,
  };
}
