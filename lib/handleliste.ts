import type { PrismaClient } from "@/app/generated/prisma/client";
import {
  delOppVarer,
  erGyldigDato,
  validerVaretekst,
  FOR_MANGE_VARER,
  MAKS_VARER_PER_GANG,
  TOM_VARE,
  UGYLDIG_DATO,
  VARE_FINNES_IKKE,
  type Handleliste,
  type VareVisning,
} from "./handlelisteTekst";

export * from "./handlelisteTekst";

// Felles handleliste per dag. Alle innloggede ser og endrer den samme listen.

export const HANDLELISTE_BRUKERFEIL = [TOM_VARE, UGYLDIG_DATO, VARE_FINNES_IKKE, FOR_MANGE_VARER, "Teksten kan være på høyst"];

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

async function tilVisning(prisma: PrismaClient, rader: VareRad[]): Promise<VareVisning[]> {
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
  }));
}

const VALG = { id: true, dato: true, tekst: true, rekkefolge: true, kjopt: true, kjoptAvId: true, lagtTilAvId: true } as const;

// Listen for én dag. Er det dagens liste, følger også varene som aldri ble kjøpt tidligere dager med.
export async function hentHandleliste(prisma: PrismaClient, dato: string, iDag: string): Promise<Handleliste> {
  krevDato(dato);
  const [rader, tidligereRader] = await Promise.all([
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
  const alle = await tilVisning(prisma, [...rader, ...tidligereRader]);
  return { dato, varer: alle.slice(0, rader.length), tidligere: alle.slice(rader.length) };
}

// Legger til én eller flere varer nederst på dagens liste. En tekst med flere linjer blir flere varer.
export async function leggTilVarer(prisma: PrismaClient, brukerId: number, dato: string, tekst: unknown): Promise<number[]> {
  krevDato(dato);
  if (typeof tekst !== "string") throw new Error(TOM_VARE);
  const linjer = delOppVarer(tekst);
  if (linjer.length === 0) throw new Error(TOM_VARE);
  if (linjer.length > MAKS_VARER_PER_GANG) throw new Error(FOR_MANGE_VARER);
  const tekster = linjer.map(krevTekst);

  return prisma.$transaction(async (tx) => {
    const siste = await tx.handlelisteVare.aggregate({ where: { dato, slettet: null }, _max: { rekkefolge: true } });
    const start = (siste._max.rekkefolge ?? -1) + 1;
    const ider: number[] = [];
    for (const [i, t] of tekster.entries()) {
      const vare = await tx.handlelisteVare.create({
        data: { dato, tekst: t, rekkefolge: start + i, lagtTilAvId: brukerId },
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

export async function endreVare(prisma: PrismaClient, id: unknown, tekst: unknown): Promise<string> {
  const ny = krevTekst(tekst);
  const vare = await finnVare(prisma, id);
  await prisma.handlelisteVare.update({ where: { id: vare.id }, data: { tekst: ny } });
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

// Flytter varer som ikke er kjøpt til en annen dag, nederst på den dagens liste.
export async function flyttTilDato(prisma: PrismaClient, ider: unknown, dato: unknown): Promise<number> {
  const dag = krevDato(dato);
  const valgt = krevIder(ider);
  return prisma.$transaction(async (tx) => {
    const varer = await tx.handlelisteVare.findMany({
      where: { id: { in: valgt }, kjopt: false, slettet: null, dato: { not: dag } },
      orderBy: [{ dato: "asc" }, { rekkefolge: "asc" }, { id: "asc" }],
      select: { id: true },
    });
    const siste = await tx.handlelisteVare.aggregate({ where: { dato: dag, slettet: null }, _max: { rekkefolge: true } });
    const start = (siste._max.rekkefolge ?? -1) + 1;
    for (const [i, v] of varer.entries()) {
      await tx.handlelisteVare.update({ where: { id: v.id }, data: { dato: dag, rekkefolge: start + i } });
    }
    return varer.length;
  });
}
