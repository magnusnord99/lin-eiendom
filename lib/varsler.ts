import type { PrismaClient } from "@/app/generated/prisma/client";

// Varslene i bjella i menyen. Hver bruker får sine egne rader, så «lest» gjelder per person.
// Ingen får varsel om noe de gjorde selv.

export type VarselType = "oppgave_tildelt" | "oppgave_ferdig" | "nevnt" | "henvendelse";

export type NyttVarsel = { type: VarselType; tittel: string; tekst?: string | null; lenke?: string | null };

export type VarselVisning = {
  id: number;
  type: string;
  tittel: string;
  tekst: string | null;
  lenke: string | null;
  lest: boolean;
  // ISO-tidspunkt.
  opprettet: string;
};

export const VARSLER_I_LISTEN = 30;
const MAKS_TEKST = 200;

function kort(tekst: string | null | undefined): string | null {
  if (!tekst) return null;
  const ren = tekst.replace(/\s+/g, " ").trim();
  return ren.length > MAKS_TEKST ? `${ren.slice(0, MAKS_TEKST - 1)}…` : ren || null;
}

// Lager samme varsel for hver mottaker, unntatt den som utløste det.
export async function opprettVarsler(
  prisma: PrismaClient,
  mottakere: Iterable<number>,
  varsel: NyttVarsel,
  aktorId: number | null = null,
  naa: Date = new Date()
): Promise<number> {
  const unike = [...new Set(mottakere)].filter((id) => Number.isInteger(id) && id > 0 && id !== aktorId);
  if (unike.length === 0) return 0;
  const { count } = await prisma.varsel.createMany({
    data: unike.map((brukerId) => ({
      brukerId,
      type: varsel.type,
      tittel: varsel.tittel.length > 150 ? `${varsel.tittel.slice(0, 149)}…` : varsel.tittel,
      tekst: kort(varsel.tekst),
      lenke: varsel.lenke ?? null,
      opprettet: naa,
    })),
  });
  return count;
}

// Varsler skal aldri stoppe det brukeren holder på med.
export async function varsleTrygt(hva: string, fn: () => Promise<unknown>): Promise<void> {
  try {
    await fn();
  } catch (err) {
    console.error(`Kunne ikke lage varsel (${hva}):`, err);
  }
}

export async function hentVarsler(prisma: PrismaClient, brukerId: number, antall = VARSLER_I_LISTEN): Promise<VarselVisning[]> {
  const rader = await prisma.varsel.findMany({
    where: { brukerId },
    orderBy: { id: "desc" },
    take: Math.min(Math.max(antall, 1), 100),
  });
  return rader.map((r) => ({
    id: r.id,
    type: r.type,
    tittel: r.tittel,
    tekst: r.tekst,
    lenke: r.lenke,
    lest: r.lest,
    opprettet: r.opprettet.toISOString(),
  }));
}

export function tellUlesteVarsler(prisma: PrismaClient, brukerId: number): Promise<number> {
  return prisma.varsel.count({ where: { brukerId, lest: false } });
}

// Uten `id` merkes alle brukerens varsler som lest. Andres varsler røres aldri.
export async function merkVarslerLest(prisma: PrismaClient, brukerId: number, id?: number): Promise<void> {
  await prisma.varsel.updateMany({ where: { brukerId, lest: false, ...(id != null ? { id } : {}) }, data: { lest: true } });
}

// Fjerner varsler eldre enn `dager`, så tabellen ikke vokser for alltid.
export async function ryddGamleVarsler(prisma: PrismaClient, dager = 90, naa: Date = new Date()): Promise<void> {
  await prisma.varsel.deleteMany({ where: { opprettet: { lt: new Date(naa.getTime() - dager * 86_400_000) } } });
}

// ---- Oppgaver ----

export type OppgaveTilstand = { id: number; tittel: string; eiendomId: number; eiendom: string; status: string; ansvarlige: number[] };

// Det varslene trenger å vite om en oppgave før og etter en endring.
export async function lesOppgaveTilstand(prisma: PrismaClient, oppgaveId: number): Promise<OppgaveTilstand | null> {
  if (!Number.isInteger(oppgaveId) || oppgaveId <= 0) return null;
  const o = await prisma.oppgave.findUnique({
    where: { id: oppgaveId },
    select: { id: true, tittel: true, eiendomId: true, status: true, eiendom: { select: { tittel: true } }, ansvarlige: { select: { brukerId: true } } },
  });
  return o && { id: o.id, tittel: o.tittel, eiendomId: o.eiendomId, eiendom: o.eiendom.tittel, status: o.status, ansvarlige: o.ansvarlige.map((a) => a.brukerId) };
}

export function oppgaveLenke(oppgave: { id: number; eiendomId: number }): string {
  return `/admin/boliger/${oppgave.eiendomId}/oppgaver?oppgave=${oppgave.id}`;
}

async function aktorNavn(prisma: PrismaClient, aktorId: number | null): Promise<string> {
  if (aktorId == null) return "Noen";
  const bruker = await prisma.adminUser.findUnique({ where: { id: aktorId }, select: { navn: true } });
  return bruker?.navn ?? "Noen";
}

