import type { PrismaClient } from "@/app/generated/prisma/client";
import { erGyldigBelop, rundTilOre, MAKS_BELOP } from "@/lib/penger";
import { validerBudsjettpost, synkroniserDelprosjektBudsjett, UKATEGORISERT } from "@/lib/budsjett";
import { normaliserTabell, type TabellInnhold } from "@/lib/tabell";
import { erStatusGyldigForType } from "@/lib/eiendom-status";

// Import av historikk fra et regneark (spec §9b). Regnearket er uformelt, så
// importen skjer i to steg: `validerRegnearkImport` sjekker hver rad og bygger en
// plan med avstemmingssummer uten å røre databasen, og `kjorRegnearkImport` skriver
// planen i én transaksjon. Formatet er et nøytralt JSON-uttrekk av arket, se
// scripts/regneark-til-json.py.

export const DRIFTSKONTO = "Driftskonto";

export type RegnearkImport = {
  eiendom: {
    tittel: string;
    adresse: string;
    by: string;
    type: string;
    status: string;
    beskrivelse: string;
    kjopesum: number | null;
    forventetSalgspris: number | null;
    budsjettRamme: number | null;
    estimerteTimer: number | null;
    prosjektStart: string | null;
    planlagtFerdig: string | null;
  };
  budsjett: Array<{ delprosjekt: string; kategori: string; beskrivelse: string; pris: number; antall: number; kilde?: string }>;
  utgifter: Array<{
    dato: string;
    delprosjekt: string | null;
    kategori: string | null;
    beskrivelse: string | null;
    leverandor: string | null;
    belop: number;
    // Navn på eieren som la ut, eller "Driftskonto"/null.
    betaltAv: string | null;
    kilde?: string;
  }>;
  timer: Array<{ dato: string; navn: string; delprosjekt: string; timer: number; beskrivelse: string | null; kilde?: string }>;
  innskudd: Array<{ dato: string; belop: number; betaltAv: string | null; beskrivelse: string | null; kilde?: string }>;
  tabeller: TabellInnhold[];
};

export type ImportPlan = {
  data: RegnearkImport;
  delprosjekter: string[];
  avstemming: {
    antallBudsjettposter: number;
    sumBudsjett: number;
    antallUtgifter: number;
    sumUtgifter: number;
    sumUtgifterFraDriftskonto: number;
    antallTimer: number;
    sumTimer: number;
    antallInnskudd: number;
    sumInnskudd: number;
    saldoDriftskonto: number;
    perPerson: Array<{ navn: string; innskudd: number; utlegg: number; investert: number; timer: number }>;
    antallTabeller: number;
  };
};

function erIsoDato(verdi: unknown): verdi is string {
  if (typeof verdi !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(verdi)) return false;
  const dato = new Date(`${verdi}T00:00:00.000Z`);
  return !Number.isNaN(dato.getTime()) && dato.toISOString().slice(0, 10) === verdi;
}

function tilDato(iso: string): Date {
  return new Date(`${iso}T00:00:00.000Z`);
}

function navnNokkel(navn: string): string {
  return navn.trim().toLocaleLowerCase("nb-NO");
}

function erDriftskonto(betaltAv: string | null | undefined): boolean {
  return betaltAv == null || navnNokkel(betaltAv) === "" || navnNokkel(betaltAv) === navnNokkel(DRIFTSKONTO);
}

function erValgfriTekst(verdi: unknown): verdi is string | null | undefined {
  return verdi == null || typeof verdi === "string";
}

function erValgfrittHeltall(verdi: unknown): boolean {
  return verdi == null || (typeof verdi === "number" && Number.isInteger(verdi) && verdi >= 0 && verdi <= MAKS_BELOP);
}

