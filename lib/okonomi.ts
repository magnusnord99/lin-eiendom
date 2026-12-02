import type { PrismaClient } from "@/app/generated/prisma/client";
import { MAKS_BELOP, rundTilOre } from "./penger";

// Økonomi per eiendom: lånekostnader, kontantstrøm og yield. Tallene er en
// beregning ut fra lånevilkår og faste inntekter og kostnader som er lagt inn,
// ikke et regnskap over faktiske betalinger.

export const LAAN_TYPER = ["annuitet", "serie", "avdragsfri"] as const;
export type LaanType = (typeof LAAN_TYPER)[number];
export const LAAN_TYPE_LABELS: Record<LaanType, string> = {
  annuitet: "Annuitetslån",
  serie: "Serielån",
  avdragsfri: "Avdragsfritt",
};

export const POST_TYPER = ["inntekt", "kostnad"] as const;
export type PostType = (typeof POST_TYPER)[number];
export const POST_PERIODER = ["maned", "aar"] as const;
export type PostPeriode = (typeof POST_PERIODER)[number];

export const LAAN_FEIL = "Fant ikke lånet.";
export const POST_FEIL = "Fant ikke posten.";

export type LaanInput = {
  navn: string;
  belop: number;
  rente: number;
  type: LaanType;
  lopetidAar: number;
  // åååå-mm-dd
  startDato: string;
  termingebyr: number;
};

export type PostInput = { type: PostType; navn: string; belop: number; per: PostPeriode };

function tilDato(iso: unknown): Date | null {
  if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const dato = new Date(`${iso}T00:00:00.000Z`);
  return !Number.isNaN(dato.getTime()) && dato.toISOString().slice(0, 10) === iso ? dato : null;
}

const erHeltBelop = (verdi: unknown, min: number): verdi is number =>
  typeof verdi === "number" && Number.isInteger(verdi) && verdi >= min && verdi <= MAKS_BELOP;

// Norsk feilmelding, eller null når lånet er gyldig.
export function validerLaan(input: LaanInput): string | null {
  if (typeof input.navn !== "string" || !input.navn.trim()) return "Lånet må ha et navn.";
  if (input.navn.trim().length > 100) return "Navnet er for langt.";
  if (!erHeltBelop(input.belop, 1)) return "Lånebeløpet må være et helt kronebeløp over 0.";
  if (typeof input.rente !== "number" || !Number.isFinite(input.rente) || input.rente < 0 || input.rente > 100) {
    return "Renten må være mellom 0 og 100 prosent.";
  }
  if (!(LAAN_TYPER as readonly string[]).includes(input.type)) return "Ugyldig lånetype.";
  if (!Number.isInteger(input.lopetidAar) || input.lopetidAar < 1 || input.lopetidAar > 50) return "Løpetiden må være mellom 1 og 50 år.";
  if (tilDato(input.startDato) == null) return "Ugyldig dato.";
  if (!erHeltBelop(input.termingebyr, 0)) return "Termingebyret må være et helt kronebeløp på 0 eller mer.";
  return null;
}

export function validerPost(input: PostInput): string | null {
  if (!(POST_TYPER as readonly string[]).includes(input.type)) return "Ugyldig type.";
  if (typeof input.navn !== "string" || !input.navn.trim()) return "Posten må ha et navn.";
  if (input.navn.trim().length > 100) return "Navnet er for langt.";
  if (!erHeltBelop(input.belop, 1)) return "Beløpet må være et helt kronebeløp over 0.";
  if (!(POST_PERIODER as readonly string[]).includes(input.per)) return "Ugyldig periode.";
  return null;
}

// ---------- Låneberegning ----------

export type LaanVilkaar = { belop: number; rente: number; type: LaanType; lopetidAar: number; startDato: string; termingebyr: number };

export type LaanStatus = {
  // Antall månedlige terminer som er betalt per `iDag`.
  terminerBetalt: number;
  terminerTotalt: number;
  restgjeld: number;
  // Neste termin: renter, avdrag og gebyr. Alt er 0 når lånet er nedbetalt.
  renter: number;
  avdrag: number;
  gebyr: number;
  terminbelop: number;
};

