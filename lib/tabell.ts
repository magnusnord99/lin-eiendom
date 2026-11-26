import type { PrismaClient } from "@/app/generated/prisma/client";

// Frie tabeller/lister per eiendom: handlelister, sjekklister, prissammenligninger,
// mål og lignende som tidligere levde i egne faner i regnearket.

export const TABELL_FEIL = "Fant ikke listen.";
export const TABELL_KONFLIKT = "Listen ble endret av en annen i mellomtiden. Last siden på nytt og prøv igjen.";

export const TABELL_MAKS_KOLONNER = 20;
export const TABELL_MAKS_RADER = 500;
export const TABELL_MAKS_CELLELENGDE = 2000;
export const TABELL_MAKS_NAVNLENGDE = 120;

export type TabellRad = { ferdig: boolean; celler: string[] };

export type TabellInnhold = {
  navn: string;
  kolonner: string[];
  rader: TabellRad[];
  avkrysning: boolean;
};

export type TabellVisning = TabellInnhold & { id: number; versjon: number; oppdatert: Date };

// Validerer og normaliserer innholdet. Hver rad får nøyaktig like mange celler
// som det er kolonner. Returnerer en norsk feilmelding ved ugyldig innhold.
export function normaliserTabell(input: unknown): { ok: true; data: TabellInnhold } | { ok: false; feilmelding: string } {
  if (typeof input !== "object" || input === null) return { ok: false, feilmelding: "Ugyldig liste." };
  const { navn, kolonner, rader, avkrysning } = input as Record<string, unknown>;

  if (typeof navn !== "string" || !navn.trim()) return { ok: false, feilmelding: "Navn er påkrevd." };
  if (navn.trim().length > TABELL_MAKS_NAVNLENGDE) return { ok: false, feilmelding: "Navnet er for langt." };

  if (!Array.isArray(kolonner) || kolonner.length === 0) {
    return { ok: false, feilmelding: "Listen må ha minst én kolonne." };
  }
  if (kolonner.length > TABELL_MAKS_KOLONNER) {
    return { ok: false, feilmelding: `Listen kan ha høyst ${TABELL_MAKS_KOLONNER} kolonner.` };
  }
  const normaliserteKolonner: string[] = [];
  for (const kolonne of kolonner) {
    if (typeof kolonne !== "string" || kolonne.length > TABELL_MAKS_NAVNLENGDE) {
      return { ok: false, feilmelding: "Ugyldig kolonnenavn." };
    }
    normaliserteKolonner.push(kolonne.trim());
  }

  if (!Array.isArray(rader)) return { ok: false, feilmelding: "Ugyldige rader." };
  if (rader.length > TABELL_MAKS_RADER) {
    return { ok: false, feilmelding: `Listen kan ha høyst ${TABELL_MAKS_RADER} rader.` };
  }

  const normaliserteRader: TabellRad[] = [];
  for (const rad of rader) {
    if (typeof rad !== "object" || rad === null) return { ok: false, feilmelding: "Ugyldig rad." };
    const { ferdig, celler } = rad as Record<string, unknown>;
    if (!Array.isArray(celler)) return { ok: false, feilmelding: "Ugyldig rad." };

    const normaliserteCeller: string[] = [];
    for (let i = 0; i < normaliserteKolonner.length; i++) {
      const celle = celler[i] ?? "";
      if (typeof celle !== "string") return { ok: false, feilmelding: "Ugyldig celle." };
      if (celle.length > TABELL_MAKS_CELLELENGDE) return { ok: false, feilmelding: "En celle har for lang tekst." };
      normaliserteCeller.push(celle);
    }
    normaliserteRader.push({ ferdig: ferdig === true, celler: normaliserteCeller });
  }

  return {
    ok: true,
    data: {
      navn: navn.trim(),
      kolonner: normaliserteKolonner,
      rader: normaliserteRader,
      avkrysning: avkrysning === true,
    },
  };
}

