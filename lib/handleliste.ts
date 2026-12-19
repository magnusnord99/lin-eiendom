import type { PrismaClient } from "@/app/generated/prisma/client";
import {
  delOppVarer,
  erGyldigDato,
  navnNokkel,
  nesteListenavn,
  ryddNavn,
  validerNavn,
  validerVaretekst,
  BUTIKK_FINNES,
  BUTIKK_FINNES_IKKE,
  FOR_MANGE_VARER,
  FORSTE_LISTE,
  LANGT_NAVN,
  LISTE_FINNES_IKKE,
  LISTE_IKKE_TOM,
  MAKS_VARER_PER_GANG,
  TOM_VARE,
  TOMT_NAVN,
  UGYLDIG_DATO,
  VARE_FINNES_IKKE,
  type Handleliste,
  type ListeVisning,
  type VareVisning,
} from "./handlelisteTekst";

export * from "./handlelisteTekst";

// Felles handleliste per dag. Alle innloggede ser og endrer den samme listen.

export const HANDLELISTE_BRUKERFEIL = [
  TOM_VARE,
  UGYLDIG_DATO,
  VARE_FINNES_IKKE,
  FOR_MANGE_VARER,
  "Teksten kan være på høyst",
  TOMT_NAVN,
  LANGT_NAVN,
  LISTE_FINNES_IKKE,
  LISTE_IKKE_TOM,
  BUTIKK_FINNES_IKKE,
  BUTIKK_FINNES,
];

// Hvilken liste og butikk en vare skal i. Utelatt felt betyr «som før» (eller ingen, for nye varer).
export type VareValg = { listeId?: number | null; butikkId?: number | null };

type Db = PrismaClient | Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];

export function erBrukerfeil(melding: string): boolean {
  return HANDLELISTE_BRUKERFEIL.some((f) => melding.startsWith(f));
}

// Slettede varer ryddes bort for godt etter så lang tid.
const SLETTET_BEHOLDES_MS = 30 * 24 * 60 * 60 * 1000;
const MAKS_TIDLIGERE = 100;

type VareRad = {
  id: number;
  dato: string;
  tekst: string;
  rekkefolge: number;
  kjopt: boolean;
  kjoptAvId: number | null;
  lagtTilAvId: number | null;
  listeId: number | null;
  butikkId: number | null;
};

function krevDato(dato: unknown): string {
  if (!erGyldigDato(dato)) throw new Error(UGYLDIG_DATO);
  return dato;
}

function krevTekst(tekst: unknown): string {
  const feil = validerVaretekst(tekst);
  if (feil) throw new Error(feil);
  return (tekst as string).trim();
}

function krevIder(ider: unknown): number[] {
  if (!Array.isArray(ider) || ider.length > 1000 || !ider.every((id) => Number.isInteger(id) && id > 0)) {
    throw new Error(VARE_FINNES_IKKE);
  }
  return [...new Set(ider as number[])];
}

function krevNavn(navn: unknown): string {
  const feil = validerNavn(navn);
  if (feil) throw new Error(feil);
  return ryddNavn(navn as string);
}

async function tilVisning(prisma: PrismaClient, rader: VareRad[], butikkNavn: Map<number, string>): Promise<VareVisning[]> {
  const brukerIder = [...new Set(rader.flatMap((r) => [r.kjoptAvId, r.lagtTilAvId]).filter((id): id is number => id != null))];
  const brukere = brukerIder.length
    ? await prisma.adminUser.findMany({ where: { id: { in: brukerIder } }, select: { id: true, navn: true } })
    : [];
  const navn = new Map(brukere.map((b) => [b.id, b.navn]));
  return rader.map((r) => ({
    id: r.id,
    dato: r.dato,
    tekst: r.tekst,
    rekkefolge: r.rekkefolge,
    kjopt: r.kjopt,
    kjoptAv: r.kjoptAvId != null ? (navn.get(r.kjoptAvId) ?? null) : null,
    lagtTilAv: r.lagtTilAvId != null ? (navn.get(r.lagtTilAvId) ?? null) : null,
    listeId: r.listeId,
    butikkId: r.butikkId != null && butikkNavn.has(r.butikkId) ? r.butikkId : null,
    butikk: r.butikkId != null ? (butikkNavn.get(r.butikkId) ?? null) : null,
  }));
}

const VALG = {
  id: true,
  dato: true,
  tekst: true,
  rekkefolge: true,
  kjopt: true,
  kjoptAvId: true,
  lagtTilAvId: true,
  listeId: true,
  butikkId: true,
} as const;

async function listerPaDag(db: Db, dato: string) {
  return db.handlelisteListe.findMany({ where: { dato }, orderBy: [{ rekkefolge: "asc" }, { id: "asc" }], select: { id: true, navn: true } });
}