// Hele måneder fra `fra` til `til` (åååå-mm-dd). Negativt når `til` er før `fra`.
export function helemaneder(fra: string, til: string): number {
  const [fa, fm, fd] = fra.split("-").map(Number);
  const [ta, tm, td] = til.split("-").map(Number);
  return (ta - fa) * 12 + (tm - fm) - (td < fd ? 1 : 0);
}

// Restgjeld etter `k` betalte terminer.
function restgjeldEtter(laan: LaanVilkaar, k: number): number {
  const n = laan.lopetidAar * 12;
  if (laan.type === "avdragsfri") return laan.belop;
  if (k >= n) return 0;
  if (laan.type === "serie") return laan.belop * (1 - k / n);
  const r = laan.rente / 100 / 12;
  if (r === 0) return laan.belop * (1 - k / n);
  const vekst = Math.pow(1 + r, k);
  const termin = (laan.belop * r) / (1 - Math.pow(1 + r, -n));
  return laan.belop * vekst - (termin * (vekst - 1)) / r;
}

// Status for et lån per `iDag`. Første termin forfaller én måned etter startdatoen.
// `renteTillegg` (prosentpoeng) brukes til å se hva en renteendring koster.
// Et avdragsfritt lån har ingen avdrag i løpetiden, og restgjelden står urørt.
export function beregnLaan(laan: LaanVilkaar, iDag: string, renteTillegg = 0): LaanStatus {
  const n = laan.lopetidAar * 12;
  const k = Math.min(n, Math.max(0, helemaneder(laan.startDato, iDag)));
  const medRente = { ...laan, rente: Math.max(0, laan.rente + renteTillegg) };
  // Restgjelden følger de avtalte vilkårene; tillegget gjelder bare neste termin.
  const rest = restgjeldEtter(laan, k);
  const nedbetalt = laan.type !== "avdragsfri" && k >= n;
  if (nedbetalt || rest <= 0) {
    return { terminerBetalt: k, terminerTotalt: n, restgjeld: 0, renter: 0, avdrag: 0, gebyr: 0, terminbelop: 0 };
  }

  const r = medRente.rente / 100 / 12;
  const renter = rest * r;
  let avdrag = 0;
  if (laan.type === "serie") avdrag = laan.belop / n;
  else if (laan.type === "annuitet") {
    const igjen = n - k;
    const termin = r === 0 ? rest / igjen : (rest * r) / (1 - Math.pow(1 + r, -igjen));
    avdrag = termin - renter;
  }
  return {
    terminerBetalt: k,
    terminerTotalt: n,
    restgjeld: rundTilOre(rest),
    renter: rundTilOre(renter),
    avdrag: rundTilOre(avdrag),
    gebyr: laan.termingebyr,
    terminbelop: rundTilOre(renter + avdrag + laan.termingebyr),
  };
}

// ---------- Nøkkeltall ----------

export const perManed = (post: { belop: number; per: string }) => (post.per === "aar" ? post.belop / 12 : post.belop);

export type Nokkeltall = {
  // Per måned.
  inntekt: number;
  drift: number;
  renter: number;
  avdrag: number;
  gebyr: number;
  // Renter + avdrag + gebyr.
  laanekostnad: number;
  // Inntekt − drift − renter − gebyr − avdrag: det som blir igjen på konto.
  kontantstrom: number;
  // Som over, men uten avdrag (avdrag er nedbetaling av gjeld, ikke en kostnad).
  resultatForAvdrag: number;
  // Totalt.
  restgjeld: number;
  laanebelop: number;
  // Kjøpesum + registrerte utgifter.
  totalkostnad: number;
  // Egne penger bundet: totalkostnad − opprinnelig lånebeløp (aldri under 0).
  egenkapital: number;
  // Estimert verdi nå hvis satt, ellers totalkostnad.
  verdi: number;
  // Prosent, eller null når grunnlaget mangler.
  bruttoYield: number | null;
  nettoYield: number | null;
  egenkapitalavkastning: number | null;
  belaaningsgrad: number | null;
};

