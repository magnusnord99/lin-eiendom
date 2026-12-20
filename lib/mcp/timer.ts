import { z } from "zod";
import { endreTimeregistrering, hentTimeforingGrunnlag, losTimeforingMaal, TIMEREGISTRERING_ENDRE_FEIL, TIMEREGISTRERING_PROSJEKT_FEIL, validerTimeforing } from "@/lib/timeregistrering";
import { avbrytStempling, hentAktivStempling, klokkInn, klokkUt, STEMPLING_MELDINGER } from "@/lib/stempling";
import { Brukerfeil, datoSkjema, idSkjema, iso, medBrukerfeil, osloIDag, tilDato, type Verktoysett } from "./felles";

export const maalSkjema = {
  prosjekt: z.string().max(100).optional().describe("Navn på delprosjektet, f.eks. «Bad» eller «kjøkkenet»"),
  hus: z.string().max(100).optional().describe("Navn på huset/eiendommen, f.eks. «KJV12»"),
  eiendomId: idSkjema.optional().describe("Alternativ til hus, når id-en er kjent"),
  delprosjektId: idSkjema.optional().describe("Alternativ til prosjekt, når id-en er kjent"),
};

export type Maal = { prosjekt?: string; hus?: string; eiendomId?: number; delprosjektId?: number };

// Finner hus og prosjekt ut fra navn eller id. Er det tvetydig, kastes en feil som lister valgene.
// Id-er slås opp direkte: «12» som navn ville også truffet huset «KJV12».
export async function finnMaal(
  { prisma, bruker }: Pick<Verktoysett, "prisma" | "bruker">,
  { prosjekt, hus, eiendomId, delprosjektId }: Maal
): Promise<{ eiendom: { id: number; tittel: string }; delprosjekt: { id: number; navn: string } }> {
  if (delprosjektId != null) {
    const rad = await prisma.delprosjekt.findUnique({ where: { id: delprosjektId }, select: { id: true, navn: true, eiendom: { select: { id: true, tittel: true } } } });
    if (!rad || (eiendomId != null && rad.eiendom.id !== eiendomId)) {
      throw new Brukerfeil(`Delprosjekt ${delprosjektId} finnes ikke${eiendomId != null ? ` på eiendom ${eiendomId}` : ""}. Bruk hent_budsjett for å se delprosjektene.`);
    }
    return { eiendom: rad.eiendom, delprosjekt: { id: rad.id, navn: rad.navn } };
  }
  const grunnlag = await hentTimeforingGrunnlag(prisma, bruker.id, tilDato(osloIDag()));
  if (eiendomId != null && !grunnlag.eiendommer.some((e) => e.id === eiendomId)) {
    throw new Brukerfeil(`Eiendom ${eiendomId} finnes ikke, eller den har ingen delprosjekter ennå. Bruk mine_timer for å se husene.`);
  }
  const maal = losTimeforingMaal(grunnlag, { hus: eiendomId != null ? String(eiendomId) : hus, prosjekt });
  if (!maal.ok) throw new Brukerfeil(maal.feilmelding);
  return maal;
}

// Stempleklokken slik den vises i svarene, eller null når brukeren ikke er stemplet inn.
export async function stempletInn({ prisma, bruker }: Pick<Verktoysett, "prisma" | "bruker">) {
  const aktiv = await hentAktivStempling(prisma, bruker.id);
  if (!aktiv) return null;
  const siden = new Intl.DateTimeFormat("nb-NO", { timeZone: "Europe/Oslo", dateStyle: "short", timeStyle: "short" }).format(new Date(aktiv.startet));
  return { siden, prosjekt: aktiv.delprosjektNavn, hus: aktiv.eiendomTittel };
}