// Validerer hele uttrekket mot de kjente eiernavnene. Alle feil samles, slik at
// arket kan rettes i én omgang i stedet for én feil per kjøring.
export function validerRegnearkImport(
  input: unknown,
  eiernavn: string[]
): { ok: true; plan: ImportPlan } | { ok: false; feil: string[] } {
  const feil: string[] = [];
  if (typeof input !== "object" || input === null) return { ok: false, feil: ["Uttrekket er ikke et objekt."] };
  const data = input as RegnearkImport;

  const kjenteNavn = new Map(eiernavn.map((navn) => [navnNokkel(navn), navn]));
  const sted = (rad: { kilde?: string }, fallback: string) => rad.kilde ?? fallback;

  const e = data.eiendom;
  if (typeof e !== "object" || e === null) {
    feil.push("eiendom mangler.");
  } else {
    for (const felt of ["tittel", "adresse", "by"] as const) {
      if (typeof e[felt] !== "string" || !e[felt].trim()) feil.push(`eiendom.${felt} er påkrevd.`);
    }
    if (typeof e.beskrivelse !== "string") feil.push("eiendom.beskrivelse må være tekst.");
    if (e.type !== "salg" && e.type !== "leie") feil.push("eiendom.type må være «salg» eller «leie».");
    else if (!erStatusGyldigForType(e.status, e.type)) feil.push(`eiendom.status «${e.status}» er ikke gyldig for type «${e.type}».`);
    for (const felt of ["kjopesum", "forventetSalgspris", "budsjettRamme", "estimerteTimer"] as const) {
      if (!erValgfrittHeltall(e[felt])) feil.push(`eiendom.${felt} må være et heltall på 0 eller mer.`);
    }
    for (const felt of ["prosjektStart", "planlagtFerdig"] as const) {
      if (e[felt] != null && !erIsoDato(e[felt])) feil.push(`eiendom.${felt} må være en dato (åååå-mm-dd).`);
    }
  }

  let manglerLister = false;
  for (const [liste, navn] of [
    [data.budsjett, "budsjett"],
    [data.utgifter, "utgifter"],
    [data.timer, "timer"],
    [data.innskudd, "innskudd"],
    [data.tabeller, "tabeller"],
  ] as const) {
    if (!Array.isArray(liste)) {
      feil.push(`${navn} må være en liste.`);
      manglerLister = true;
    }
  }
  // Uten listene kan ikke radene sjekkes; feil i eiendomsfeltene alene stopper
  // derimot ikke gjennomgangen av radene.
  if (manglerLister) return { ok: false, feil };

  const delprosjekter = new Map<string, string>();
  const registrerDelprosjekt = (navn: string) => {
    const nokkel = navnNokkel(navn);
    if (!delprosjekter.has(nokkel)) delprosjekter.set(nokkel, navn.trim());
  };

  data.budsjett.forEach((rad, i) => {
    const hvor = sted(rad, `budsjett[${i}]`);
    if (typeof rad.delprosjekt !== "string" || !rad.delprosjekt.trim()) {
      feil.push(`${hvor}: delprosjekt mangler.`);
      return;
    }
    const postFeil = validerBudsjettpost(rad);
    if (postFeil) {
      feil.push(`${hvor}: ${postFeil}`);
      return;
    }
    registrerDelprosjekt(rad.delprosjekt);
  });

  data.utgifter.forEach((rad, i) => {
    const hvor = sted(rad, `utgifter[${i}]`);
    if (!erIsoDato(rad.dato)) feil.push(`${hvor}: ugyldig dato «${String(rad.dato)}».`);
    if (!erGyldigBelop(rad.belop)) feil.push(`${hvor}: ugyldig beløp «${String(rad.belop)}».`);
    if (!erValgfriTekst(rad.delprosjekt) || !erValgfriTekst(rad.kategori) || !erValgfriTekst(rad.beskrivelse) || !erValgfriTekst(rad.leverandor)) {
      feil.push(`${hvor}: tekstfelt har feil type.`);
    }
    if (!erValgfriTekst(rad.betaltAv)) feil.push(`${hvor}: «betalt av» har feil type.`);
    else if (!erDriftskonto(rad.betaltAv) && !kjenteNavn.has(navnNokkel(rad.betaltAv as string))) {
      feil.push(`${hvor}: ukjent betaler «${rad.betaltAv}».`);
    }
    if (typeof rad.delprosjekt === "string" && rad.delprosjekt.trim()) registrerDelprosjekt(rad.delprosjekt);
  });

  data.timer.forEach((rad, i) => {
    const hvor = sted(rad, `timer[${i}]`);
    if (!erIsoDato(rad.dato)) feil.push(`${hvor}: ugyldig dato «${String(rad.dato)}».`);
    if (typeof rad.timer !== "number" || !Number.isFinite(rad.timer) || rad.timer <= 0 || rad.timer > 24) {
      feil.push(`${hvor}: antall timer må være mer enn 0 og høyst 24.`);
    }
    if (typeof rad.navn !== "string" || !kjenteNavn.has(navnNokkel(rad.navn))) {
      feil.push(`${hvor}: ukjent person «${String(rad.navn)}».`);
    }
    if (typeof rad.delprosjekt !== "string" || !rad.delprosjekt.trim()) feil.push(`${hvor}: prosjekt mangler.`);
    else registrerDelprosjekt(rad.delprosjekt);
    if (!erValgfriTekst(rad.beskrivelse)) feil.push(`${hvor}: beskrivelse har feil type.`);
  });

  data.innskudd.forEach((rad, i) => {
    const hvor = sted(rad, `innskudd[${i}]`);
    if (!erIsoDato(rad.dato)) feil.push(`${hvor}: ugyldig dato «${String(rad.dato)}».`);
    if (!erGyldigBelop(rad.belop) || !Number.isInteger(rad.belop)) {
      feil.push(`${hvor}: innskudd må være et positivt heltall, fikk «${String(rad.belop)}».`);
    }
    if (!erValgfriTekst(rad.betaltAv)) feil.push(`${hvor}: «betalt av» har feil type.`);
    else if (!erDriftskonto(rad.betaltAv) && !kjenteNavn.has(navnNokkel(rad.betaltAv as string))) {
      feil.push(`${hvor}: ukjent innbetaler «${rad.betaltAv}».`);
    }
    if (!erValgfriTekst(rad.beskrivelse)) feil.push(`${hvor}: beskrivelse har feil type.`);
  });

  const tabeller: TabellInnhold[] = [];
  data.tabeller.forEach((tabell, i) => {
    const normalisert = normaliserTabell(tabell);
    if (!normalisert.ok) feil.push(`tabeller[${i}]: ${normalisert.feilmelding}`);
    else tabeller.push(normalisert.data);
  });

  if (feil.length > 0) return { ok: false, feil };

  const perPerson = new Map<string, { navn: string; innskudd: number; utlegg: number; timer: number }>();
  for (const navn of eiernavn) perPerson.set(navnNokkel(navn), { navn, innskudd: 0, utlegg: 0, timer: 0 });

  let sumUtgifter = 0;
  let sumFraDriftskonto = 0;
  for (const rad of data.utgifter) {
    sumUtgifter += rad.belop;
    if (erDriftskonto(rad.betaltAv)) sumFraDriftskonto += rad.belop;
    else perPerson.get(navnNokkel(rad.betaltAv as string))!.utlegg += rad.belop;
  }

  let sumInnskudd = 0;
  for (const rad of data.innskudd) {
    sumInnskudd += rad.belop;
    if (!erDriftskonto(rad.betaltAv)) perPerson.get(navnNokkel(rad.betaltAv as string))!.innskudd += rad.belop;
  }

  let sumTimer = 0;
  for (const rad of data.timer) {
    sumTimer += rad.timer;
    perPerson.get(navnNokkel(rad.navn))!.timer += rad.timer;
  }

  return {
    ok: true,
    plan: {
      data: { ...data, tabeller },
      delprosjekter: [...delprosjekter.values()],
      avstemming: {
        antallBudsjettposter: data.budsjett.length,
        sumBudsjett: rundTilOre(data.budsjett.reduce((sum, rad) => sum + rad.pris * rad.antall, 0)),
        antallUtgifter: data.utgifter.length,
        sumUtgifter: rundTilOre(sumUtgifter),
        sumUtgifterFraDriftskonto: rundTilOre(sumFraDriftskonto),
        antallTimer: data.timer.length,
        sumTimer,
        antallInnskudd: data.innskudd.length,
        sumInnskudd,
        saldoDriftskonto: rundTilOre(sumInnskudd - sumFraDriftskonto),
        perPerson: [...perPerson.values()].map((p) => ({
          navn: p.navn,
          innskudd: p.innskudd,
          utlegg: rundTilOre(p.utlegg),
          investert: rundTilOre(p.innskudd + p.utlegg),
          timer: p.timer,
        })),
        antallTabeller: tabeller.length,
      },
    },
  };
}

