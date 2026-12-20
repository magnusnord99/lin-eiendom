import type { PrismaClient } from "@/app/generated/prisma/client";

// Chat mellom brukerne av admin. Tre slags samtaler:
//  - "prosjekt": hovedtråden på en eiendom, åpen for alle innloggede
//  - "oppgave": tråden på én oppgave, åpen for alle innloggede
//  - "direkte": mellom to brukere, bare de to slipper inn
// Samtalen opprettes første gang noen åpner den.

export const SAMTALE_FEIL = "Fant ikke samtalen.";
export const MOTTAKER_FEIL = "Fant ikke brukeren.";
export const EGEN_SAMTALE_FEIL = "Du kan ikke sende direktemelding til deg selv.";
export const TOM_MELDING_FEIL = "Skriv en melding.";
export const LANG_MELDING_FEIL = "Meldingen er for lang.";
export const CHAT_BRUKERFEIL: readonly string[] = [SAMTALE_FEIL, MOTTAKER_FEIL, EGEN_SAMTALE_FEIL, TOM_MELDING_FEIL, LANG_MELDING_FEIL];

export const MAKS_MELDINGSLENGDE = 4000;
export const MELDINGER_PER_SIDE = 50;

export type SamtaleType = "prosjekt" | "oppgave" | "direkte";

// Det en samtale henger på. `brukerId` er den andre parten i en direktesamtale.
export type SamtaleMal =
  | { type: "prosjekt"; eiendomId: number }
  | { type: "oppgave"; oppgaveId: number }
  | { type: "direkte"; brukerId: number };

export type MeldingVisning = {
  id: number;
  tekst: string;
  // ISO-tidspunkt, så meldingen kan sendes rett til klienten.
  opprettet: string;
  // Null når brukeren som skrev den er slettet.
  avsender: { id: number; navn: string } | null;
};

const gyldigId = (id: unknown): id is number => typeof id === "number" && Number.isInteger(id) && id > 0;

// Returnerer en norsk feilmelding, eller null når teksten kan sendes.
export function validerMelding(tekst: unknown): string | null {
  if (typeof tekst !== "string" || !tekst.trim()) return TOM_MELDING_FEIL;
  if (tekst.trim().length > MAKS_MELDINGSLENGDE) return LANG_MELDING_FEIL;
  return null;
}

export function direkteNokkel(a: number, b: number): string {
  return a < b ? `${a}-${b}` : `${b}-${a}`;
}

// Finner samtalen, eller oppretter den om ingen har åpnet den før.
export async function finnEllerOpprettSamtale(prisma: PrismaClient, brukerId: number, mal: SamtaleMal): Promise<{ id: number }> {
  if (mal.type === "prosjekt") {
    if (!gyldigId(mal.eiendomId)) throw new Error(SAMTALE_FEIL);
    const eiendom = await prisma.bolig.findUnique({ where: { id: mal.eiendomId }, select: { id: true } });
    if (!eiendom) throw new Error(SAMTALE_FEIL);
    return prisma.samtale.upsert({
      where: { eiendomId: mal.eiendomId },
      create: { type: "prosjekt", eiendomId: mal.eiendomId },
      update: {},
      select: { id: true },
    });
  }

  if (mal.type === "oppgave") {
    if (!gyldigId(mal.oppgaveId)) throw new Error(SAMTALE_FEIL);
    const oppgave = await prisma.oppgave.findUnique({ where: { id: mal.oppgaveId }, select: { id: true } });
    if (!oppgave) throw new Error(SAMTALE_FEIL);
    return prisma.samtale.upsert({
      where: { oppgaveId: mal.oppgaveId },
      create: { type: "oppgave", oppgaveId: mal.oppgaveId },
      update: {},
      select: { id: true },
    });
  }

  if (!gyldigId(mal.brukerId)) throw new Error(MOTTAKER_FEIL);
  if (mal.brukerId === brukerId) throw new Error(EGEN_SAMTALE_FEIL);
  const annen = await prisma.adminUser.findUnique({ where: { id: mal.brukerId }, select: { id: true } });
  if (!annen) throw new Error(MOTTAKER_FEIL);
  const nokkel = direkteNokkel(brukerId, mal.brukerId);
  return prisma.samtale.upsert({
    where: { direkteNokkel: nokkel },
    create: {
      type: "direkte",
      direkteNokkel: nokkel,
      deltakere: { create: [{ brukerId }, { brukerId: mal.brukerId }] },
    },
    update: {},
    select: { id: true },
  });
}

