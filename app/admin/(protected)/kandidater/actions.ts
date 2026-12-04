"use server";

import { revalidatePath } from "next/cache";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  opprettKandidat, oppdaterKandidat, settKandidatStatus, slettKandidat,
  opprettScenario, oppdaterScenario, slettScenario, settScenarioPost, slettScenarioPost,
  KANDIDAT_MELDINGER, ADRESSE_FEIL, type KandidatEndring, type KandidatStatus,
} from "@/lib/kandidat/kandidat";

export type HandlingResultat<T extends object = object> = ({ ok: true } & T) | { ok: false; feilmelding: string };

async function krevInnlogget(): Promise<number> {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) throw new Error("Ikke autorisert.");
  return Number(session.user.id);
}

function oppfrisk() {
  revalidatePath("/admin/kandidater");
  revalidatePath("/admin/kandidater/[id]", "page");
}

// Kjører en skriving og oversetter kjente feil til en melding brukeren kan lese.
async function utfor<T extends object>(hva: string, handling: () => Promise<T>): Promise<HandlingResultat<T>> {
  try {
    const resultat = await handling();
    oppfrisk();
    return { ok: true, ...resultat };
  } catch (err) {
    if (err instanceof Error && KANDIDAT_MELDINGER.includes(err.message)) return { ok: false, feilmelding: err.message };
    console.error(`Uventet feil ved ${hva}:`, err);
    return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
  }
}

const tom = async (handling: Promise<void>) => {
  await handling;
  return {};
};

export async function opprettManuellKandidatAction(adresse: string): Promise<HandlingResultat<{ id: number }>> {
  const brukerId = await krevInnlogget();
  const renset = typeof adresse === "string" ? adresse.trim() : "";
  if (renset.length < 1 || renset.length > 200) return { ok: false, feilmelding: ADRESSE_FEIL };
  return utfor("oppretting av kandidat", async () => {
    const { id } = await opprettKandidat(prisma, {
      utkast: { finnkode: null, fakta: { adresse: renset }, mangler: [] },
      kilde: "manuell",
      brukerId: Number.isInteger(brukerId) ? brukerId : null,
    });
    return { id };
  });
}

export async function oppdaterKandidatAction(id: number, endring: KandidatEndring): Promise<HandlingResultat> {
  await krevInnlogget();
  return utfor("oppdatering av kandidat", () => tom(oppdaterKandidat(prisma, id, endring)));
}

export async function settStatusAction(id: number, status: KandidatStatus): Promise<HandlingResultat> {
  await krevInnlogget();
  return utfor("endring av status", () => tom(settKandidatStatus(prisma, id, status)));
}

export async function slettKandidatAction(id: number): Promise<HandlingResultat> {
  await krevInnlogget();
  return utfor("sletting av kandidat", () => tom(slettKandidat(prisma, id)));
}

export async function opprettScenarioAction(
  kandidatId: number,
  navn: string,
  kopierFraId?: number
): Promise<HandlingResultat<{ id: number }>> {
  await krevInnlogget();
  return utfor("oppretting av scenario", () => opprettScenario(prisma, kandidatId, navn, kopierFraId));
}

export async function oppdaterScenarioAction(
  id: number,
  endring: { navn?: string; byggetidMnd?: number; verdiEtter?: number | null; leieMnd?: number | null }
): Promise<HandlingResultat> {
  await krevInnlogget();
  const renset = { navn: endring.navn, byggetidMnd: endring.byggetidMnd, verdiEtter: endring.verdiEtter, leieMnd: endring.leieMnd };
  return utfor("oppdatering av scenario", () => tom(oppdaterScenario(prisma, id, renset)));
}

export async function slettScenarioAction(id: number): Promise<HandlingResultat> {
  await krevInnlogget();
  return utfor("sletting av scenario", () => tom(slettScenario(prisma, id)));
}

export async function settScenarioPostAction(
  scenarioId: number,
  pakkeId: number,
  verdi: { mengde: number; enhetspris: number } | null
): Promise<HandlingResultat> {
  await krevInnlogget();
  const renset = verdi ? { mengde: verdi.mengde, enhetspris: verdi.enhetspris } : null;
  return utfor("lagring av kryss", () => tom(settScenarioPost(prisma, scenarioId, pakkeId, renset)));
}

// For poster der pakken er slettet fra katalogen og derfor ikke kan nås via pakkeId.
export async function slettScenarioPostAction(postId: number): Promise<HandlingResultat> {
  await krevInnlogget();
  return utfor("fjerning av kryss", () => tom(slettScenarioPost(prisma, postId)));
}