// Lista en ny vare skal i. Null betyr dagens første liste, som opprettes hvis dagen ikke har noen.
async function finnEllerLagListe(db: Db, dato: string, listeId: number | null | undefined): Promise<number> {
  if (listeId != null) {
    if (!Number.isInteger(listeId)) throw new Error(LISTE_FINNES_IKKE);
    const liste = await db.handlelisteListe.findUnique({ where: { id: listeId }, select: { dato: true } });
    if (!liste || liste.dato !== dato) throw new Error(LISTE_FINNES_IKKE);
    return listeId;
  }
  const [forste] = await listerPaDag(db, dato);
  if (forste) return forste.id;
  const ny = await db.handlelisteListe.create({ data: { dato, navn: FORSTE_LISTE, rekkefolge: 0 }, select: { id: true } });
  return ny.id;
}

async function krevButikk(db: Db, butikkId: number | null | undefined): Promise<number | null> {
  if (butikkId == null) return null;
  if (!Number.isInteger(butikkId)) throw new Error(BUTIKK_FINNES_IKKE);
  const butikk = await db.handlelisteButikk.findUnique({ where: { id: butikkId }, select: { id: true } });
  if (!butikk) throw new Error(BUTIKK_FINNES_IKKE);
  await db.handlelisteButikk.update({ where: { id: butikkId }, data: { sistBrukt: new Date() } });
  return butikkId;
}

// Listen for én dag. Er det dagens liste, følger også varene som aldri ble kjøpt tidligere dager med.
export async function hentHandleliste(prisma: PrismaClient, dato: string, iDag: string): Promise<Handleliste> {
  krevDato(dato);
  const [lagrede, butikker, rader, tidligereRader] = await Promise.all([
    listerPaDag(prisma, dato),
    prisma.handlelisteButikk.findMany({ orderBy: [{ sistBrukt: "desc" }, { id: "asc" }], select: { id: true, navn: true } }),
    prisma.handlelisteVare.findMany({ where: { dato, slettet: null }, orderBy: [{ rekkefolge: "asc" }, { id: "asc" }], select: VALG }),
    dato === iDag
      ? prisma.handlelisteVare.findMany({
          where: { dato: { lt: dato }, kjopt: false, slettet: null },
          orderBy: [{ dato: "asc" }, { rekkefolge: "asc" }, { id: "asc" }],
          take: MAKS_TIDLIGERE,
          select: VALG,
        })
      : Promise.resolve([]),
  ]);
  const lister: ListeVisning[] = lagrede.length ? lagrede : [{ id: null, navn: FORSTE_LISTE }];
  // Varer uten liste, eller i en liste som er borte, regnes til den første.
  const gyldige = new Set(lagrede.map((l) => l.id));
  const forste = lister[0].id;
  const iListe = rader.map((r) => (r.listeId != null && gyldige.has(r.listeId) ? r : { ...r, listeId: forste }));
  const butikkNavn = new Map(butikker.map((b) => [b.id, b.navn]));
  const alle = await tilVisning(prisma, [...iListe, ...tidligereRader], butikkNavn);
  return { dato, lister, varer: alle.slice(0, rader.length), tidligere: alle.slice(rader.length), butikker };
}

// Legger til én eller flere varer nederst på dagens liste. En tekst med flere linjer blir flere varer.
export async function leggTilVarer(prisma: PrismaClient, brukerId: number, dato: string, tekst: unknown, valg: VareValg = {}): Promise<number[]> {
  krevDato(dato);
  if (typeof tekst !== "string") throw new Error(TOM_VARE);
  const linjer = delOppVarer(tekst);
  if (linjer.length === 0) throw new Error(TOM_VARE);
  if (linjer.length > MAKS_VARER_PER_GANG) throw new Error(FOR_MANGE_VARER);
  const tekster = linjer.map(krevTekst);

  return prisma.$transaction(async (tx) => {
    const listeId = await finnEllerLagListe(tx, dato, valg.listeId);
    const butikkId = await krevButikk(tx, valg.butikkId);
    const siste = await tx.handlelisteVare.aggregate({ where: { dato, slettet: null }, _max: { rekkefolge: true } });
    const start = (siste._max.rekkefolge ?? -1) + 1;
    const ider: number[] = [];
    for (const [i, t] of tekster.entries()) {
      const vare = await tx.handlelisteVare.create({
        data: { dato, tekst: t, rekkefolge: start + i, lagtTilAvId: brukerId, listeId, butikkId },
        select: { id: true },
      });
      ider.push(vare.id);
    }
    return ider;
  });
}

async function finnVare(prisma: PrismaClient, id: unknown) {
  if (!Number.isInteger(id)) throw new Error(VARE_FINNES_IKKE);
  const vare = await prisma.handlelisteVare.findUnique({ where: { id: id as number }, select: { id: true, dato: true, slettet: true } });
  if (!vare || vare.slettet) throw new Error(VARE_FINNES_IKKE);
  return vare;
}