// Kaster om samtalen ikke finnes eller brukeren ikke slipper inn. En direktesamtale
// man ikke er med i meldes som «finnes ikke», så ingen kan lete seg fram til andres.
async function krevTilgang(prisma: PrismaClient, samtaleId: number, brukerId: number): Promise<{ id: number; sisteMeldingId: number }> {
  if (!gyldigId(samtaleId) || !gyldigId(brukerId)) throw new Error(SAMTALE_FEIL);
  const samtale = await prisma.samtale.findUnique({
    where: { id: samtaleId },
    select: { id: true, type: true, sisteMeldingId: true, deltakere: { where: { brukerId }, select: { brukerId: true } } },
  });
  if (!samtale) throw new Error(SAMTALE_FEIL);
  if (samtale.type === "direkte" && samtale.deltakere.length === 0) throw new Error(SAMTALE_FEIL);
  return { id: samtale.id, sisteMeldingId: samtale.sisteMeldingId };
}

const meldingUtvalg = { id: true, tekst: true, opprettet: true, avsender: { select: { id: true, navn: true } } } as const;

function tilVisning(rad: { id: number; tekst: string; opprettet: Date; avsender: { id: number; navn: string } | null }): MeldingVisning {
  return { id: rad.id, tekst: rad.tekst, opprettet: rad.opprettet.toISOString(), avsender: rad.avsender };
}

// Lagrer meldingen og regner den som lest av avsenderen.
export async function sendMelding(
  prisma: PrismaClient,
  samtaleId: number,
  brukerId: number,
  tekst: string,
  naa: Date = new Date()
): Promise<MeldingVisning> {
  const feil = validerMelding(tekst);
  if (feil) throw new Error(feil);
  await krevTilgang(prisma, samtaleId, brukerId);

  return prisma.$transaction(async (tx) => {
    const melding = await tx.melding.create({
      data: { samtaleId, avsenderId: brukerId, tekst: tekst.trim(), opprettet: naa },
      select: meldingUtvalg,
    });
    await tx.samtale.update({ where: { id: samtaleId }, data: { sisteMeldingId: melding.id, sistAktivitet: naa } });
    await tx.samtaleDeltaker.upsert({
      where: { samtaleId_brukerId: { samtaleId, brukerId } },
      create: { samtaleId, brukerId, sistLestMeldingId: melding.id },
      update: { sistLestMeldingId: melding.id },
    });
    return tilVisning(melding);
  });
}

// Eldste først. Uten `etterId` og `forId` gis de nyeste meldingene. `etterId` gir
// det som er kommet siden (til oppdatering), `forId` gir siden før (til «vis eldre»).
export async function hentMeldinger(
  prisma: PrismaClient,
  samtaleId: number,
  brukerId: number,
  valg: { etterId?: number; forId?: number; antall?: number } = {}
): Promise<MeldingVisning[]> {
  await krevTilgang(prisma, samtaleId, brukerId);
  const antall = Math.min(Math.max(valg.antall ?? MELDINGER_PER_SIDE, 1), 200);

  if (valg.etterId != null) {
    const rader = await prisma.melding.findMany({
      where: { samtaleId, id: { gt: valg.etterId } },
      orderBy: { id: "asc" },
      take: antall,
      select: meldingUtvalg,
    });
    return rader.map(tilVisning);
  }

  const rader = await prisma.melding.findMany({
    where: { samtaleId, ...(valg.forId != null ? { id: { lt: valg.forId } } : {}) },
    orderBy: { id: "desc" },
    take: antall,
    select: meldingUtvalg,
  });
  return rader.reverse().map(tilVisning);
}

// Merker alt i samtalen som lest. Raden gjør også at brukeren følger en oppgavetråd.
export async function merkLest(prisma: PrismaClient, samtaleId: number, brukerId: number): Promise<void> {
  const samtale = await krevTilgang(prisma, samtaleId, brukerId);
  await prisma.samtaleDeltaker.upsert({
    where: { samtaleId_brukerId: { samtaleId, brukerId } },
    create: { samtaleId, brukerId, sistLestMeldingId: samtale.sisteMeldingId },
    update: { sistLestMeldingId: samtale.sisteMeldingId },
  });
}

export type ApnetSamtale = { samtaleId: number; meldinger: MeldingVisning[]; harEldre: boolean };

// Det et chatvindu trenger for å starte: samtalen (opprettet om nødvendig) og de
// nyeste meldingene, som samtidig merkes som lest. En tom tråd merkes ikke, så
// ingen begynner å følge en oppgavetråd bare ved å åpne oppgaven.
export async function apneSamtale(prisma: PrismaClient, brukerId: number, mal: SamtaleMal): Promise<ApnetSamtale> {
  const { id } = await finnEllerOpprettSamtale(prisma, brukerId, mal);
  const meldinger = await hentMeldinger(prisma, id, brukerId);
  if (meldinger.length > 0) await merkLest(prisma, id, brukerId);
  return { samtaleId: id, meldinger, harEldre: meldinger.length === MELDINGER_PER_SIDE };
}

