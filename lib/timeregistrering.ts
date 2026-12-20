import type { PrismaClient, Timeregistrering } from "@/app/generated/prisma/client";

export const TIMEREGISTRERING_EIER_FEIL =
  "Fant ikke registrering, eller du har ikke tilgang til å slette den.";

export async function opprettTimeregistrering(
  prisma: PrismaClient,
  input: { delprosjektId: number; brukerId: number; dato: Date; antallTimer: number; beskrivelse?: string }
): Promise<Timeregistrering> {
  return prisma.timeregistrering.create({
    data: {
      delprosjektId: input.delprosjektId,
      brukerId: input.brukerId,
      dato: input.dato,
      antallTimer: input.antallTimer,
      beskrivelse: input.beskrivelse,
    },
  });
}

export async function hentTimerForEiendom(
  prisma: PrismaClient,
  eiendomId: number
): Promise<
  Array<{
    id: number;
    dato: Date;
    antallTimer: number;
    beskrivelse: string | null;
    delprosjektId: number;
    delprosjektNavn: string;
    brukerId: number;
    brukerNavn: string;
  }>
> {
  const rader = await prisma.timeregistrering.findMany({
    where: { delprosjekt: { eiendomId } },
    include: { delprosjekt: true, bruker: true },
    orderBy: [{ dato: "desc" }, { id: "desc" }],
  });

  return rader.map((rad) => ({
    id: rad.id,
    dato: rad.dato,
    antallTimer: rad.antallTimer,
    beskrivelse: rad.beskrivelse,
    delprosjektId: rad.delprosjektId,
    delprosjektNavn: rad.delprosjekt.navn,
    brukerId: rad.brukerId,
    brukerNavn: rad.bruker.navn,
  }));
}

export async function slettTimeregistrering(prisma: PrismaClient, id: number, brukerId: number): Promise<void> {
  if (!Number.isInteger(id) || id <= 0) {
    throw new Error(TIMEREGISTRERING_EIER_FEIL);
  }

  const resultat = await prisma.timeregistrering.deleteMany({ where: { id, brukerId } });

  if (resultat.count === 0) {
    throw new Error(TIMEREGISTRERING_EIER_FEIL);
  }
}

export const TIMEREGISTRERING_ENDRE_FEIL = "Fant ikke registrering, eller du har ikke tilgang til å endre den.";
export const TIMEREGISTRERING_PROSJEKT_FEIL = "Fant ikke prosjektet.";

// Endrer en føring brukeren selv har gjort. Klokkeslettene fra stempleklokken
// står urørt: de viser når man var klokket inn, også om timene er justert etterpå.
export async function endreTimeregistrering(
  prisma: PrismaClient,
  id: number,
  brukerId: number,
  endring: { dato: Date; antallTimer: number; beskrivelse: string | null; delprosjektId?: number }
): Promise<void> {
  if (!Number.isInteger(id) || id <= 0) throw new Error(TIMEREGISTRERING_ENDRE_FEIL);
  if (endring.delprosjektId !== undefined) {
    const finnes = Number.isInteger(endring.delprosjektId)
      ? await prisma.delprosjekt.findUnique({ where: { id: endring.delprosjektId }, select: { id: true } })
      : null;
    if (!finnes) throw new Error(TIMEREGISTRERING_PROSJEKT_FEIL);
  }
  const resultat = await prisma.timeregistrering.updateMany({
    where: { id, brukerId },
    data: {
      dato: endring.dato,
      antallTimer: endring.antallTimer,
      beskrivelse: endring.beskrivelse,
      ...(endring.delprosjektId !== undefined ? { delprosjektId: endring.delprosjektId } : {}),
    },
  });
  if (resultat.count === 0) throw new Error(TIMEREGISTRERING_ENDRE_FEIL);
}

// ---------- Enkel timeføring ----------
// Delt av «Før timer»-siden og MCP-verktøyet: samme validering, samme forslag til
// hus og prosjekt (det du førte på sist), og oppslag på navn i stedet for id.

export const MAKS_TIMER_PER_FORING = 24;
export const UGYLDIG_DATO = "Ugyldig dato.";
export const UGYLDIG_ANTALL_TIMER = "Antall timer må være mer enn 0 og høyst 24.";

// åååå-mm-dd til UTC-midnatt, eller null når datoen ikke finnes i kalenderen.
export function tolkKalenderdato(iso: unknown): Date | null {
  if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const dato = new Date(`${iso}T00:00:00.000Z`);
  return !Number.isNaN(dato.getTime()) && dato.toISOString().slice(0, 10) === iso ? dato : null;
}