// Tolker en celle som et tall: "5 405,00", "5405.5", "6 000 kr". Tekst som ikke
// er et rent tall (f.eks. "139x100" eller en lenke) gir null.
export function tolkTall(celle: string): number | null {
  const renset = celle
    .replace(/[\s ]/g, "")
    .replace(/kr$/i, "")
    .replace(/,-$/, "");
  if (!renset) return null;

  let normalisert = renset;
  if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(renset)) {
    // Punktum som tusenskille, komma som desimaltegn.
    normalisert = renset.replace(/\./g, "").replace(",", ".");
  } else if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(renset)) {
    // Komma som tusenskille (slik regnearket eksporterer).
    normalisert = renset.replace(/,/g, "");
  } else {
    normalisert = renset.replace(",", ".");
  }

  if (!/^-?\d+(\.\d+)?$/.test(normalisert)) return null;
  const verdi = Number(normalisert);
  return Number.isFinite(verdi) ? verdi : null;
}

// Sum for en kolonne, eller null hvis kolonnen ikke er en tallkolonne. En kolonne
// regnes som tallkolonne når den har minst ett tall og ingen celler med annen tekst.
export function kolonneSum(rader: TabellRad[], kolonneIndeks: number): number | null {
  let sum = 0;
  let antallTall = 0;
  for (const rad of rader) {
    const celle = (rad.celler[kolonneIndeks] ?? "").trim();
    if (!celle) continue;
    const tall = tolkTall(celle);
    if (tall == null) return null;
    sum += tall;
    antallTall++;
  }
  return antallTall > 0 ? Math.round(sum * 100) / 100 : null;
}

function lesJsonListe<T>(tekst: string, fallback: T): T {
  try {
    const verdi = JSON.parse(tekst);
    return Array.isArray(verdi) ? (verdi as T) : fallback;
  } catch {
    return fallback;
  }
}

export async function hentTabellerForEiendom(prisma: PrismaClient, eiendomId: number): Promise<TabellVisning[]> {
  const rader = await prisma.tabell.findMany({ where: { eiendomId }, orderBy: [{ opprettet: "asc" }, { id: "asc" }] });

  return rader.map((rad) => {
    const normalisert = normaliserTabell({
      navn: rad.navn,
      kolonner: lesJsonListe<string[]>(rad.kolonner, []),
      rader: lesJsonListe<TabellRad[]>(rad.rader, []),
      avkrysning: rad.avkrysning,
    });
    const innhold: TabellInnhold = normalisert.ok
      ? normalisert.data
      : { navn: rad.navn, kolonner: ["Tekst"], rader: [], avkrysning: rad.avkrysning };
    return { id: rad.id, versjon: rad.versjon, oppdatert: rad.oppdatert, ...innhold };
  });
}

export async function opprettTabell(
  prisma: PrismaClient,
  eiendomId: number,
  innhold: TabellInnhold
): Promise<{ id: number; versjon: number }> {
  const rad = await prisma.tabell.create({
    data: {
      eiendomId,
      navn: innhold.navn,
      kolonner: JSON.stringify(innhold.kolonner),
      rader: JSON.stringify(innhold.rader),
      avkrysning: innhold.avkrysning,
    },
    select: { id: true, versjon: true },
  });
  return rad;
}

// Lagrer hele listen. `forventetVersjon` er versjonen klienten lastet; hvis noen
// andre har lagret i mellomtiden avvises lagringen i stedet for å overskrive.
export async function oppdaterTabell(
  prisma: PrismaClient,
  id: number,
  forventetVersjon: number,
  innhold: TabellInnhold
): Promise<{ versjon: number }> {
  if (!Number.isInteger(id) || id <= 0 || !Number.isInteger(forventetVersjon)) {
    throw new Error(TABELL_FEIL);
  }

  const resultat = await prisma.tabell.updateMany({
    where: { id, versjon: forventetVersjon },
    data: {
      navn: innhold.navn,
      kolonner: JSON.stringify(innhold.kolonner),
      rader: JSON.stringify(innhold.rader),
      avkrysning: innhold.avkrysning,
      versjon: forventetVersjon + 1,
    },
  });

  if (resultat.count === 0) {
    const finnes = await prisma.tabell.count({ where: { id } });
    throw new Error(finnes > 0 ? TABELL_KONFLIKT : TABELL_FEIL);
  }

  return { versjon: forventetVersjon + 1 };
}

export async function slettTabell(prisma: PrismaClient, id: number): Promise<void> {
  if (!Number.isInteger(id) || id <= 0) throw new Error(TABELL_FEIL);

  const resultat = await prisma.tabell.deleteMany({ where: { id } });
  if (resultat.count === 0) throw new Error(TABELL_FEIL);
}