// Endrer teksten, og flytter eventuelt varen til en annen liste samme dag (nederst) eller en annen butikk.
export async function endreVare(prisma: PrismaClient, id: unknown, tekst: unknown, valg: VareValg = {}): Promise<string> {
  const ny = krevTekst(tekst);
  const vare = await finnVare(prisma, id);
  await prisma.$transaction(async (tx) => {
    const data: { tekst: string; listeId?: number; rekkefolge?: number; butikkId?: number | null } = { tekst: ny };
    if ("butikkId" in valg) data.butikkId = await krevButikk(tx, valg.butikkId);
    if ("listeId" in valg) {
      const listeId = await finnEllerLagListe(tx, vare.dato, valg.listeId);
      const naa = await tx.handlelisteVare.findUnique({ where: { id: vare.id }, select: { listeId: true } });
      if (naa?.listeId !== listeId) {
        const siste = await tx.handlelisteVare.aggregate({ where: { dato: vare.dato, slettet: null }, _max: { rekkefolge: true } });
        data.listeId = listeId;
        data.rekkefolge = (siste._max.rekkefolge ?? -1) + 1;
      }
    }
    await tx.handlelisteVare.update({ where: { id: vare.id }, data });
  });
  return vare.dato;
}

export async function settKjopt(prisma: PrismaClient, brukerId: number, id: unknown, kjopt: unknown): Promise<string> {
  const vare = await finnVare(prisma, id);
  const ja = kjopt === true;
  await prisma.handlelisteVare.update({
    where: { id: vare.id },
    data: ja ? { kjopt: true, kjoptAvId: brukerId, kjoptTid: new Date() } : { kjopt: false, kjoptAvId: null, kjoptTid: null },
  });
  return vare.dato;
}

// Varen merkes som slettet, så slettingen kan angres. Gamle slettinger ryddes samtidig.
export async function slettVare(prisma: PrismaClient, id: unknown): Promise<string> {
  const vare = await finnVare(prisma, id);
  const naa = new Date();
  await prisma.$transaction([
    prisma.handlelisteVare.update({ where: { id: vare.id }, data: { slettet: naa } }),
    prisma.handlelisteVare.deleteMany({ where: { slettet: { lt: new Date(naa.getTime() - SLETTET_BEHOLDES_MS) } } }),
  ]);
  return vare.dato;
}

export async function angreSletting(prisma: PrismaClient, id: unknown): Promise<string> {
  if (!Number.isInteger(id)) throw new Error(VARE_FINNES_IKKE);
  const vare = await prisma.handlelisteVare.findUnique({ where: { id: id as number }, select: { id: true, dato: true } });
  if (!vare) throw new Error(VARE_FINNES_IKKE);
  await prisma.handlelisteVare.update({ where: { id: vare.id }, data: { slettet: null } });
  return vare.dato;
}

// Ny rekkefølge for varene på en dag. Varer som ikke er med i listen (lagt til av andre
// i mellomtiden) beholder plassen sin bakerst.
export async function sorterVarer(prisma: PrismaClient, dato: unknown, ider: unknown): Promise<void> {
  const dag = krevDato(dato);
  const rekkefolge = krevIder(ider);
  const varer = await prisma.handlelisteVare.findMany({
    where: { dato: dag, slettet: null },
    orderBy: [{ rekkefolge: "asc" }, { id: "asc" }],
    select: { id: true },
  });
  const paaDagen = new Set(varer.map((v) => v.id));
  const valgt = rekkefolge.filter((id) => paaDagen.has(id));
  const valgtSett = new Set(valgt);
  const resten = varer.map((v) => v.id).filter((id) => !valgtSett.has(id));
  await prisma.$transaction([...valgt, ...resten].map((id, i) => prisma.handlelisteVare.update({ where: { id }, data: { rekkefolge: i } })));
}

// Flytter varer som ikke er kjøpt til en annen dag, nederst i valgt liste (null: dagens første).
export async function flyttTilDato(prisma: PrismaClient, ider: unknown, dato: unknown, listeId: number | null = null): Promise<number> {
  const dag = krevDato(dato);
  const valgt = krevIder(ider);
  return prisma.$transaction(async (tx) => {
    const liste = await finnEllerLagListe(tx, dag, listeId);
    const varer = await tx.handlelisteVare.findMany({
      where: { id: { in: valgt }, kjopt: false, slettet: null, dato: { not: dag } },
      orderBy: [{ dato: "asc" }, { rekkefolge: "asc" }, { id: "asc" }],
      select: { id: true },
    });
    const siste = await tx.handlelisteVare.aggregate({ where: { dato: dag, slettet: null }, _max: { rekkefolge: true } });
    const start = (siste._max.rekkefolge ?? -1) + 1;
    for (const [i, v] of varer.entries()) {
      await tx.handlelisteVare.update({ where: { id: v.id }, data: { dato: dag, rekkefolge: start + i, listeId: liste } });
    }
    return varer.length;
  });
}