// Norsk feilmelding, eller null når føringen er gyldig.
export function validerTimeforing(input: { dato: unknown; antallTimer: unknown; beskrivelse?: unknown }): string | null {
  if (tolkKalenderdato(input.dato) == null) return UGYLDIG_DATO;
  if (
    typeof input.antallTimer !== "number" ||
    !Number.isFinite(input.antallTimer) ||
    input.antallTimer <= 0 ||
    input.antallTimer > MAKS_TIMER_PER_FORING
  ) {
    return UGYLDIG_ANTALL_TIMER;
  }
  if (input.beskrivelse != null && (typeof input.beskrivelse !== "string" || input.beskrivelse.length > 500)) {
    return "Beskrivelsen er for lang.";
  }
  return null;
}

export type TimeforingEiendom = { id: number; tittel: string; delprosjekter: Array<{ id: number; navn: string }> };

export type MinTimeforing = {
  id: number;
  dato: string;
  antallTimer: number;
  beskrivelse: string | null;
  delprosjektId: number;
  delprosjektNavn: string;
  eiendomId: number;
  eiendomTittel: string;
  // Klokkeslett for inn og ut når timene er ført med klokken.
  klokketInn?: string | null;
  klokketUt?: string | null;
};

export type TimeforingGrunnlag = {
  // Hus med minst ett delprosjekt. Huset og prosjektene du bruker mest står først.
  eiendommer: TimeforingEiendom[];
  // Det du førte sist (sist lagt inn, ikke seneste dato), nyeste først.
  mine: MinTimeforing[];
  timerDenneUken: number;
};

// Mandag i uken `iDag` (UTC-midnatt) ligger i.
function mandagIUken(iDag: Date): Date {
  const dagerSidenMandag = (iDag.getUTCDay() + 6) % 7;
  return new Date(iDag.getTime() - dagerSidenMandag * 86_400_000);
}

export async function hentTimeforingGrunnlag(
  prisma: PrismaClient,
  brukerId: number,
  iDag: Date,
  antallSiste = 8
): Promise<TimeforingGrunnlag> {
  const [eiendommer, mineRader] = await Promise.all([
    prisma.bolig.findMany({
      where: { delprosjekter: { some: {} } },
      select: { id: true, tittel: true, delprosjekter: { select: { id: true, navn: true }, orderBy: { id: "asc" } } },
      orderBy: { tittel: "asc" },
    }),
    prisma.timeregistrering.findMany({
      where: { brukerId },
      select: {
        id: true,
        dato: true,
        antallTimer: true,
        beskrivelse: true,
        klokketInn: true,
        klokketUt: true,
        delprosjektId: true,
        delprosjekt: { select: { navn: true, eiendomId: true, eiendom: { select: { tittel: true } } } },
      },
      orderBy: { id: "desc" },
    }),
  ]);

  // Vekt etter hvor nylig: de 30 siste føringene teller, den nyeste mest.
  const prosjektVekt = new Map<number, number>();
  const husVekt = new Map<number, number>();
  mineRader.slice(0, 30).forEach((rad, indeks) => {
    const vekt = 30 - indeks;
    prosjektVekt.set(rad.delprosjektId, (prosjektVekt.get(rad.delprosjektId) ?? 0) + vekt);
    husVekt.set(rad.delprosjekt.eiendomId, (husVekt.get(rad.delprosjekt.eiendomId) ?? 0) + vekt);
  });
  const sorterte = eiendommer
    .map((eiendom) => ({
      ...eiendom,
      delprosjekter: [...eiendom.delprosjekter].sort(
        (a, b) => (prosjektVekt.get(b.id) ?? 0) - (prosjektVekt.get(a.id) ?? 0) || a.id - b.id
      ),
    }))
    .sort((a, b) => (husVekt.get(b.id) ?? 0) - (husVekt.get(a.id) ?? 0) || a.tittel.localeCompare(b.tittel, "nb-NO"));

  const mandag = mandagIUken(iDag).getTime();
  const sondag = mandag + 7 * 86_400_000;

  return {
    eiendommer: sorterte,
    mine: mineRader.slice(0, antallSiste).map((rad) => ({
      id: rad.id,
      dato: rad.dato.toISOString().slice(0, 10),
      antallTimer: rad.antallTimer,
      beskrivelse: rad.beskrivelse,
      delprosjektId: rad.delprosjektId,
      delprosjektNavn: rad.delprosjekt.navn,
      eiendomId: rad.delprosjekt.eiendomId,
      eiendomTittel: rad.delprosjekt.eiendom.tittel,
      klokketInn: rad.klokketInn?.toISOString() ?? null,
      klokketUt: rad.klokketUt?.toISOString() ?? null,
    })),
    timerDenneUken: mineRader
      .filter((rad) => rad.dato.getTime() >= mandag && rad.dato.getTime() < sondag)
      .reduce((sum, rad) => sum + rad.antallTimer, 0),
  };
}