const prosent = (teller: number, nevner: number): number | null => (nevner > 0 ? Math.round((teller / nevner) * 1000) / 10 : null);

// Yield regnes av totalkostnaden (kjøpesum + det som er brukt på eiendommen):
// brutto = årlig inntekt / totalkostnad, netto = (årlig inntekt − årlig drift) / totalkostnad.
// Egenkapitalavkastning = årlig resultat før avdrag / egenkapital.
export function beregnNokkeltall(input: {
  kjopesum: number | null;
  sumUtgifter: number;
  estimertVerdiNa: number | null;
  laan: LaanVilkaar[];
  poster: Array<{ type: string; belop: number; per: string }>;
  iDag: string;
  renteTillegg?: number;
}): Nokkeltall {
  const inntekt = input.poster.filter((p) => p.type === "inntekt").reduce((sum, p) => sum + perManed(p), 0);
  const drift = input.poster.filter((p) => p.type === "kostnad").reduce((sum, p) => sum + perManed(p), 0);
  const status = input.laan.map((l) => beregnLaan(l, input.iDag, input.renteTillegg ?? 0));
  const sum = (felt: "renter" | "avdrag" | "gebyr" | "restgjeld") => status.reduce((s, l) => s + l[felt], 0);
  const renter = sum("renter");
  const avdrag = sum("avdrag");
  const gebyr = sum("gebyr");
  const restgjeld = sum("restgjeld");
  const laanebelop = input.laan.reduce((s, l) => s + l.belop, 0);
  const totalkostnad = (input.kjopesum ?? 0) + input.sumUtgifter;
  const egenkapital = Math.max(0, totalkostnad - laanebelop);
  const verdi = input.estimertVerdiNa ?? totalkostnad;
  const resultatForAvdrag = inntekt - drift - renter - gebyr;

  return {
    inntekt: rundTilOre(inntekt),
    drift: rundTilOre(drift),
    renter: rundTilOre(renter),
    avdrag: rundTilOre(avdrag),
    gebyr: rundTilOre(gebyr),
    laanekostnad: rundTilOre(renter + avdrag + gebyr),
    kontantstrom: rundTilOre(resultatForAvdrag - avdrag),
    resultatForAvdrag: rundTilOre(resultatForAvdrag),
    restgjeld: rundTilOre(restgjeld),
    laanebelop,
    totalkostnad: rundTilOre(totalkostnad),
    egenkapital: rundTilOre(egenkapital),
    verdi: rundTilOre(verdi),
    bruttoYield: prosent(inntekt * 12, totalkostnad),
    nettoYield: prosent((inntekt - drift) * 12, totalkostnad),
    egenkapitalavkastning: prosent(resultatForAvdrag * 12, egenkapital),
    belaaningsgrad: prosent(restgjeld, verdi),
  };
}

// ---------- Database ----------

export type LaanRad = LaanVilkaar & { id: number; navn: string };
export type PostRad = { id: number; type: PostType; navn: string; belop: number; per: PostPeriode };

export type EiendomOkonomi = {
  eiendomId: number;
  tittel: string;
  type: string;
  status: string;
  kjopesum: number | null;
  estimertVerdiNa: number | null;
  sumUtgifter: number;
  laan: LaanRad[];
  poster: PostRad[];
};

const iso = (dato: Date) => dato.toISOString().slice(0, 10);

