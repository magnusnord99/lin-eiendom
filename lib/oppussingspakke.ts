import type { PrismaClient } from "@/app/generated/prisma/client";
import { MAKS_BELOP } from "./penger";

export const PAKKE_ENHETER = ["m2", "stk", "lm", "fast"] as const;
export type PakkeEnhet = (typeof PAKKE_ENHETER)[number];

export const PAKKE_ENHET_LABELS: Record<PakkeEnhet, string> = {
  m2: "m²",
  stk: "stk",
  lm: "løpemeter",
  fast: "fast pris",
};

export const PAKKE_FEIL = "Fant ikke pakken.";

export type PakkeInput = {
  navn: string;
  enhet: PakkeEnhet;
  enhetspris: number;
  standardMengde: number | null;
  mengdeFraAreal: boolean;
  aktiv: boolean;
};

export type PakkeRad = PakkeInput & { id: number; rekkefolge: number };

// Claudes grove anslag; eierne retter dem under Innstillinger.
const STARTSETT: PakkeInput[] = [
  { navn: "Kjøkken", enhet: "m2", enhetspris: 15000, standardMengde: 10, mengdeFraAreal: false, aktiv: true },
  { navn: "Bad", enhet: "stk", enhetspris: 250000, standardMengde: 1, mengdeFraAreal: false, aktiv: true },
  { navn: "Gulv", enhet: "m2", enhetspris: 900, standardMengde: null, mengdeFraAreal: true, aktiv: true },
  { navn: "Maling", enhet: "m2", enhetspris: 350, standardMengde: null, mengdeFraAreal: true, aktiv: true },
  { navn: "Elektrisk", enhet: "m2", enhetspris: 1200, standardMengde: null, mengdeFraAreal: true, aktiv: true },
  { navn: "Vinduer", enhet: "stk", enhetspris: 15000, standardMengde: 6, mengdeFraAreal: false, aktiv: true },
  { navn: "Rør", enhet: "fast", enhetspris: 80000, standardMengde: null, mengdeFraAreal: false, aktiv: true },
  { navn: "Diverse", enhet: "fast", enhetspris: 50000, standardMengde: null, mengdeFraAreal: false, aktiv: true },
];

export function validerPakke(input: PakkeInput): string | null {
  const navn = typeof input.navn === "string" ? input.navn.trim() : "";
  if (navn.length < 1 || navn.length > 100) return "Navnet må være mellom 1 og 100 tegn.";
  if (!(PAKKE_ENHETER as readonly string[]).includes(input.enhet)) return "Ugyldig enhet.";
  if (!Number.isInteger(input.enhetspris) || input.enhetspris < 0 || input.enhetspris > MAKS_BELOP) {
    return "Enhetsprisen må være et helt beløp i kroner.";
  }
  if (input.standardMengde != null && !(Number.isFinite(input.standardMengde) && input.standardMengde > 0)) {
    return "Mengden må være større enn 0.";
  }
  return null;
}

function tilRad(r: {
  id: number; navn: string; enhet: string; enhetspris: number; standardMengde: number | null;
  mengdeFraAreal: boolean; rekkefolge: number; aktiv: boolean;
}): PakkeRad {
  return {
    id: r.id,
    navn: r.navn,
    enhet: r.enhet as PakkeEnhet,
    enhetspris: r.enhetspris,
    standardMengde: r.standardMengde,
    mengdeFraAreal: r.mengdeFraAreal,
    rekkefolge: r.rekkefolge,
    aktiv: r.aktiv,
  };
}

// Oppretter startsettet bare når tabellen er helt tom, så slettede pakker ikke kommer tilbake.
export async function hentPakker(prisma: PrismaClient, opts?: { kunAktive?: boolean }): Promise<PakkeRad[]> {
  if ((await prisma.oppussingspakke.count()) === 0) {
    await prisma.oppussingspakke.createMany({
      data: STARTSETT.map((p, i) => ({ ...p, rekkefolge: i })),
    });
  }
  const rader = await prisma.oppussingspakke.findMany({
    where: opts?.kunAktive ? { aktiv: true } : undefined,
    orderBy: [{ rekkefolge: "asc" }, { id: "asc" }],
  });
  return rader.map(tilRad);
}

export async function lagrePakke(prisma: PrismaClient, id: number | null, input: PakkeInput): Promise<{ id: number }> {
  const feil = validerPakke(input);
  if (feil) throw new Error(feil);

  // Navngitte felt, aldri spre input inn i Prisma-kallet.
  const felter = {
    navn: input.navn.trim(),
    enhet: input.enhet,
    enhetspris: input.enhetspris,
    standardMengde: input.standardMengde,
    mengdeFraAreal: input.mengdeFraAreal,
    aktiv: input.aktiv,
  };

  if (id == null) {
    const maks = await prisma.oppussingspakke.aggregate({ _max: { rekkefolge: true } });
    const rad = await prisma.oppussingspakke.create({
      data: { ...felter, rekkefolge: (maks._max.rekkefolge ?? -1) + 1 },
    });
    return { id: rad.id };
  }

  if (!(await prisma.oppussingspakke.findUnique({ where: { id }, select: { id: true } }))) {
    throw new Error(PAKKE_FEIL);
  }
  await prisma.oppussingspakke.update({ where: { id }, data: felter });
  return { id };
}

export async function slettPakke(prisma: PrismaClient, id: number): Promise<void> {
  if (!(await prisma.oppussingspakke.findUnique({ where: { id }, select: { id: true } }))) {
    throw new Error(PAKKE_FEIL);
  }
  // ScenarioPost.pakkeId settes til null via onDelete: SetNull.
  await prisma.oppussingspakke.delete({ where: { id } });
}

export function forslagMengde(
  pakke: { enhet: string; standardMengde: number | null; mengdeFraAreal: boolean },
  braI: number | null
): number {
  if (pakke.enhet === "fast") return 1;
  if (pakke.mengdeFraAreal) return braI ?? 0;
  return pakke.standardMengde ?? 1;
}