// Sammenligner oppgaven før og etter, og varsler nye ansvarlige og (når den ble ferdig)
// de som var ansvarlige. `for` er null for en ny oppgave.
export async function varsleOmOppgaveendring(
  prisma: PrismaClient,
  forTilstand: OppgaveTilstand | null,
  etter: OppgaveTilstand | null,
  aktorId: number | null,
  naa: Date = new Date()
): Promise<void> {
  if (!etter) return;
  const lenke = oppgaveLenke(etter);
  const tidligere = new Set(forTilstand?.ansvarlige ?? []);
  const nye = etter.ansvarlige.filter((id) => !tidligere.has(id) && id !== aktorId);
  const bleFerdig = etter.status === "ferdig" && forTilstand != null && forTilstand.status !== "ferdig";
  if (nye.length === 0 && !bleFerdig) return;

  const navn = await aktorNavn(prisma, aktorId);
  if (nye.length > 0) {
    await opprettVarsler(prisma, nye, { type: "oppgave_tildelt", tittel: `${navn} ga deg oppgaven «${etter.tittel}»`, tekst: etter.eiendom, lenke }, aktorId, naa);
  }
  if (bleFerdig) {
    // De som nettopp ble lagt til har allerede fått et varsel om oppgaven.
    const mottakere = etter.ansvarlige.filter((id) => !nye.includes(id));
    await opprettVarsler(prisma, mottakere, { type: "oppgave_ferdig", tittel: `${navn} markerte «${etter.tittel}» som ferdig`, tekst: etter.eiendom, lenke }, aktorId, naa);
  }
}

// Kjører `endring` og varsler om det den endret på oppgaven. Varselet feiler aldri endringen.
export async function medOppgavevarsler<T>(
  prisma: PrismaClient,
  oppgaveId: number | null,
  aktorId: number | null,
  endring: () => Promise<T>,
  // For nye oppgaver: hvordan id-en hentes ut av resultatet.
  nyId?: (resultat: T) => number
): Promise<T> {
  const forTilstand = oppgaveId != null ? await lesOppgaveTilstand(prisma, oppgaveId).catch(() => null) : null;
  const resultat = await endring();
  const id = oppgaveId ?? (nyId ? nyId(resultat) : null);
  if (id != null) {
    await varsleTrygt("oppgave", async () => varsleOmOppgaveendring(prisma, forTilstand, await lesOppgaveTilstand(prisma, id), aktorId));
  }
  return resultat;
}

// ---- Chat ----

// Fornavnene som står med @ i teksten, i små bokstaver. «@alle» betyr alle.
export function finnNevninger(tekst: string): string[] {
  const treff = tekst.matchAll(/(?:^|[^\p{L}\p{N}_@])@([\p{L}][\p{L}\p{N}-]*)/gu);
  return [...new Set([...treff].map((t) => t[1].toLocaleLowerCase("nb")))];
}

function fornavn(navn: string): string {
  return navn.trim().split(/\s+/)[0]?.toLocaleLowerCase("nb") ?? "";
}

// Varsler brukerne som er nevnt med @fornavn i en melding. I direktesamtaler er det
// bare den andre som kan nevnes, så ingen får varsel om en samtale de ikke ser.
export async function varsleOmNevninger(
  prisma: PrismaClient,
  melding: { samtaleId: number; tekst: string; avsenderId: number },
  naa: Date = new Date()
): Promise<void> {
  const nevnt = finnNevninger(melding.tekst);
  if (nevnt.length === 0) return;

  const samtale = await prisma.samtale.findUnique({
    where: { id: melding.samtaleId },
    select: {
      type: true,
      eiendomId: true,
      oppgaveId: true,
      eiendom: { select: { tittel: true } },
      oppgave: { select: { tittel: true } },
      deltakere: { select: { brukerId: true } },
    },
  });
  if (!samtale) return;

  const brukere = await prisma.adminUser.findMany({ select: { id: true, navn: true } });
  const avsender = brukere.find((b) => b.id === melding.avsenderId)?.navn ?? "Noen";
  const alle = nevnt.includes("alle");
  let mottakere = brukere.filter((b) => alle || nevnt.includes(fornavn(b.navn)) || nevnt.includes(b.navn.toLocaleLowerCase("nb").replace(/\s+/g, ""))).map((b) => b.id);

  let hvor: string;
  let lenke: string;
  if (samtale.type === "prosjekt" && samtale.eiendomId != null) {
    hvor = samtale.eiendom?.tittel ?? "prosjektet";
    lenke = `/admin/chat?prosjekt=${samtale.eiendomId}`;
  } else if (samtale.type === "oppgave" && samtale.oppgaveId != null) {
    hvor = samtale.oppgave?.tittel ?? "en oppgave";
    lenke = `/admin/chat?oppgave=${samtale.oppgaveId}`;
  } else {
    const med = new Set(samtale.deltakere.map((d) => d.brukerId));
    mottakere = mottakere.filter((id) => med.has(id));
    hvor = "en direktemelding";
    lenke = `/admin/chat?bruker=${melding.avsenderId}`;
  }

  await opprettVarsler(prisma, mottakere, { type: "nevnt", tittel: `${avsender} nevnte deg i ${hvor}`, tekst: melding.tekst, lenke }, melding.avsenderId, naa);
}

// ---- Henvendelser fra nettsiden ----

export async function varsleOmHenvendelse(prisma: PrismaClient, henvendelse: { navn: string; melding: string; adresse?: string | null }): Promise<void> {
  const brukere = await prisma.adminUser.findMany({ select: { id: true } });
  await opprettVarsler(prisma, brukere.map((b) => b.id), {
    type: "henvendelse",
    tittel: `Ny henvendelse fra ${henvendelse.navn}`,
    // Meldingen fra «Selg til oss» har adressen i seg allerede.
    tekst: henvendelse.adresse && !henvendelse.melding.includes(henvendelse.adresse) ? `${henvendelse.adresse}: ${henvendelse.melding}` : henvendelse.melding,
    lenke: "/admin/henvendelser",
  });
}