export const IMPORT_EIENDOM_IKKE_TOM =
  "Eiendommen har allerede delprosjekter, utgifter, kapitalinnskudd eller lister. Importen kjøres kun mot en tom eiendom, så ingenting dobbeltføres.";

// Skriver planen i én transaksjon: enten kommer alt inn, eller ingenting.
// Uten `eiendomId` opprettes eiendommen; med `eiendomId` fylles en eksisterende,
// tom eiendom. En eiendom som allerede har data avvises (idempotensvern).
export async function kjorRegnearkImport(
  prisma: PrismaClient,
  plan: ImportPlan,
  opts: { eiendomId?: number } = {}
): Promise<{ eiendomId: number }> {
  const eiere = await prisma.adminUser.findMany({ where: { rolle: "eier" }, select: { id: true, navn: true } });
  const brukerId = new Map(eiere.map((eier) => [navnNokkel(eier.navn), eier.id]));
  const finnBruker = (navn: string): number => {
    const id = brukerId.get(navnNokkel(navn));
    if (id == null) throw new Error(`Fant ingen eier med navn «${navn}».`);
    return id;
  };

  const { data } = plan;
  const eiendomsfelt = {
    kjopesum: data.eiendom.kjopesum,
    estimertVerdiEtterOppussing: data.eiendom.forventetSalgspris,
    budsjettRamme: data.eiendom.budsjettRamme,
    estimerteTimer: data.eiendom.estimerteTimer,
    prosjektStart: data.eiendom.prosjektStart ? tilDato(data.eiendom.prosjektStart) : null,
    planlagtFerdig: data.eiendom.planlagtFerdig ? tilDato(data.eiendom.planlagtFerdig) : null,
  };

  return prisma.$transaction(
    async (tx) => {
      let eiendomId: number;

      if (opts.eiendomId != null) {
        const eksisterende = await tx.bolig.findUnique({
          where: { id: opts.eiendomId },
          select: {
            id: true,
            _count: { select: { delprosjekter: true, utgifter: true, kapitalinnskudd: true, tabeller: true } },
          },
        });
        if (!eksisterende) throw new Error("Fant ikke eiendommen.");
        const antall = eksisterende._count;
        if (antall.delprosjekter + antall.utgifter + antall.kapitalinnskudd + antall.tabeller > 0) {
          throw new Error(IMPORT_EIENDOM_IKKE_TOM);
        }
        await tx.bolig.update({ where: { id: eksisterende.id }, data: eiendomsfelt });
        eiendomId = eksisterende.id;
      } else {
        const opprettet = await tx.bolig.create({
          data: {
            tittel: data.eiendom.tittel.trim(),
            adresse: data.eiendom.adresse.trim(),
            by: data.eiendom.by.trim(),
            type: data.eiendom.type,
            status: data.eiendom.status,
            beskrivelse: data.eiendom.beskrivelse,
            // `aktiv` er det gamle synlighetsflagget; status styrer nå synligheten.
            aktiv: false,
            ...eiendomsfelt,
          },
        });
        eiendomId = opprettet.id;
      }

      const delprosjektId = new Map<string, number>();
      for (const navn of plan.delprosjekter) {
        const delprosjekt = await tx.delprosjekt.create({ data: { eiendomId, navn, status: "pagar" } });
        delprosjektId.set(navnNokkel(navn), delprosjekt.id);
      }
      const finnDelprosjekt = (navn: string | null): number | null =>
        navn && navn.trim() ? delprosjektId.get(navnNokkel(navn)) ?? null : null;

      if (data.budsjett.length > 0) {
        await tx.budsjettpost.createMany({
          data: data.budsjett.map((rad) => ({
            delprosjektId: finnDelprosjekt(rad.delprosjekt)!,
            kategori: rad.kategori.trim(),
            beskrivelse: rad.beskrivelse.trim(),
            pris: rad.pris,
            antall: rad.antall,
          })),
        });
        for (const id of delprosjektId.values()) await synkroniserDelprosjektBudsjett(tx, id);
      }

      if (data.utgifter.length > 0) {
        await tx.utgift.createMany({
          data: data.utgifter.map((rad) => ({
            eiendomId,
            delprosjektId: finnDelprosjekt(rad.delprosjekt),
            dato: tilDato(rad.dato),
            kategori: rad.kategori?.trim() || UKATEGORISERT,
            beskrivelse: rad.beskrivelse?.trim() || null,
            leverandor: rad.leverandor?.trim() || null,
            belop: rad.belop,
            betaltAvBrukerId: erDriftskonto(rad.betaltAv) ? null : finnBruker(rad.betaltAv as string),
          })),
        });
      }

      if (data.timer.length > 0) {
        await tx.timeregistrering.createMany({
          data: data.timer.map((rad) => ({
            delprosjektId: finnDelprosjekt(rad.delprosjekt)!,
            brukerId: finnBruker(rad.navn),
            dato: tilDato(rad.dato),
            antallTimer: rad.timer,
            beskrivelse: rad.beskrivelse?.trim() || null,
          })),
        });
      }

      if (data.innskudd.length > 0) {
        await tx.kapitalinnskudd.createMany({
          data: data.innskudd.map((rad) => ({
            eiendomId,
            brukerId: erDriftskonto(rad.betaltAv) ? null : finnBruker(rad.betaltAv as string),
            dato: tilDato(rad.dato),
            belop: rad.belop,
            beskrivelse: rad.beskrivelse?.trim() || null,
          })),
        });
      }

      for (const tabell of data.tabeller) {
        await tx.tabell.create({
          data: {
            eiendomId,
            navn: tabell.navn,
            kolonner: JSON.stringify(tabell.kolonner),
            rader: JSON.stringify(tabell.rader),
            avkrysning: tabell.avkrysning,
          },
        });
      }

      return { eiendomId };
    },
    { timeout: 120_000, maxWait: 20_000 }
  );
}