export function registrerTimerverktoy(sett: Verktoysett) {
  const { prisma, bruker, verktoy } = sett;
  const klokke = <T>(handling: () => Promise<T>) => medBrukerfeil((m) => STEMPLING_MELDINGER.includes(m), handling);

  verktoy(
    "endre_timer",
    `Endrer en timeføring ${bruker.navn} selv har gjort. Felt som utelates, står urørt. Bruk mine_timer eller list_timer for å finne id-en.`,
    {
      timeregistreringId: idSkjema,
      timer: z.number().positive().max(24).optional(),
      dato: datoSkjema.optional(),
      beskrivelse: z.string().max(500).nullable().optional().describe("Null tømmer beskrivelsen"),
      ...maalSkjema,
    },
    { skriver: true },
    async ({ timeregistreringId, timer, dato, beskrivelse, ...onske }) => {
      const naa = await prisma.timeregistrering.findFirst({
        where: { id: timeregistreringId, brukerId: bruker.id },
        include: { delprosjekt: { select: { eiendomId: true } } },
      });
      if (!naa) throw new Brukerfeil(TIMEREGISTRERING_ENDRE_FEIL);

      let delprosjektId: number | undefined;
      if (onske.prosjekt != null || onske.delprosjektId != null) {
        // Uten hus menes et prosjekt i samme hus som føringen står på.
        const sammeHus = onske.hus == null && onske.eiendomId == null && onske.delprosjektId == null;
        delprosjektId = (await finnMaal(sett, sammeHus ? { ...onske, eiendomId: naa.delprosjekt.eiendomId } : onske)).delprosjekt.id;
      } else if (onske.hus != null || onske.eiendomId != null) throw new Brukerfeil("Oppgi også prosjektet timene skal flyttes til.");

      const ny = {
        dato: dato ?? iso(naa.dato)!,
        antallTimer: timer ?? naa.antallTimer,
        beskrivelse: beskrivelse === undefined ? naa.beskrivelse : beskrivelse?.trim() || null,
      };
      const feil = validerTimeforing(ny);
      if (feil) throw new Brukerfeil(feil);
      await medBrukerfeil(
        (m) => [TIMEREGISTRERING_ENDRE_FEIL, TIMEREGISTRERING_PROSJEKT_FEIL].includes(m),
        () => endreTimeregistrering(prisma, timeregistreringId, bruker.id, { ...ny, dato: tilDato(ny.dato), delprosjektId })
      );
      const etter = await prisma.timeregistrering.findUniqueOrThrow({
        where: { id: timeregistreringId },
        include: { delprosjekt: { select: { navn: true, eiendom: { select: { tittel: true } } } } },
      });
      return { id: etter.id, dato: iso(etter.dato), timer: etter.antallTimer, beskrivelse: etter.beskrivelse, prosjekt: etter.delprosjekt.navn, hus: etter.delprosjekt.eiendom.tittel };
    }
  );

  verktoy(
    "stemple_inn",
    `Starter stempleklokken for ${bruker.navn} nå. Prosjekt og hus angis som i registrer_timer; utelates de, brukes det samme som ved forrige føring. ` +
      "Er valget tvetydig, stemples det ikke inn, og svaret lister valgene.",
    maalSkjema,
    { skriver: true },
    async (onske) => {
      const maal = await finnMaal(sett, onske);
      await klokke(() => klokkInn(prisma, { brukerId: bruker.id, delprosjektId: maal.delprosjekt.id }, new Date()));
      return { stempletInn: await stempletInn(sett) };
    }
  );

  verktoy(
    "stemple_ut",
    "Stopper stempleklokken og fører timene på dagen brukeren stemplet inn. Uten timer brukes tiden på klokken, avrundet til nærmeste kvarter.",
    {
      timer: z.number().positive().max(24).optional().describe("Bare når brukeren vil føre noe annet enn tiden på klokken, f.eks. etter en pause"),
      beskrivelse: z.string().max(500).optional().describe("Hva som ble gjort"),
    },
    { skriver: true },
    async ({ timer, beskrivelse }) => {
      const hvor = await stempletInn(sett);
      const fort = await klokke(() => klokkUt(prisma, { brukerId: bruker.id, antallTimer: timer ?? null, beskrivelse: beskrivelse?.trim() }, new Date()));
      return { id: fort.id, timer: fort.antallTimer, dato: fort.dato, prosjekt: hvor?.prosjekt, hus: hvor?.hus };
    }
  );

  verktoy("avbryt_stempling", "Forkaster den aktive innstemplingen uten å føre timer. Bekreft med brukeren først.", {}, { sletter: true }, async () => {
    await klokke(() => avbrytStempling(prisma, bruker.id));
    return { ok: true };
  });
}
