import type { PrismaClient, Delprosjekt } from "@/app/generated/prisma/client";

export async function opprettDelprosjekt(
  prisma: PrismaClient,
  input: { eiendomId: number; navn: string; beskrivelse?: string; budsjett?: number }
): Promise<Delprosjekt> {
  return prisma.delprosjekt.create({
    data: {
      eiendomId: input.eiendomId,
      navn: input.navn,
      beskrivelse: input.beskrivelse,
      budsjett: input.budsjett,
    },
  });
}

export async function harDelprosjekter(prisma: PrismaClient, eiendomId: number): Promise<boolean> {
  return (await prisma.delprosjekt.count({ where: { eiendomId } })) > 0;
}

export const DELPROSJEKT_STATUSER = ["planlagt", "pagar", "ferdig"] as const;
export type DelprosjektStatus = (typeof DELPROSJEKT_STATUSER)[number];

export const DELPROSJEKT_STATUS_LABELS: Record<DelprosjektStatus, string> = {
  planlagt: "Planlagt",
  pagar: "Pågår",
  ferdig: "Ferdig",
};

export function delprosjektStatusLabel(status: string): string {
  return (DELPROSJEKT_STATUS_LABELS as Record<string, string>)[status] ?? status;
}

export function erGyldigDelprosjektStatus(status: unknown): status is DelprosjektStatus {
  return typeof status === "string" && (DELPROSJEKT_STATUSER as readonly string[]).includes(status);
}

export const DELPROSJEKT_FEIL = "Fant ikke delprosjektet.";

// Endrer navn og status. `budsjett` settes bare når delprosjektet ikke har
// budsjettposter; med poster er budsjettet alltid summen av dem.
export async function oppdaterDelprosjekt(
  prisma: PrismaClient,
  id: number,
  input: { navn: string; status: DelprosjektStatus; budsjett?: number | null }
): Promise<void> {
  if (!Number.isInteger(id) || id <= 0) throw new Error(DELPROSJEKT_FEIL);

  const antallPoster = await prisma.budsjettpost.count({ where: { delprosjektId: id } });
  const resultat = await prisma.delprosjekt.updateMany({
    where: { id },
    data: {
      navn: input.navn.trim(),
      status: input.status,
      ...(antallPoster === 0 && input.budsjett !== undefined ? { budsjett: input.budsjett } : {}),
    },
  });

  if (resultat.count === 0) throw new Error(DELPROSJEKT_FEIL);
}