// Grunnlaget for økonomien på alle eiendommer, eller bare én.
export async function hentOkonomi(prisma: PrismaClient, eiendomId?: number): Promise<EiendomOkonomi[]> {
  const [eiendommer, utgifter] = await Promise.all([
    prisma.bolig.findMany({
      where: eiendomId != null ? { id: eiendomId } : undefined,
      select: {
        id: true, tittel: true, type: true, status: true, kjopesum: true, estimertVerdiNa: true,
        laan: { orderBy: { id: "asc" } },
        okonomiposter: { orderBy: { id: "asc" } },
      },
      orderBy: { tittel: "asc" },
    }),
    prisma.utgift.groupBy({ by: ["eiendomId"], where: eiendomId != null ? { eiendomId } : undefined, _sum: { belop: true } }),
  ]);
  const sumUtgifter = new Map(utgifter.map((u) => [u.eiendomId, u._sum.belop ?? 0]));

  return eiendommer.map((e) => ({
    eiendomId: e.id,
    tittel: e.tittel,
    type: e.type,
    status: e.status,
    kjopesum: e.kjopesum,
    estimertVerdiNa: e.estimertVerdiNa,
    sumUtgifter: rundTilOre(sumUtgifter.get(e.id) ?? 0),
    laan: e.laan.map((l) => ({
      id: l.id, navn: l.navn, belop: l.belop, rente: l.rente,
      type: ((LAAN_TYPER as readonly string[]).includes(l.type) ? l.type : "annuitet") as LaanType,
      lopetidAar: l.lopetidAar, startDato: iso(l.startDato), termingebyr: l.termingebyr,
    })),
    poster: e.okonomiposter.map((p) => ({
      id: p.id, navn: p.navn, belop: p.belop,
      type: (p.type === "inntekt" ? "inntekt" : "kostnad") as PostType,
      per: (p.per === "aar" ? "aar" : "maned") as PostPeriode,
    })),
  }));
}

export const nokkeltallFor = (e: EiendomOkonomi, iDag: string, renteTillegg = 0) =>
  beregnNokkeltall({ kjopesum: e.kjopesum, sumUtgifter: e.sumUtgifter, estimertVerdiNa: e.estimertVerdiNa, laan: e.laan, poster: e.poster, iDag, renteTillegg });

function laanFelt(input: LaanInput) {
  return {
    navn: input.navn.trim(), belop: input.belop, rente: input.rente, type: input.type,
    lopetidAar: input.lopetidAar, startDato: tilDato(input.startDato)!, termingebyr: input.termingebyr,
  };
}

export async function opprettLaan(prisma: PrismaClient, eiendomId: number, input: LaanInput): Promise<{ id: number }> {
  return prisma.laan.create({ data: { eiendomId, ...laanFelt(input) }, select: { id: true } });
}

export async function oppdaterLaan(prisma: PrismaClient, eiendomId: number, id: number, input: LaanInput): Promise<void> {
  if (!Number.isInteger(id)) throw new Error(LAAN_FEIL);
  const resultat = await prisma.laan.updateMany({ where: { id, eiendomId }, data: laanFelt(input) });
  if (resultat.count === 0) throw new Error(LAAN_FEIL);
}

export async function slettLaan(prisma: PrismaClient, eiendomId: number, id: number): Promise<void> {
  if (!Number.isInteger(id)) throw new Error(LAAN_FEIL);
  const resultat = await prisma.laan.deleteMany({ where: { id, eiendomId } });
  if (resultat.count === 0) throw new Error(LAAN_FEIL);
}

const postFelt = (input: PostInput) => ({ type: input.type, navn: input.navn.trim(), belop: input.belop, per: input.per });

export async function opprettPost(prisma: PrismaClient, eiendomId: number, input: PostInput): Promise<{ id: number }> {
  return prisma.okonomipost.create({ data: { eiendomId, ...postFelt(input) }, select: { id: true } });
}

export async function oppdaterPost(prisma: PrismaClient, eiendomId: number, id: number, input: PostInput): Promise<void> {
  if (!Number.isInteger(id)) throw new Error(POST_FEIL);
  const resultat = await prisma.okonomipost.updateMany({ where: { id, eiendomId }, data: postFelt(input) });
  if (resultat.count === 0) throw new Error(POST_FEIL);
}

export async function slettPost(prisma: PrismaClient, eiendomId: number, id: number): Promise<void> {
  if (!Number.isInteger(id)) throw new Error(POST_FEIL);
  const resultat = await prisma.okonomipost.deleteMany({ where: { id, eiendomId } });
  if (resultat.count === 0) throw new Error(POST_FEIL);
}
