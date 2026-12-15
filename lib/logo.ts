import type { PrismaClient } from "@/app/generated/prisma/client";
import { detekterBildeformat } from "@/lib/utgift";

export const LOGO_MAKS_BYTES = 1_000_000;
export const LOGO_FOR_STOR = "Logoen er for stor (maks 1 MB).";
export const LOGO_UGYLDIG_FORMAT = "Ugyldig filformat. Kun PNG, JPEG, WebP og GIF er støttet.";

export type LagretLogo = { bytes: Buffer; mimeType: string; oppdatert: Date };

// Tidspunktet logoen sist ble byttet, eller null når standardlogoen er i bruk.
export async function hentLogoOppdatert(prisma: PrismaClient): Promise<Date | null> {
  const rad = await prisma.logo.findUnique({ where: { id: 1 }, select: { oppdatert: true } });
  return rad?.oppdatert ?? null;
}

export async function hentLogo(prisma: PrismaClient): Promise<LagretLogo | null> {
  const rad = await prisma.logo.findUnique({ where: { id: 1 } });
  if (!rad) return null;
  return { bytes: Buffer.from(rad.data), mimeType: rad.mimeType, oppdatert: rad.oppdatert };
}

export async function lagreLogo(prisma: PrismaClient, bytes: Buffer): Promise<void> {
  if (bytes.length > LOGO_MAKS_BYTES) throw new Error(LOGO_FOR_STOR);

  const mimeType = detekterBildeformat(bytes);
  if (mimeType == null) throw new Error(LOGO_UGYLDIG_FORMAT);

  const felter = { data: bytes as unknown as Uint8Array<ArrayBuffer>, mimeType };
  await prisma.logo.upsert({ where: { id: 1 }, update: felter, create: { id: 1, ...felter } });
}

// Fjerner den opplastede logoen, så standardlogoen brukes igjen.
export async function slettLogo(prisma: PrismaClient): Promise<void> {
  await prisma.logo.deleteMany({ where: { id: 1 } });
}