// Uleste meldinger fra andre, per samtale. Prosjekttråder og egne direktesamtaler
// teller alltid. Oppgavetråder teller bare når brukeren er ansvarlig for oppgaven
// eller har vært inne i tråden, ellers ville alle fått varsel om alt.
async function ulestPerSamtale(prisma: PrismaClient, brukerId: number): Promise<Map<number, number>> {
  const samtaler = await prisma.samtale.findMany({
    where: { sisteMeldingId: { gt: 0 } },
    select: {
      id: true,
      type: true,
      sisteMeldingId: true,
      deltakere: { where: { brukerId }, select: { sistLestMeldingId: true } },
      oppgave: { select: { ansvarlige: { where: { brukerId }, select: { brukerId: true } } } },
    },
  });

  const kandidater = samtaler.flatMap((s) => {
    const deltaker = s.deltakere[0];
    const folger =
      s.type === "prosjekt" ||
      (s.type === "direkte" && deltaker != null) ||
      (s.type === "oppgave" && (deltaker != null || (s.oppgave?.ansvarlige.length ?? 0) > 0));
    const sistLest = deltaker?.sistLestMeldingId ?? 0;
    return folger && s.sisteMeldingId > sistLest ? [{ id: s.id, sistLest }] : [];
  });

  const antall = await Promise.all(
    kandidater.map((k) =>
      prisma.melding.count({ where: { samtaleId: k.id, id: { gt: k.sistLest }, NOT: { avsenderId: brukerId } } })
    )
  );
  const resultat = new Map<number, number>();
  kandidater.forEach((k, i) => {
    if (antall[i] > 0) resultat.set(k.id, antall[i]);
  });
  return resultat;
}

// Tallet på merket i menyen.
export async function tellUlesteMeldinger(prisma: PrismaClient, brukerId: number): Promise<number> {
  if (!gyldigId(brukerId)) return 0;
  const ulest = await ulestPerSamtale(prisma, brukerId);
  return [...ulest.values()].reduce((sum, n) => sum + n, 0);
}

export type SamtaleRad = {
  // Null til noen har åpnet samtalen.
  samtaleId: number | null;
  tittel: string;
  undertittel: string | null;
  ulest: number;
  sistAktivitet: string | null;
};

export type Samtaleoversikt = {
  prosjekter: Array<SamtaleRad & { eiendomId: number }>;
  direkte: Array<SamtaleRad & { brukerId: number }>;
  // Bare oppgaver det er skrevet noe på.
  oppgaver: Array<SamtaleRad & { oppgaveId: number; eiendomId: number; ferdig: boolean }>;
};

// Samtaler med nyest aktivitet først, deretter resten alfabetisk.
function sorter<T extends SamtaleRad>(rader: T[]): T[] {
  return rader.sort(
    (a, b) => (b.sistAktivitet ?? "").localeCompare(a.sistAktivitet ?? "") || a.tittel.localeCompare(b.tittel, "nb")
  );
}