const navnNokkel = (navn: string) => navn.trim().toLocaleLowerCase("nb-NO");

// Treff på navn: helt likt navn vinner, ellers alle der navnet og søket overlapper
// («badet» treffer «Bad», «kjøk» treffer «Kjøkken»). Et tall treffer id-en.
export function finnVedNavn<T extends { id: number }>(kandidater: T[], sok: string, navn: (kandidat: T) => string): T[] {
  const nokkel = navnNokkel(sok);
  if (!nokkel) return [];
  if (/^\d+$/.test(nokkel)) {
    const medId = kandidater.filter((k) => k.id === Number(nokkel));
    if (medId.length > 0) return medId;
  }
  const like = kandidater.filter((k) => navnNokkel(navn(k)) === nokkel);
  if (like.length > 0) return like;
  return kandidater.filter((k) => {
    const kandidat = navnNokkel(navn(k));
    return kandidat.includes(nokkel) || nokkel.includes(kandidat);
  });
}

export type TimeforingMaal =
  | { ok: true; eiendom: TimeforingEiendom; delprosjekt: { id: number; navn: string } }
  | { ok: false; feilmelding: string };

// Finner hus og prosjekt ut fra navn. Det som ikke er oppgitt hentes fra forrige
// føring. Er noe tvetydig, gjettes det ikke: feilmeldingen lister valgene.
export function losTimeforingMaal(grunnlag: TimeforingGrunnlag, onske: { hus?: string | null; prosjekt?: string | null }): TimeforingMaal {
  const { eiendommer } = grunnlag;
  if (eiendommer.length === 0) {
    return { ok: false, feilmelding: "Ingen hus har delprosjekter ennå. Opprett et delprosjekt under Budsjett først." };
  }
  const sist = grunnlag.mine[0] ?? null;
  const hus = onske.hus?.trim() || null;
  const prosjekt = onske.prosjekt?.trim() || null;
  const husliste = eiendommer.map((e) => e.tittel).join(", ");

  let eiendom: TimeforingEiendom | null = null;
  if (hus) {
    const treff = finnVedNavn(eiendommer, hus, (e) => e.tittel);
    if (treff.length !== 1) {
      return { ok: false, feilmelding: `${treff.length === 0 ? `Fant ikke huset «${hus}».` : `«${hus}» passer på flere hus.`} Velg blant: ${husliste}.` };
    }
    eiendom = treff[0];
  } else if (prosjekt) {
    const medTreff = eiendommer.filter((e) => finnVedNavn(e.delprosjekter, prosjekt, (d) => d.navn).length > 0);
    eiendom =
      medTreff.length === 1
        ? medTreff[0]
        : medTreff.find((e) => e.id === sist?.eiendomId) ?? (eiendommer.length === 1 ? eiendommer[0] : null);
    if (!eiendom) {
      return {
        ok: false,
        feilmelding:
          medTreff.length === 0
            ? `Fant ikke prosjektet «${prosjekt}» på noe hus. Oppgi hus (${husliste}).`
            : `Prosjektet «${prosjekt}» finnes på flere hus (${medTreff.map((e) => e.tittel).join(", ")}). Oppgi hvilket hus.`,
      };
    }
  } else {
    eiendom = eiendommer.find((e) => e.id === sist?.eiendomId) ?? (eiendommer.length === 1 ? eiendommer[0] : null);
    if (!eiendom) return { ok: false, feilmelding: `Oppgi hus og prosjekt. Hus: ${husliste}.` };
  }

  const prosjektliste = eiendom.delprosjekter.map((d) => d.navn).join(", ");
  if (!prosjekt) {
    const forrige = eiendom.delprosjekter.find((d) => d.id === sist?.delprosjektId);
    if (forrige) return { ok: true, eiendom, delprosjekt: forrige };
    return { ok: false, feilmelding: `Oppgi hvilket prosjekt på ${eiendom.tittel} timene gjelder: ${prosjektliste}.` };
  }
  const treff = finnVedNavn(eiendom.delprosjekter, prosjekt, (d) => d.navn);
  if (treff.length === 1) return { ok: true, eiendom, delprosjekt: treff[0] };
  return {
    ok: false,
    feilmelding:
      treff.length === 0
        ? `Fant ikke prosjektet «${prosjekt}» på ${eiendom.tittel}. Velg blant: ${prosjektliste}.`
        : `«${prosjekt}» passer på flere prosjekter på ${eiendom.tittel}: ${treff.map((d) => d.navn).join(", ")}. Velg ett.`,
  };
}
