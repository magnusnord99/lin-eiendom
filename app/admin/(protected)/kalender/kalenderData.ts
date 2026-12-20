import type { PrismaClient } from "@/app/generated/prisma/client";
import { hentTilgjengelighetForPeriode, tellLedigePerDag } from "@/lib/tilgjengelighet";
import { hentArbeidshendelserForPeriode } from "@/lib/arbeidshendelse";
import type { ArbeidshendelseRad, TilgjengelighetRad } from "./kalenderTyper";
import { manedsRutenett } from "./kalenderOppgaver";

// Dagens dato i Oslo (åååå-mm-dd).
export function dagensDatoOslo(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Oslo" }).format(new Date());
}

// En regex alene godtar 2026-13-01 og 2026-02-31. En tur gjennom `Date` flytter slike
// til en annen dato, så bare ekte datoer kommer uendret tilbake.
function erGyldigDatoStreng(verdi: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(verdi)) return false;
  const dato = new Date(`${verdi}T00:00:00.000Z`);
  return !Number.isNaN(dato.getTime()) && dato.toISOString().slice(0, 10) === verdi;
}

// `?dato=` fra adressen. Mangler den, er den gjentatt eller ugyldig, brukes dagen i dag.
export function ankerFraSok(verdi: string | string[] | undefined): string {
  return typeof verdi === "string" && erGyldigDatoStreng(verdi) ? verdi : dagensDatoOslo();
}

export type KalenderGrunnlag = {
  gridDatoer: string[];
  tilgjengelighet: TilgjengelighetRad[];
  arbeidshendelser: ArbeidshendelseRad[];
  ledigTelling: Record<string, number>;
};

// Datoene lagres som UTC-midnatt, så de første ti tegnene er riktig dag.
const tilDatoNokkel = (dato: Date) => dato.toISOString().slice(0, 10);
const DAG_MS = 86_400_000;

// Alt kalenderen trenger for måneden rundt `anker`, bortsett fra oppgavene.
export async function hentKalenderGrunnlag(prisma: PrismaClient, anker: string): Promise<KalenderGrunnlag> {
  const gridDatoer = manedsRutenett(anker);
  const forsteDag = gridDatoer[0];
  const sisteDag = gridDatoer[gridDatoer.length - 1];
  const gridStart = new Date(`${forsteDag}T00:00:00.000Z`);
  const gridSlutt = new Date(`${sisteDag}T00:00:00.000Z`);

  const [tilgjengelighetRader, arbeidshendelseRader] = await Promise.all([
    // Én dag ekstra på hver side: da ser kalenderen om en markering fortsetter utenfor
    // de viste ukene, og gir ikke et håndtak der stripen egentlig ikke slutter.
    hentTilgjengelighetForPeriode(prisma, new Date(gridStart.getTime() - DAG_MS), new Date(gridSlutt.getTime() + DAG_MS)),
    hentArbeidshendelserForPeriode(prisma, gridStart, gridSlutt),
  ]);

  const tilgjengelighet = tilgjengelighetRader.map((rad) => ({
    id: rad.id,
    brukerId: rad.brukerId,
    brukerNavn: rad.brukerNavn,
    dato: tilDatoNokkel(rad.dato),
    status: rad.status,
    fraKl: rad.fraKl,
    tilKl: rad.tilKl,
  }));
  const arbeidshendelser = arbeidshendelseRader.map((rad) => ({
    id: rad.id,
    eiendomId: rad.eiendomId,
    eiendomTittel: rad.eiendomTittel,
    tittel: rad.tittel,
    beskrivelse: rad.beskrivelse,
    dato: tilDatoNokkel(rad.dato),
    fraKl: rad.fraKl,
    tilKl: rad.tilKl,
  }));
  const ledigTelling = tellLedigePerDag(
    tilgjengelighet.filter((rad) => rad.dato >= forsteDag && rad.dato <= sisteDag).map((rad) => ({ dato: rad.dato, status: rad.status }))
  );
  return { gridDatoer, tilgjengelighet, arbeidshendelser, ledigTelling };
}