// Alt brukeren kan chatte i: en tråd per eiendom, en direktesamtale per kollega og
// oppgavetrådene som er i bruk. `eiendomId` avgrenser oppgavetrådene til én eiendom.
export async function hentSamtaleoversikt(
  prisma: PrismaClient,
  brukerId: number,
  valg: { eiendomId?: number } = {}
): Promise<Samtaleoversikt> {
  const [ulest, eiendommer, brukere, direkteSamtaler, oppgaveSamtaler] = await Promise.all([
    ulestPerSamtale(prisma, brukerId),
    prisma.bolig.findMany({
      select: { id: true, tittel: true, adresse: true, samtale: { select: { id: true, sistAktivitet: true } } },
    }),
    prisma.adminUser.findMany({ where: { NOT: { id: brukerId } }, select: { id: true, navn: true } }),
    prisma.samtale.findMany({
      where: { type: "direkte", deltakere: { some: { brukerId } } },
      select: { id: true, sistAktivitet: true, deltakere: { select: { brukerId: true } } },
    }),
    prisma.samtale.findMany({
      where: {
        type: "oppgave",
        sisteMeldingId: { gt: 0 },
        ...(valg.eiendomId != null ? { oppgave: { eiendomId: valg.eiendomId } } : {}),
      },
      select: {
        id: true,
        sistAktivitet: true,
        oppgave: { select: { id: true, tittel: true, status: true, eiendomId: true, eiendom: { select: { tittel: true } } } },
      },
    }),
  ]);

  const iso = (dato: Date | null | undefined) => dato?.toISOString() ?? null;
  const direkteForBruker = new Map(
    direkteSamtaler.flatMap((s) => s.deltakere.filter((d) => d.brukerId !== brukerId).map((d) => [d.brukerId, s] as const))
  );

  return {
    prosjekter: sorter(
      eiendommer.map((e) => ({
        eiendomId: e.id,
        samtaleId: e.samtale?.id ?? null,
        tittel: e.tittel,
        undertittel: e.adresse,
        ulest: e.samtale ? ulest.get(e.samtale.id) ?? 0 : 0,
        sistAktivitet: iso(e.samtale?.sistAktivitet),
      }))
    ),
    direkte: sorter(
      brukere.map((b) => {
        const samtale = direkteForBruker.get(b.id);
        return {
          brukerId: b.id,
          samtaleId: samtale?.id ?? null,
          tittel: b.navn,
          undertittel: null,
          ulest: samtale ? ulest.get(samtale.id) ?? 0 : 0,
          sistAktivitet: iso(samtale?.sistAktivitet),
        };
      })
    ),
    oppgaver: sorter(
      oppgaveSamtaler.flatMap((s) =>
        s.oppgave
          ? [
              {
                oppgaveId: s.oppgave.id,
                eiendomId: s.oppgave.eiendomId,
                ferdig: s.oppgave.status === "ferdig",
                samtaleId: s.id,
                tittel: s.oppgave.tittel,
                undertittel: s.oppgave.eiendom.tittel,
                ulest: ulest.get(s.id) ?? 0,
                sistAktivitet: iso(s.sistAktivitet),
              },
            ]
          : []
      )
    ),
  };
}

// Antall meldinger per oppgave, til merket på oppgavekortene.
export async function tellMeldingerPerOppgave(prisma: PrismaClient, oppgaveIder: number[]): Promise<Record<number, number>> {
  if (oppgaveIder.length === 0) return {};
  const samtaler = await prisma.samtale.findMany({
    where: { oppgaveId: { in: oppgaveIder }, sisteMeldingId: { gt: 0 } },
    select: { oppgaveId: true, _count: { select: { meldinger: true } } },
  });
  return Object.fromEntries(samtaler.flatMap((s) => (s.oppgaveId != null ? [[s.oppgaveId, s._count.meldinger]] : [])));
}

// Det et chatvindu peker på, slik det står i adressen: /admin/chat?prosjekt=1 osv.
export type ChatValg = { type: "prosjekt" | "bruker" | "oppgave"; id: number };

export function tilSamtaleMal(valg: ChatValg): SamtaleMal {
  return valg.type === "prosjekt"
    ? { type: "prosjekt", eiendomId: valg.id }
    : valg.type === "oppgave"
      ? { type: "oppgave", oppgaveId: valg.id }
      : { type: "direkte", brukerId: valg.id };
}

export type SamtaleTopp = { tittel: string; undertittel: string; lenke: { href: string; tekst: string } | null };

// Overskriften over en samtale, eller null om det den peker på ikke finnes.
export async function hentSamtaleTopp(prisma: PrismaClient, valg: ChatValg): Promise<SamtaleTopp | null> {
  if (!gyldigId(valg.id)) return null;
  if (valg.type === "prosjekt") {
    const eiendom = await prisma.bolig.findUnique({ where: { id: valg.id }, select: { tittel: true } });
    return eiendom && {
      tittel: eiendom.tittel,
      undertittel: "Hovedtråd for prosjektet",
      lenke: { href: `/admin/boliger/${valg.id}/oversikt`, tekst: "Til prosjektet" },
    };
  }
  if (valg.type === "oppgave") {
    const oppgave = await prisma.oppgave.findUnique({
      where: { id: valg.id },
      select: { tittel: true, eiendomId: true, eiendom: { select: { tittel: true } } },
    });
    return oppgave && {
      tittel: oppgave.tittel,
      undertittel: `Oppgave i ${oppgave.eiendom.tittel}`,
      lenke: { href: `/admin/boliger/${oppgave.eiendomId}/oppgaver?oppgave=${valg.id}`, tekst: "Til oppgaven" },
    };
  }
  if (valg.type !== "bruker") return null;
  const bruker = await prisma.adminUser.findUnique({ where: { id: valg.id }, select: { navn: true } });
  return bruker && { tittel: bruker.navn, undertittel: "Direktemelding", lenke: null };
}
