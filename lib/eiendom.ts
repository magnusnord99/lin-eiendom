import type { PrismaClient, Prisma } from "@/app/generated/prisma/client";
import { OFFENTLIG_SYNLIGE_STATUSER } from "@/lib/eiendom-status";

// Eksplisitt projeksjon for alt som eksponeres offentlig. Interne felt
// (kjopesum, kjopsdato, finansiering, estimerte verdier, aktiv, oppdatert)
// er bevisst utelatt.
export const OFFENTLIG_BOLIG_FELTER = {
  id: true,
  tittel: true,
  adresse: true,
  by: true,
  pris: true,
  type: true,
  storrelse: true,
  rom: true,
  bad: true,
  beskrivelse: true,
  bilder: true,
  lat: true,
  lng: true,
  status: true,
  opprettet: true,
} satisfies Prisma.BoligSelect;

export type OffentligBolig = Prisma.BoligGetPayload<{ select: typeof OFFENTLIG_BOLIG_FELTER }>;

// Allowlist for hva API-rutene lar en klient skrive til en Bolig. Alle skalare
// kolonner unntatt id/opprettet/oppdatert (server-styrte); ingen relasjonsfelt.
// Dette hindrer at en nøstet Prisma-skriveoperasjon (f.eks. et forsøk på å
// slette eller flytte relaterte rader via en nøstet `update`) kan smugles
// gjennom disse endepunktene.
export const SKRIVBARE_BOLIG_SKALARFELTER = [
  "tittel", "adresse", "by", "pris", "type", "storrelse", "rom", "bad",
  "beskrivelse", "bilder", "lat", "lng", "aktiv", "status",
  "kjopesum", "kjopsdato", "finansiering", "estimertVerdiNa", "estimertVerdiEtterOppussing",
  "salgssum", "kjopsomkostninger", "salgskostnad", "salgsdato", "budsjettRamme", "estimerteTimer", "prosjektStart", "planlagtFerdig",
] as const;

export function plukkSkrivbareBoligFelter(input: Record<string, unknown>): Record<string, unknown> {
  const resultat: Record<string, unknown> = {};
  for (const felt of SKRIVBARE_BOLIG_SKALARFELTER) {
    if (felt in input) resultat[felt] = input[felt];
  }
  return resultat;
}

const PENGEFELT_FEILMELDINGER: Record<string, string> = {
  kjopesum: "Ugyldig kjøpesum.",
  salgssum: "Ugyldig salgssum.",
  kjopsomkostninger: "Ugyldige kjøpsomkostninger.",
  salgskostnad: "Ugyldig salgskostnad.",
  estimertVerdiEtterOppussing: "Ugyldig forventet salgspris.",
  budsjettRamme: "Ugyldig kostnadsramme.",
  estimerteTimer: "Ugyldig antall estimerte timer.",
};

const HELTALLSFELT = ["kjopesum", "salgssum", "kjopsomkostninger", "salgskostnad", "estimertVerdiEtterOppussing", "budsjettRamme", "estimerteTimer"] as const;
const DATOFELT = ["kjopsdato", "salgsdato", "prosjektStart", "planlagtFerdig"] as const;

// Gjør om datofeltene fra skjemaets "åååå-mm-dd" til Date (UTC-midnatt, som alle
// andre datoer i systemet). Endrer `data` på stedet. Returnerer en feilmelding
// hvis en dato er ugyldig eller prosjektperioden er baklengs.
export function normaliserBoligDatoer(data: Record<string, unknown>): string | null {
  for (const felt of DATOFELT) {
    if (!(felt in data)) continue;
    const verdi = data[felt];
    if (verdi === null || verdi === "") {
      data[felt] = null;
      continue;
    }
    if (typeof verdi !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(verdi)) return "Ugyldig dato.";
    const dato = new Date(`${verdi}T00:00:00.000Z`);
    if (Number.isNaN(dato.getTime()) || dato.toISOString().slice(0, 10) !== verdi) return "Ugyldig dato.";
    data[felt] = dato;
  }

  const start = data.prosjektStart;
  const ferdig = data.planlagtFerdig;
  if (start instanceof Date && ferdig instanceof Date && ferdig.getTime() <= start.getTime()) {
    return "Planlagt ferdig-dato må være etter prosjektstart.";
  }
  return null;
}

// Validerer de pengefeltene på Bolig som ikke kan tillate korrupte verdier
// (f.eks. flyttall eller overløp) å nå databasen. Et syntaktisk gyldig
// heltall innenfor grensene godtas uansett hvordan verdien ble produsert —
// denne funksjonen kan ikke oppdage *hvordan* et tall ble regnet ut, bare om
// det endelige resultatet er et gyldig heltall i riktig område.
export function validerBoligPengefelt(data: Record<string, unknown>): string | null {
  for (const felt of HELTALLSFELT) {
    if (!(felt in data)) continue;
    const verdi = data[felt];
    if (verdi === null) continue;

    if (
      typeof verdi !== "number" ||
      !Number.isInteger(verdi) ||
      verdi < 0 ||
      verdi > 2_147_483_647
    ) {
      return PENGEFELT_FEILMELDINGER[felt];
    }
  }

  return null;
}

export async function hentOffentligSynligeBoliger(
  prisma: PrismaClient,
  opts?: { type?: string; by?: string; take?: number }
): Promise<OffentligBolig[]> {
  return prisma.bolig.findMany({
    where: {
      status: { in: OFFENTLIG_SYNLIGE_STATUSER },
      ...(opts?.type ? { type: opts.type } : {}),
      ...(opts?.by ? { by: { contains: opts.by } } : {}),
    },
    select: OFFENTLIG_BOLIG_FELTER,
    orderBy: { opprettet: "desc" },
    take: opts?.take,
  });
}

export async function hentOffentligSynligBolig(
  prisma: PrismaClient,
  id: number,
  type?: string
): Promise<OffentligBolig | null> {
  if (!Number.isInteger(id)) {
    return null;
  }

  return prisma.bolig.findFirst({
    where: {
      id,
      status: { in: OFFENTLIG_SYNLIGE_STATUSER },
      ...(type ? { type } : {}),
    },
    select: OFFENTLIG_BOLIG_FELTER,
  });
}
