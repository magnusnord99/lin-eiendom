import { createHash, randomBytes } from "node:crypto";
import type { PrismaClient } from "@/app/generated/prisma/client";
import { harBrukeligPassord } from "@/lib/password";

// Tilgang til MCP-serveren. Hvert token tilhører nøyaktig én bruker, og alt
// Claude gjør med det skjer som den brukeren, med den brukerens rolle.

export const TOKEN_PREFIKS = "yap_";
export const NOKKEL_FEIL = "Fant ikke nøkkelen.";
export const MAKS_NOKLER_PER_BRUKER = 20;

export type McpBruker = { id: number; navn: string; rolle: string };

export function hashHemmelighet(verdi: string): string {
  return createHash("sha256").update(verdi).digest("hex");
}

export function lagHemmelighet(prefiks: string = TOKEN_PREFIKS): string {
  return `${prefiks}${randomBytes(32).toString("base64url")}`;
}

// Lager en personlig nøkkel. Selve nøkkelen returneres bare her.
export async function opprettPersonligNokkel(
  prisma: PrismaClient,
  brukerId: number,
  navn: string
): Promise<{ id: number; token: string }> {
  const renset = navn.trim();
  if (!renset || renset.length > 80) throw new Error("Gi nøkkelen et navn på høyst 80 tegn.");
  if ((await prisma.apiNokkel.count({ where: { brukerId, type: "pat" } })) >= MAKS_NOKLER_PER_BRUKER) {
    throw new Error("Du har for mange nøkler. Slett en før du lager en ny.");
  }

  const token = lagHemmelighet();
  const rad = await prisma.apiNokkel.create({
    data: { brukerId, type: "pat", navn: renset, tokenHash: hashHemmelighet(token) },
    select: { id: true },
  });
  return { id: rad.id, token };
}

export async function hentTilganger(
  prisma: PrismaClient,
  brukerId: number
): Promise<Array<{ id: number; type: string; navn: string; sistBrukt: Date | null; opprettet: Date }>> {
  return prisma.apiNokkel.findMany({
    where: { brukerId },
    select: { id: true, type: true, navn: true, sistBrukt: true, opprettet: true },
    orderBy: { opprettet: "desc" },
  });
}

// En bruker kan bare trekke tilbake sine egne tilganger.
export async function slettTilgang(prisma: PrismaClient, id: number, brukerId: number): Promise<void> {
  if (!Number.isInteger(id) || id <= 0) throw new Error(NOKKEL_FEIL);
  const resultat = await prisma.apiNokkel.deleteMany({ where: { id, brukerId } });
  if (resultat.count === 0) throw new Error(NOKKEL_FEIL);
}

// Slår opp brukeren bak et Bearer-token. Returnerer null for ukjent eller utløpt
// token, og for brukere som ikke (lenger) kan logge inn.
export async function verifiserToken(
  prisma: PrismaClient,
  token: string | null | undefined,
  naa: Date = new Date()
): Promise<McpBruker | null> {
  if (typeof token !== "string" || !token.startsWith(TOKEN_PREFIKS) || token.length > 200) return null;

  const rad = await prisma.apiNokkel.findUnique({
    where: { tokenHash: hashHemmelighet(token) },
    include: { bruker: true },
  });
  if (!rad) return null;
  if (rad.utloper != null && rad.utloper.getTime() <= naa.getTime()) return null;
  if (!harBrukeligPassord(rad.bruker.passord)) return null;

  // Oppdater «sist brukt» høyst én gang i minuttet.
  if (rad.sistBrukt == null || naa.getTime() - rad.sistBrukt.getTime() > 60_000) {
    await prisma.apiNokkel.updateMany({ where: { id: rad.id }, data: { sistBrukt: naa } });
  }

  return { id: rad.bruker.id, navn: rad.bruker.navn, rolle: rad.bruker.rolle };
}

export function lesBearer(authorization: string | null): string | null {
  const treff = authorization?.match(/^Bearer\s+(\S+)$/i);
  return treff ? treff[1] : null;
}
