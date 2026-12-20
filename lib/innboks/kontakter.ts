import type { PrismaClient } from "@/app/generated/prisma/client";
import { epostDomener, tolkAdresse } from "./adresse";
import { tilgangsfilter } from "./postkasse";

// Adresser vi har skrevet til eller fått e-post fra, til forslag når man skriver
// mottakere. De vi selv har sendt til kommer først, så de som skriver oftest.

import type { Kontakt } from "./kontaktforslag";

export type { Kontakt };

const AUTOMATISK = /^(no-?reply|do-?not-?reply|ikke-?svar|mailer-daemon|postmaster|bounce[s]?|notifications?|varsling)([+._-]|@)/i;

function tolkListe(json: string): string[] {
  try {
    const liste = JSON.parse(json);
    return Array.isArray(liste) ? liste.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export async function hentKontakter(prisma: PrismaClient, brukerId: number, maks = 500, domener: string[] = epostDomener()): Promise<Kontakt[]> {
  const eposter = await prisma.epost.findMany({
    where: { postkasse: tilgangsfilter(brukerId) },
    select: { retning: true, fraAdresse: true, fraNavn: true, til: true, kopi: true, tidspunkt: true },
    orderBy: { tidspunkt: "desc" },
    take: 5000,
  });

  const kontakter = new Map<string, { navn: string | null; poeng: number; sist: number }>();
  const legg = (raa: string, navn: string | null, poeng: number, tid: number) => {
    const tolket = tolkAdresse(raa);
    const adresse = tolket.adresse;
    const alfa = adresse.lastIndexOf("@");
    if (alfa <= 0 || adresse.length > 254 || /[\s<>,;"]/.test(adresse)) return;
    if (domener.includes(adresse.slice(alfa + 1)) || AUTOMATISK.test(adresse)) return;
    const k = kontakter.get(adresse) ?? { navn: null, poeng: 0, sist: 0 };
    k.poeng += poeng;
    k.sist = Math.max(k.sist, tid);
    // Nyeste navn vinner (listen går fra nyest til eldst).
    const nyttNavn = (navn ?? tolket.navn)?.replace(/["<>]/g, "").trim();
    if (!k.navn && nyttNavn && nyttNavn.toLowerCase() !== adresse) k.navn = nyttNavn;
    kontakter.set(adresse, k);
  };

  for (const e of eposter) {
    const tid = e.tidspunkt.getTime();
    if (e.retning === "ut") {
      for (const a of [...tolkListe(e.til), ...tolkListe(e.kopi)]) legg(a, null, 3, tid);
    } else {
      legg(e.fraAdresse, e.fraNavn, 1, tid);
    }
  }

  return [...kontakter.entries()]
    .sort((a, b) => b[1].poeng - a[1].poeng || b[1].sist - a[1].sist)
    .slice(0, maks)
    .map(([adresse, k]) => ({ navn: k.navn, adresse }));
}