// Ny liste nederst på dagen, med neste ledige «Handletur N». Har dagen ingen lagret liste,
// lagres den tenkte første lista samtidig, så den nye blir nummer to.
export async function nyListe(prisma: PrismaClient, dato: unknown): Promise<number> {
  const dag = krevDato(dato);
  return prisma.$transaction(async (tx) => {
    await finnEllerLagListe(tx, dag, null);
    const lister = await tx.handlelisteListe.findMany({ where: { dato: dag }, select: { navn: true, rekkefolge: true } });
    const rekkefolge = Math.max(...lister.map((l) => l.rekkefolge)) + 1;
    const ny = await tx.handlelisteListe.create({ data: { dato: dag, navn: nesteListenavn(lister.map((l) => l.navn)), rekkefolge }, select: { id: true } });
    return ny.id;
  });
}

async function finnListe(prisma: PrismaClient, id: unknown) {
  if (!Number.isInteger(id)) throw new Error(LISTE_FINNES_IKKE);
  const liste = await prisma.handlelisteListe.findUnique({ where: { id: id as number }, select: { id: true, dato: true } });
  if (!liste) throw new Error(LISTE_FINNES_IKKE);
  return liste;
}

export async function endreListe(prisma: PrismaClient, id: unknown, navn: unknown): Promise<string> {
  const nytt = krevNavn(navn);
  const liste = await finnListe(prisma, id);
  await prisma.handlelisteListe.update({ where: { id: liste.id }, data: { navn: nytt } });
  return liste.dato;
}

// Bare en tom liste kan slettes. Slettede varer som kan angres, flyttes til dagens første liste.
export async function slettListe(prisma: PrismaClient, id: unknown): Promise<string> {
  const liste = await finnListe(prisma, id);
  await prisma.$transaction(async (tx) => {
    const lister = await listerPaDag(tx, liste.dato);
    const varer = await tx.handlelisteVare.count({ where: { dato: liste.dato, slettet: null, listeId: liste.id } });
    // Varer uten liste regnes til den første, så den teller med dem også.
    const lose = lister[0]?.id === liste.id ? await tx.handlelisteVare.count({ where: { dato: liste.dato, slettet: null, listeId: null } }) : 0;
    if (varer + lose > 0) throw new Error(LISTE_IKKE_TOM);
    const annen = lister.find((l) => l.id !== liste.id);
    await tx.handlelisteVare.updateMany({ where: { listeId: liste.id }, data: { listeId: annen?.id ?? null } });
    await tx.handlelisteListe.delete({ where: { id: liste.id } });
  });
  return liste.dato;
}

// Lagrer en butikk, eller gir den som finnes fra før med samme navn.
export async function nyButikk(prisma: PrismaClient, navn: unknown): Promise<number> {
  const ryddet = krevNavn(navn);
  const nokkel = navnNokkel(ryddet);
  const lagre = () =>
    prisma.handlelisteButikk.upsert({ where: { nokkel }, create: { navn: ryddet, nokkel }, update: { sistBrukt: new Date() }, select: { id: true } });
  try {
    return (await lagre()).id;
  } catch {
    // To som lager samme butikk samtidig: den ene får unik-feil. Da finnes den nå.
    return (await lagre()).id;
  }
}

export async function endreButikk(prisma: PrismaClient, id: unknown, navn: unknown): Promise<void> {
  const ryddet = krevNavn(navn);
  if (!Number.isInteger(id)) throw new Error(BUTIKK_FINNES_IKKE);
  const nokkel = navnNokkel(ryddet);
  const annen = await prisma.handlelisteButikk.findUnique({ where: { nokkel }, select: { id: true } });
  if (annen && annen.id !== id) throw new Error(BUTIKK_FINNES);
  const endret = await prisma.handlelisteButikk.updateMany({ where: { id: id as number }, data: { navn: ryddet, nokkel } });
  if (endret.count === 0) throw new Error(BUTIKK_FINNES_IKKE);
}

// Varene blir stående, uten butikk.
export async function slettButikk(prisma: PrismaClient, id: unknown): Promise<void> {
  if (!Number.isInteger(id)) throw new Error(BUTIKK_FINNES_IKKE);
  await prisma.$transaction([
    prisma.handlelisteVare.updateMany({ where: { butikkId: id as number }, data: { butikkId: null } }),
    prisma.handlelisteButikk.deleteMany({ where: { id: id as number } }),
  ]);
}
