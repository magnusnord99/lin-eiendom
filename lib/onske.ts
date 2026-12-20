import type { PrismaClient } from "@/app/generated/prisma/client";

// Ønsker og feilmeldinger fra brukerne av admin. Alle innloggede kan sende inn og
// støtte andres forslag. Eiere setter status og kan svare.

export const ONSKE_FEIL = "Fant ikke ønsket.";
export const ONSKE_IKKE_DITT = "Du kan bare slette dine egne ønsker.";
export const ONSKE_BRUKERFEIL: readonly string[] = [ONSKE_FEIL, ONSKE_IKKE_DITT, "Ugyldig status."];

export const ONSKE_TYPER = ["onske", "feil"] as const;
export type OnskeType = (typeof ONSKE_TYPER)[number];
export const ONSKE_TYPE_LABELS: Record<OnskeType, string> = { onske: "Ønske", feil: "Feil" };

export const ONSKE_STATUSER = ["ny", "planlagt", "ferdig", "avvist"] as const;
export type OnskeStatus = (typeof ONSKE_STATUSER)[number];
export const ONSKE_STATUS_LABELS: Record<OnskeStatus, string> = {
  ny: "Ny",
  planlagt: "Planlagt",
  ferdig: "Ferdig",
  avvist: "Blir ikke gjort",
};

const erType = (verdi: unknown): verdi is OnskeType => (ONSKE_TYPER as readonly unknown[]).includes(verdi);
const erStatus = (verdi: unknown): verdi is OnskeStatus => (ONSKE_STATUSER as readonly unknown[]).includes(verdi);
// Åpne ønsker er de ingen har gjort ferdig eller avvist.
export const erApent = (status: OnskeStatus) => status === "ny" || status === "planlagt";

export type OnskeInput = { tittel: string; beskrivelse: string | null; type: OnskeType };

// Returnerer en norsk feilmelding, eller null når feltene er gyldige.
export function validerOnske(input: OnskeInput): string | null {
  if (typeof input.tittel !== "string" || !input.tittel.trim()) return "Skriv kort hva du ønsker.";
  if (input.tittel.trim().length > 200) return "Tittelen er for lang.";
  if (input.beskrivelse != null && (typeof input.beskrivelse !== "string" || input.beskrivelse.length > 4000)) {
    return "Beskrivelsen er for lang.";
  }
  if (!erType(input.type)) return "Ugyldig type.";
  return null;
}

export type OnskeVisning = {
  id: number;
  tittel: string;
  beskrivelse: string | null;
  type: OnskeType;
  status: OnskeStatus;
  svar: string | null;
  opprettet: Date;
  // Null når brukeren som sendte det er slettet.
  forfatter: { id: number; navn: string } | null;
  stemmer: number;
  // Om brukeren som ser på har støttet det, og om det er brukerens eget.
  harStemt: boolean;
  erMitt: boolean;
};

// Den som sender inn støtter sitt eget ønske, så et nytt ønske starter på 1.
export async function opprettOnske(prisma: PrismaClient, brukerId: number, input: OnskeInput, naa: Date = new Date()): Promise<{ id: number }> {
  return prisma.onske.create({
    data: {
      brukerId,
      tittel: input.tittel.trim(),
      beskrivelse: input.beskrivelse?.trim() || null,
      type: input.type,
      opprettet: naa,
      stemmer: { create: { brukerId } },
    },
    select: { id: true },
  });
}

// Åpne ønsker først (mest støtte øverst, så nyeste), deretter ferdige og avviste.
export async function hentOnsker(prisma: PrismaClient, brukerId: number): Promise<OnskeVisning[]> {
  const rader = await prisma.onske.findMany({
    include: { bruker: { select: { id: true, navn: true } }, stemmer: { select: { brukerId: true } } },
  });
  return rader
    .map((rad) => ({
      id: rad.id,
      tittel: rad.tittel,
      beskrivelse: rad.beskrivelse,
      type: erType(rad.type) ? rad.type : "onske",
      status: erStatus(rad.status) ? rad.status : "ny",
      svar: rad.svar,
      opprettet: rad.opprettet,
      forfatter: rad.bruker,
      stemmer: rad.stemmer.length,
      harStemt: rad.stemmer.some((s) => s.brukerId === brukerId),
      erMitt: rad.brukerId === brukerId,
    }))
    .sort(
      (a, b) =>
        Number(!erApent(a.status)) - Number(!erApent(b.status)) ||
        b.stemmer - a.stemmer ||
        b.opprettet.getTime() - a.opprettet.getTime() ||
        b.id - a.id
    );
}

export async function tellApneOnsker(prisma: PrismaClient): Promise<number> {
  return prisma.onske.count({ where: { status: { in: ["ny", "planlagt"] } } });
}

// Støtter ønsket, eller trekker støtten om brukeren allerede har støttet det.
export async function byttStemme(prisma: PrismaClient, id: number, brukerId: number): Promise<{ stemt: boolean }> {
  if (!Number.isInteger(id) || id <= 0) throw new Error(ONSKE_FEIL);
  const onske = await prisma.onske.findUnique({ where: { id }, select: { id: true } });
  if (!onske) throw new Error(ONSKE_FEIL);
  const fjernet = await prisma.onskeStemme.deleteMany({ where: { onskeId: id, brukerId } });
  if (fjernet.count > 0) return { stemt: false };
  await prisma.onskeStemme.create({ data: { onskeId: id, brukerId } });
  return { stemt: true };
}

export async function settOnskeStatus(prisma: PrismaClient, id: number, endring: { status: OnskeStatus; svar: string | null }): Promise<void> {
  if (!erStatus(endring.status)) throw new Error("Ugyldig status.");
  if (endring.svar != null && (typeof endring.svar !== "string" || endring.svar.length > 4000)) throw new Error("Ugyldig status.");
  if (!Number.isInteger(id) || id <= 0) throw new Error(ONSKE_FEIL);
  const resultat = await prisma.onske.updateMany({ where: { id }, data: { status: endring.status, svar: endring.svar?.trim() || null } });
  if (resultat.count === 0) throw new Error(ONSKE_FEIL);
}

// Forfatteren kan slette sitt eget, og eiere kan slette alle.
export async function slettOnske(prisma: PrismaClient, id: number, bruker: { id: number; rolle: string }): Promise<void> {
  if (!Number.isInteger(id) || id <= 0) throw new Error(ONSKE_FEIL);
  const onske = await prisma.onske.findUnique({ where: { id }, select: { brukerId: true } });
  if (!onske) throw new Error(ONSKE_FEIL);
  if (bruker.rolle !== "eier" && onske.brukerId !== bruker.id) throw new Error(ONSKE_IKKE_DITT);
  await prisma.onske.deleteMany({ where: { id } });
}
