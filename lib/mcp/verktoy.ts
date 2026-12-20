import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { PrismaClient, Prisma } from "@/app/generated/prisma/client";
import type { McpBruker } from "./tilgang";
import { erGyldigBelop, MAKS_BELOP } from "@/lib/penger";
import { validerStatusForSkriving, resolverEffektivStatus, statusLabel, ALLE_STATUSER } from "@/lib/eiendom-status";
import { validerBoligPengefelt, normaliserBoligDatoer } from "@/lib/eiendom";
import { hentProsjektoversikt } from "@/lib/oversikt";
import {
  hentBudsjettForEiendom,
  opprettBudsjettpost,
  oppdaterBudsjettpost,
  slettBudsjettpost,
  validerBudsjettpost,
  BUDSJETTPOST_FEIL,
  UKATEGORISERT,
} from "@/lib/budsjett";
import { opprettDelprosjekt, oppdaterDelprosjekt, DELPROSJEKT_STATUSER, DELPROSJEKT_FEIL } from "@/lib/delprosjekt";
import { hentUtgifterForEiendom, opprettUtgift, oppdaterUtgift, slettUtgift, UTGIFT_FEIL } from "@/lib/utgift";
import {
  hentTimerForEiendom,
  opprettTimeregistrering,
  slettTimeregistrering,
  hentTimeforingGrunnlag,
  losTimeforingMaal,
  TIMEREGISTRERING_EIER_FEIL,
} from "@/lib/timeregistrering";
import {
  hentInnskuddForEiendom,
  beregnEierandeler,
  beregnDriftskonto,
  opprettKapitalinnskudd,
  slettKapitalinnskudd,
  KAPITALINNSKUDD_FEIL,
} from "@/lib/kapitalinnskudd";
import { beregnFortjenestefordeling } from "@/lib/fortjeneste";
import {
  hentOppgaverForEiendom,
  opprettOppgave,
  oppdaterOppgave,
  settOppgaveStatus,
  slettOppgave,
  validerOppgave,
  OPPGAVE_STATUSER,
  OPPGAVE_BRUKERFEIL,
  OPPGAVE_FEIL,
  type OppgaveInput,
  hentOppgaverForKalender,
  oppgavePeriode,
  tilOppgaveKort,
  gjenstaendeTimer,
} from "@/lib/oppgave";
import { hentOnsker, opprettOnske, settOnskeStatus, validerOnske, erApent, ONSKE_FEIL, ONSKE_TYPER, ONSKE_STATUSER } from "@/lib/onske";
import {
  hentTabellerForEiendom,
  opprettTabell,
  oppdaterTabell,
  slettTabell,
  normaliserTabell,
  TABELL_FEIL,
  TABELL_KONFLIKT,
} from "@/lib/tabell";
import {
  settTilgjengelighet,
  slettTilgjengelighet,
  hentTilgjengelighetForPeriode,
  validerKlStartSlutt,
  TILGJENGELIGHET_STATUSER,
  TILGJENGELIGHET_EIER_FEIL,
  MAKS_GJENTAKELSER,
  validerPeriode,
  slettTilgjengelighetIPeriode,
  PERIODE_OG_GJENTAKELSE_FEIL,
} from "@/lib/tilgjengelighet";
import {
  opprettArbeidshendelse,
  slettArbeidshendelse,
  hentArbeidshendelserForPeriode,
  ARBEIDSHENDELSE_FEIL,
} from "@/lib/arbeidshendelse";
import { hentDokumenterForEiendom } from "@/lib/dokument";
import {
  hentInnstilling, oppdaterInnstilling, INNSTILLING_FEIL,
  hentKjopskriterier, oppdaterKjopskriterier, KJOPSKRITERIER_FEIL, MAKS_KJOPSKRITERIER,
} from "@/lib/innstilling";
import {
  hentKandidat, hentKandidatliste, opprettKandidat, oppdaterKandidat, oppdaterFraUtkast, settKandidatStatus, slettKandidat,
  opprettScenario, oppdaterScenario, slettScenario, settScenarioPost, manglendeKostnadsfelt,
  KANDIDAT_STATUSER, KANDIDAT_STATUS_LABELS, KANDIDAT_MELDINGER, KANDIDAT_FEIL, SCENARIO_FEIL, KOSTNADSFELT_NAVN,
  type KandidatFakta, type KandidatStatus, type ScenarioVisning,
} from "@/lib/kandidat/kandidat";
import { hentFinnAnnonse, finnkodeFra } from "@/lib/kandidat/kilder/finnHent";
import { tolkFinnHtml } from "@/lib/kandidat/kilder/finnHtml";
import { hentPakker, forslagMengde, PAKKE_FEIL, PAKKE_ENHET_LABELS } from "@/lib/oppussingspakke";
import { LAAN_TYPER } from "@/lib/okonomi";
import type { Kalkyle } from "@/lib/kalkyle";
import { hentBrukere } from "@/lib/invitasjon";

// Verktøyene Claude får via MCP. Hvert kall kjøres som brukeren tokenet tilhører,
// med de samme reglene som skjermbildene i admin: samme validering, samme
// begrensninger (f.eks. at timer bare føres og slettes for egen bruker).
// Filopplasting (bilder, kvitteringer, dokumenter) og brukeradministrasjon
// (invitasjoner, passord) er bevisst ikke tilgjengelig her.

// `hentFinn` kan byttes ut i tester, så de ikke går mot FINN.
export type VerktoyKontekst = { prisma: PrismaClient; bruker: McpBruker; hentFinn?: typeof hentFinnAnnonse };

// Øvre grense for hvor mange annonser serveren henter fra FINN per døgn via Claude.
// Henting skal skje én annonse om gangen for boliger som faktisk vurderes, aldri som massehenting.
export const MAKS_FINN_HENT_PER_DOGN = 30;

// En feil brukeren (eller Claude) kan rette opp; meldingen sendes tilbake som den er.
export class Brukerfeil extends Error {}

const KJENTE_FEILMELDINGER = new Set<string>([
  BUDSJETTPOST_FEIL, DELPROSJEKT_FEIL, UTGIFT_FEIL, TIMEREGISTRERING_EIER_FEIL, KAPITALINNSKUDD_FEIL, OPPGAVE_FEIL,
  ONSKE_FEIL, TABELL_FEIL, TABELL_KONFLIKT, TILGJENGELIGHET_EIER_FEIL, ARBEIDSHENDELSE_FEIL, INNSTILLING_FEIL,
  KJOPSKRITERIER_FEIL, ...KANDIDAT_MELDINGER,
]);

const idSkjema = z.number().int().positive();
const datoSkjema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Dato på formen åååå-mm-dd");
const klSkjema = z.string().regex(/^\d{2}:\d{2}$/).describe("Klokkeslett på formen tt:mm");

function tilDato(iso: string): Date {
  const dato = new Date(`${iso}T00:00:00.000Z`);
  if (Number.isNaN(dato.getTime()) || dato.toISOString().slice(0, 10) !== iso) throw new Brukerfeil(`Ugyldig dato: ${iso}`);
  return dato;
}

const iso = (dato: Date | null | undefined) => (dato ? dato.toISOString().slice(0, 10) : null);

type Merknader = { skriver?: boolean; sletter?: boolean };

export function registrerVerktoy(server: McpServer, { prisma, bruker, hentFinn = hentFinnAnnonse }: VerktoyKontekst): string[] {
  const navnPaaVerktoy: string[] = [];

  function verktoy<Skjema extends z.ZodRawShape>(
    navn: string,
    beskrivelse: string,
    skjema: Skjema,
    merknader: Merknader,
    utfor: (args: z.infer<z.ZodObject<Skjema>>) => Promise<unknown>
  ) {
    navnPaaVerktoy.push(navn);
    server.registerTool(
      navn,
      {
        description: beskrivelse,
        inputSchema: skjema,
        annotations: {
          readOnlyHint: !merknader.skriver && !merknader.sletter,
          destructiveHint: Boolean(merknader.sletter),
          openWorldHint: false,
        },
      },
      (async (args: z.infer<z.ZodObject<Skjema>>) => {
        try {
          const resultat = await utfor(args);
          return { content: [{ type: "text" as const, text: JSON.stringify(resultat ?? { ok: true }, null, 1) }] };
        } catch (err) {
          const kjent = err instanceof Brukerfeil || (err instanceof Error && KJENTE_FEILMELDINGER.has(err.message));
          if (!kjent) console.error(`MCP-verktøyet ${navn} feilet:`, err);
          return {
            isError: true,
            content: [{ type: "text" as const, text: kjent ? (err as Error).message : "Noe gikk galt på serveren. Prøv igjen." }],
          };
        }
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      }) as any
    );
  }

  // ---------- Oppslag som brukes av flere verktøy ----------

  async function krevEiendom(eiendomId: number) {
    const eiendom = await prisma.bolig.findUnique({ where: { id: eiendomId } });
    if (!eiendom) throw new Brukerfeil(`Fant ingen eiendom med id ${eiendomId}. Bruk list_eiendommer.`);
    return eiendom;
  }

  async function krevDelprosjekt(delprosjektId: number, eiendomId: number) {
    const delprosjekt = await prisma.delprosjekt.findUnique({ where: { id: delprosjektId } });
    if (!delprosjekt || delprosjekt.eiendomId !== eiendomId) {
      throw new Brukerfeil(`Delprosjekt ${delprosjektId} finnes ikke på eiendom ${eiendomId}. Bruk hent_budsjett for å se delprosjektene.`);
    }
    return delprosjekt;
  }

  // Finner en bruker på navn (uavhengig av store/små bokstaver).
  async function finnBruker(navn: string, opts: { kunEier?: boolean } = {}) {
    const alle = await prisma.adminUser.findMany({ select: { id: true, navn: true, rolle: true } });
    const treff = alle.filter((b) => b.navn.toLocaleLowerCase("nb-NO") === navn.trim().toLocaleLowerCase("nb-NO"));
    if (treff.length !== 1) {
      throw new Brukerfeil(`Fant ikke nøyaktig én bruker med navn «${navn}». Brukere: ${alle.map((b) => b.navn).join(", ")}.`);
    }
    if (opts.kunEier && treff[0].rolle !== "eier") throw new Brukerfeil(`${treff[0].navn} er ikke eier.`);
    return treff[0];
  }

  // "Driftskonto" (eller utelatt) betyr at ingen person har lagt ut.
  async function betalerId(betaltAv: string | undefined | null): Promise<number | null> {
    if (betaltAv == null || betaltAv.trim() === "" || betaltAv.trim().toLowerCase() === "driftskonto") return null;
    return (await finnBruker(betaltAv, { kunEier: true })).id;
  }

  function krevEier() {
    if (bruker.rolle !== "eier") throw new Brukerfeil("Bare eiere kan gjøre dette.");
  }

  // ---------- Generelt ----------

  verktoy("hvem_er_jeg", "Viser hvilken bruker Claude er koblet til som, og dagens dato i Oslo.", {}, {}, async () => ({
    bruker: bruker.navn,
    rolle: bruker.rolle,
    iDag: new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Oslo" }).format(new Date()),
  }));

  verktoy("list_brukere", "Lister brukerne i systemet (navn, rolle, status). Navnene brukes som ansvarlig, betaler osv.", {}, {}, async () =>
    (await hentBrukere(prisma)).map((b) => ({ id: b.id, navn: b.navn, rolle: b.rolle, status: b.status }))
  );

  // ---------- Eiendommer ----------

  verktoy("list_eiendommer", "Lister alle eiendommer med id, tittel, adresse og status. Start her for å finne eiendomId.", {}, {}, async () =>
    (await prisma.bolig.findMany({ orderBy: { tittel: "asc" } })).map((e) => ({
      id: e.id, tittel: e.tittel, adresse: e.adresse, by: e.by, type: e.type, status: e.status, statusTekst: statusLabel(e.status),
    }))
  );

  verktoy(
    "hent_eiendom",
    "Henter alt om én eiendom: detaljer, nøkkeltall (kjøpesum, utgifter, budsjett, estimert fortjeneste, saldo driftskonto), delprosjekter og andeler per eier.",
    { eiendomId: idSkjema },
    {},
    async ({ eiendomId }) => {
      const e = await krevEiendom(eiendomId);
      const oversikt = await hentProsjektoversikt(prisma, eiendomId);
      return {
        id: e.id, tittel: e.tittel, adresse: e.adresse, by: e.by, type: e.type, status: e.status,
        pris: e.pris, storrelse: e.storrelse, rom: e.rom, bad: e.bad, beskrivelse: e.beskrivelse,
        kjopsdato: iso(e.kjopsdato), salgsdato: iso(e.salgsdato), prosjektStart: iso(e.prosjektStart), planlagtFerdig: iso(e.planlagtFerdig),
        oversikt: oversikt && { ...oversikt, burnup: undefined },
      };
    }
  );

  const eiendomFelt = {
    tittel: z.string().min(1).max(200).optional(),
    adresse: z.string().min(1).max(200).optional(),
    by: z.string().min(1).max(100).optional(),
    type: z.enum(["salg", "leie"]).optional(),
    status: z.enum(ALLE_STATUSER as [string, ...string[]]).optional().describe("Kun til_salgs og klar_for_utleie vises på den offentlige nettsiden"),
    beskrivelse: z.string().max(10000).optional(),
    pris: z.number().int().min(0).max(MAKS_BELOP).nullable().optional().describe("Offentlig pris (kr, eller kr/mnd for leie)"),
    storrelse: z.number().int().min(0).nullable().optional().describe("Kvadratmeter"),
    rom: z.number().int().min(0).nullable().optional(),
    bad: z.number().int().min(0).nullable().optional(),
    kjopesum: z.number().int().min(0).max(MAKS_BELOP).nullable().optional(),
    salgssum: z.number().int().min(0).max(MAKS_BELOP).nullable().optional(),
    kjopsomkostninger: z.number().int().min(0).max(MAKS_BELOP).nullable().optional().describe("Dokumentavgift, tinglysing og andre omkostninger ved kjøpet"),
    salgskostnad: z.number().int().min(0).max(MAKS_BELOP).nullable().optional().describe("Megler og andre kostnader ved salget. Tom = regnes fra standardprosenten"),
    estimertVerdiEtterOppussing: z.number().int().min(0).max(MAKS_BELOP).nullable().optional().describe("Forventet salgspris"),
    budsjettRamme: z.number().int().min(0).max(MAKS_BELOP).nullable().optional().describe("Kostnadsramme for oppussingen"),
    estimerteTimer: z.number().int().min(0).nullable().optional(),
    kjopsdato: datoSkjema.nullable().optional(),
    salgsdato: datoSkjema.nullable().optional(),
    prosjektStart: datoSkjema.nullable().optional(),
    planlagtFerdig: datoSkjema.nullable().optional(),
  };

  function forberedEiendom(felter: Record<string, unknown>, eksisterende?: { status: string; type: string }) {
    const data: Record<string, unknown> = {};
    for (const [nokkel, verdi] of Object.entries(felter)) if (verdi !== undefined) data[nokkel] = verdi;

    const pengefeil = validerBoligPengefelt(data);
    if (pengefeil) throw new Brukerfeil(pengefeil);
    const datofeil = normaliserBoligDatoer(data);
    if (datofeil) throw new Brukerfeil(datofeil);

    if (!eksisterende || data.status !== undefined || data.type !== undefined) {
      const effektiv = resolverEffektivStatus(data as { status?: unknown; type?: string }, eksisterende);
      const statusfeil = validerStatusForSkriving(effektiv.status, effektiv.type);
      if (statusfeil) throw new Brukerfeil(statusfeil);
      data.status = effektiv.status;
      data.type = effektiv.type;
    }
    return data;
  }

  verktoy(
    "opprett_eiendom",
    "Oppretter en ny eiendom. Uten status settes den til «vurderes», som ikke vises offentlig.",
    { ...eiendomFelt, tittel: z.string().min(1).max(200), adresse: z.string().min(1).max(200), by: z.string().min(1).max(100), type: z.enum(["salg", "leie"]) },
    { skriver: true },
    async (felter) => {
      const data = forberedEiendom({ beskrivelse: "", status: "vurderes", ...felter });
      const eiendom = await prisma.bolig.create({ data: { ...(data as Prisma.BoligCreateInput), aktiv: false } });
      return { id: eiendom.id, tittel: eiendom.tittel, status: eiendom.status };
    }
  );

  verktoy(
    "oppdater_eiendom",
    "Endrer felt på en eiendom. Bare feltene som sendes med endres. Bruk null for å tømme et felt.",
    { eiendomId: idSkjema, ...eiendomFelt },
    { skriver: true },
    async ({ eiendomId, ...felter }) => {
      const eksisterende = await krevEiendom(eiendomId);
      const data = forberedEiendom(felter, eksisterende);
      if (Object.keys(data).length === 0) throw new Brukerfeil("Ingen felt å endre.");
      const eiendom = await prisma.bolig.update({ where: { id: eiendomId }, data: data as Prisma.BoligUpdateInput });
      return { id: eiendom.id, tittel: eiendom.tittel, status: eiendom.status };
    }
  );

  verktoy(
    "slett_eiendom",
    "Sletter en eiendom permanent. Går bare for en eiendom uten delprosjekter, utgifter, innskudd, dokumenter og arbeidshendelser. Oppgaver og lister på eiendommen slettes med.",
    { eiendomId: idSkjema },
    { sletter: true },
    async ({ eiendomId }) => {
      const e = await krevEiendom(eiendomId);
      const antall = await prisma.bolig.findUniqueOrThrow({
        where: { id: eiendomId },
        select: { _count: { select: { delprosjekter: true, utgifter: true, kapitalinnskudd: true, dokumenter: true, arbeidshendelser: true } } },
      });
      if (Object.values(antall._count).some((n) => n > 0)) {
        throw new Brukerfeil("Kan ikke slette en eiendom med registrerte delprosjekter, kapitalinnskudd, utgifter, dokumenter eller arbeidshendelser.");
      }
      await prisma.bolig.delete({ where: { id: eiendomId } });
      return { slettet: e.tittel };
    }
  );

  // ---------- Budsjett og delprosjekter ----------

  verktoy(
    "hent_budsjett",
    "Viser delprosjektene på en eiendom med id, status, budsjett, brukt så langt, timer og budsjettposter (pris x antall) per post.",
    { eiendomId: idSkjema },
    {},
    async ({ eiendomId }) => {
      await krevEiendom(eiendomId);
      return hentBudsjettForEiendom(prisma, eiendomId);
    }
  );

  verktoy(
    "opprett_delprosjekt",
    "Oppretter et delprosjekt (f.eks. Bad, Kjøkken) på en eiendom. Budsjettet kan settes direkte, eller bygges opp med budsjettposter etterpå.",
    { eiendomId: idSkjema, navn: z.string().min(1).max(100), beskrivelse: z.string().max(1000).optional(), budsjett: z.number().int().min(0).max(MAKS_BELOP).optional() },
    { skriver: true },
    async ({ eiendomId, navn, beskrivelse, budsjett }) => {
      await krevEiendom(eiendomId);
      const d = await opprettDelprosjekt(prisma, { eiendomId, navn: navn.trim(), beskrivelse, budsjett });
      return { id: d.id, navn: d.navn };
    }
  );

  verktoy(
    "oppdater_delprosjekt",
    "Endrer navn og status på et delprosjekt. Budsjett kan bare settes direkte når delprosjektet ikke har budsjettposter.",
    {
      eiendomId: idSkjema, delprosjektId: idSkjema, navn: z.string().min(1).max(100).optional(),
      status: z.enum(DELPROSJEKT_STATUSER).optional(), budsjett: z.number().int().min(0).max(MAKS_BELOP).nullable().optional(),
    },
    { skriver: true },
    async ({ eiendomId, delprosjektId, navn, status, budsjett }) => {
      const d = await krevDelprosjekt(delprosjektId, eiendomId);
      await oppdaterDelprosjekt(prisma, delprosjektId, {
        navn: navn ?? d.navn,
        status: status ?? (DELPROSJEKT_STATUSER.find((s) => s === d.status) ?? "planlagt"),
        budsjett,
      });
      return { ok: true };
    }
  );

  const postFelt = {
    kategori: z.string().min(1).max(100).describe("Posten, f.eks. Gulv. Utgifter med samme kategori regnes mot posten."),
    beskrivelse: z.string().min(1).max(200),
    pris: z.number().min(0),
    antall: z.number().min(0).default(1),
  };

  verktoy("legg_til_budsjettpost", "Legger en linje i budsjettet for et delprosjekt (pris x antall).", { eiendomId: idSkjema, delprosjektId: idSkjema, ...postFelt }, { skriver: true },
    async ({ eiendomId, delprosjektId, ...post }) => {
      await krevDelprosjekt(delprosjektId, eiendomId);
      const feil = validerBudsjettpost(post);
      if (feil) throw new Brukerfeil(feil);
      const rad = await opprettBudsjettpost(prisma, { ...post, delprosjektId });
      return { id: rad.id };
    }
  );

  async function krevBudsjettpost(postId: number, eiendomId: number) {
    const post = await prisma.budsjettpost.findUnique({ where: { id: postId }, include: { delprosjekt: true } });
    if (!post || post.delprosjekt.eiendomId !== eiendomId) throw new Brukerfeil(BUDSJETTPOST_FEIL);
    return post;
  }

  verktoy("oppdater_budsjettpost", "Endrer en budsjettpost. Alle fire feltene sendes med.", { eiendomId: idSkjema, postId: idSkjema, ...postFelt }, { skriver: true },
    async ({ eiendomId, postId, ...post }) => {
      await krevBudsjettpost(postId, eiendomId);
      const feil = validerBudsjettpost(post);
      if (feil) throw new Brukerfeil(feil);
      await oppdaterBudsjettpost(prisma, postId, post);
      return { ok: true };
    }
  );

  verktoy("slett_budsjettpost", "Sletter en budsjettpost.", { eiendomId: idSkjema, postId: idSkjema }, { sletter: true }, async ({ eiendomId, postId }) => {
    await krevBudsjettpost(postId, eiendomId);
    await slettBudsjettpost(prisma, postId);
    return { ok: true };
  });

  // ---------- Utgifter ----------

  verktoy(
    "list_utgifter",
    "Lister utgifter på en eiendom, nyeste først, med sum. Kan avgrenses på periode, delprosjekt og fritekst.",
    {
      eiendomId: idSkjema, fra: datoSkjema.optional(), til: datoSkjema.optional(), delprosjektId: idSkjema.optional(),
      sok: z.string().max(100).optional().describe("Søker i kategori, beskrivelse og leverandør"),
      maks: z.number().int().min(1).max(500).default(100),
    },
    {},
    async ({ eiendomId, fra, til, delprosjektId, sok, maks }) => {
      await krevEiendom(eiendomId);
      const fraDato = fra ? tilDato(fra).getTime() : -Infinity;
      const tilDatoMs = til ? tilDato(til).getTime() : Infinity;
      const ord = sok?.trim().toLocaleLowerCase("nb-NO");
      const treff = (await hentUtgifterForEiendom(prisma, eiendomId)).filter(
        (u) =>
          u.dato.getTime() >= fraDato && u.dato.getTime() <= tilDatoMs &&
          (delprosjektId === undefined || u.delprosjektId === delprosjektId) &&
          (!ord || [u.kategori, u.beskrivelse, u.leverandor].some((t) => t?.toLocaleLowerCase("nb-NO").includes(ord)))
      );
      return {
        antall: treff.length,
        sum: Math.round(treff.reduce((s, u) => s + u.belop, 0) * 100) / 100,
        visesFlere: treff.length > maks,
        utgifter: treff.slice(0, maks).map((u) => ({
          id: u.id, dato: iso(u.dato), belop: u.belop, kategori: u.kategori, beskrivelse: u.beskrivelse, leverandor: u.leverandor,
          delprosjekt: u.delprosjektNavn, betaltAv: u.betaltAvNavn ?? "Driftskonto", harKvittering: u.harKvittering,
        })),
      };
    }
  );

  const utgiftFelt = {
    dato: datoSkjema,
    belop: z.number().positive().describe("Kroner, med inntil to desimaler"),
    kategori: z.string().max(100).optional().describe("F.eks. Gulv eller Strøm. Bruk gjerne en eksisterende budsjettpost."),
    beskrivelse: z.string().max(500).optional(),
    leverandor: z.string().max(200).optional(),
    delprosjektId: idSkjema.optional(),
    betaltAv: z.string().optional().describe("Navnet på eieren som la ut, eller «Driftskonto» (standard)"),
  };

  async function forberedUtgift(eiendomId: number, felt: { belop: number; delprosjektId?: number; betaltAv?: string }) {
    await krevEiendom(eiendomId);
    if (!erGyldigBelop(felt.belop)) throw new Brukerfeil("Beløp må være større enn 0, med høyst to desimaler.");
    if (felt.delprosjektId !== undefined) await krevDelprosjekt(felt.delprosjektId, eiendomId);
    return betalerId(felt.betaltAv);
  }

  verktoy("registrer_utgift", "Registrerer en utgift på en eiendom.", { eiendomId: idSkjema, ...utgiftFelt }, { skriver: true }, async ({ eiendomId, ...felt }) => {
    const betaltAvBrukerId = await forberedUtgift(eiendomId, felt);
    const utgift = await opprettUtgift(prisma, {
      eiendomId, delprosjektId: felt.delprosjektId, dato: tilDato(felt.dato), kategori: felt.kategori?.trim() || UKATEGORISERT,
      beskrivelse: felt.beskrivelse?.trim() || undefined, leverandor: felt.leverandor?.trim() || undefined,
      belop: felt.belop, betaltAvBrukerId: betaltAvBrukerId ?? undefined,
    });
    return { id: utgift.id };
  });

  async function krevUtgift(utgiftId: number, eiendomId: number) {
    const utgift = await prisma.utgift.findUnique({ where: { id: utgiftId }, select: { eiendomId: true } });
    if (!utgift || utgift.eiendomId !== eiendomId) throw new Brukerfeil(UTGIFT_FEIL);
  }

  verktoy(
    "oppdater_utgift",
    "Erstatter feltene på en utgift (kvitteringen beholdes). Send alle feltene slik de skal være; utelatte valgfrie felt tømmes.",
    { eiendomId: idSkjema, utgiftId: idSkjema, ...utgiftFelt },
    { skriver: true },
    async ({ eiendomId, utgiftId, ...felt }) => {
      await krevUtgift(utgiftId, eiendomId);
      const betaltAvBrukerId = await forberedUtgift(eiendomId, felt);
      await oppdaterUtgift(prisma, utgiftId, {
        delprosjektId: felt.delprosjektId ?? null, dato: tilDato(felt.dato), kategori: felt.kategori?.trim() || UKATEGORISERT,
        beskrivelse: felt.beskrivelse?.trim() || null, leverandor: felt.leverandor?.trim() || null, belop: felt.belop, betaltAvBrukerId,
      });
      return { ok: true };
    }
  );

  verktoy("slett_utgift", "Sletter en utgift (og kvitteringen) permanent.", { eiendomId: idSkjema, utgiftId: idSkjema }, { sletter: true }, async ({ eiendomId, utgiftId }) => {
    await krevUtgift(utgiftId, eiendomId);
    await slettUtgift(prisma, utgiftId);
    return { ok: true };
  });

  // ---------- Timer ----------

  verktoy("list_timer", "Lister timeregistreringer på en eiendom, nyeste først, med sum per person.", { eiendomId: idSkjema, maks: z.number().int().min(1).max(500).default(100) }, {},
    async ({ eiendomId, maks }) => {
      await krevEiendom(eiendomId);
      const timer = await hentTimerForEiendom(prisma, eiendomId);
      const perPerson: Record<string, number> = {};
      for (const t of timer) perPerson[t.brukerNavn] = (perPerson[t.brukerNavn] ?? 0) + t.antallTimer;
      return {
        antall: timer.length, sumTimer: timer.reduce((s, t) => s + t.antallTimer, 0), perPerson, visesFlere: timer.length > maks,
        timer: timer.slice(0, maks).map((t) => ({ id: t.id, dato: iso(t.dato), timer: t.antallTimer, person: t.brukerNavn, delprosjekt: t.delprosjektNavn, beskrivelse: t.beskrivelse })),
      };
    }
  );

  const osloIDag = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Oslo" }).format(new Date());

  verktoy(
    "mine_timer",
    `Viser det ${bruker.navn} trenger for å føre timer: husene og prosjektene det kan føres på (mest brukte først), de siste egne føringene og sum timer denne uken.`,
    {},
    {},
    async () => {
      const iDag = osloIDag();
      const grunnlag = await hentTimeforingGrunnlag(prisma, bruker.id, tilDato(iDag));
      return {
        iDag,
        timerDenneUken: grunnlag.timerDenneUken,
        hus: grunnlag.eiendommer.map((e) => ({ id: e.id, navn: e.tittel, prosjekter: e.delprosjekter.map((d) => d.navn) })),
        sisteForinger: grunnlag.mine.map((m) => ({ id: m.id, dato: m.dato, timer: m.antallTimer, prosjekt: m.delprosjektNavn, hus: m.eiendomTittel, beskrivelse: m.beskrivelse })),
      };
    }
  );

  verktoy(
    "registrer_timer",
    `Fører arbeidstimer for ${bruker.navn} (den innloggede brukeren). Bruk dette direkte når brukeren sier f.eks. «før 4 timer på badet i dag»: ` +
      "oppgi timer og prosjektnavnet slik brukeren sa det. Dato er i dag når den utelates. Hus trengs bare når flere hus har samme prosjekt. " +
      "Utelates prosjekt, brukes samme hus og prosjekt som forrige føring. Er noe tvetydig, lagres ingenting og svaret lister valgene. " +
      "Timer kan ikke føres på vegne av andre.",
    {
      timer: z.number().positive().max(24).describe("Antall timer, f.eks. 4 eller 2.5"),
      prosjekt: z.string().max(100).optional().describe("Navn på delprosjektet, f.eks. «Bad» eller «kjøkkenet»"),
      hus: z.string().max(100).optional().describe("Navn på huset/eiendommen, f.eks. «KJV12»"),
      dato: datoSkjema.optional().describe("åååå-mm-dd. Utelat for i dag (Oslo-tid)."),
      beskrivelse: z.string().max(500).optional().describe("Hva som ble gjort"),
      eiendomId: idSkjema.optional().describe("Alternativ til hus, når id-en er kjent"),
      delprosjektId: idSkjema.optional().describe("Alternativ til prosjekt, når id-en er kjent"),
    },
    { skriver: true },
    async ({ timer, prosjekt, hus, dato, beskrivelse, eiendomId, delprosjektId }) => {
      const iDag = osloIDag();
      const grunnlag = await hentTimeforingGrunnlag(prisma, bruker.id, tilDato(iDag));
      const maal = losTimeforingMaal(grunnlag, {
        hus: eiendomId != null ? String(eiendomId) : hus,
        prosjekt: delprosjektId != null ? String(delprosjektId) : prosjekt,
      });
      if (!maal.ok) throw new Brukerfeil(maal.feilmelding);
      if (delprosjektId != null && maal.delprosjekt.id !== delprosjektId) {
        throw new Brukerfeil(`Delprosjekt ${delprosjektId} finnes ikke${eiendomId != null ? ` på eiendom ${eiendomId}` : ""}. Bruk mine_timer for å se prosjektene.`);
      }
      const dag = dato ?? iDag;
      const rad = await opprettTimeregistrering(prisma, {
        delprosjektId: maal.delprosjekt.id, brukerId: bruker.id, dato: tilDato(dag), antallTimer: timer, beskrivelse: beskrivelse?.trim() || undefined,
      });
      const etter = await hentTimeforingGrunnlag(prisma, bruker.id, tilDato(iDag));
      return {
        id: rad.id, fortPaa: bruker.navn, timer, prosjekt: maal.delprosjekt.navn, hus: maal.eiendom.tittel, dato: dag,
        timerDenneUken: etter.timerDenneUken, angre: `slett_timer med timeregistreringId ${rad.id}`,
      };
    }
  );

  verktoy("slett_timer", "Sletter en av dine egne timeregistreringer.", { timeregistreringId: idSkjema }, { sletter: true }, async ({ timeregistreringId }) => {
    await slettTimeregistrering(prisma, timeregistreringId, bruker.id);
    return { ok: true };
  });

  // ---------- Kapital og fortjeneste ----------

  verktoy("hent_kapital", "Viser innbetalinger til driftskontoen, saldo, og hver eiers investering (innskudd + egne utlegg) og kapitalandel.", { eiendomId: idSkjema }, {},
    async ({ eiendomId }) => {
      await krevEiendom(eiendomId);
      const [innskudd, eierandeler, driftskonto] = await Promise.all([
        hentInnskuddForEiendom(prisma, eiendomId), beregnEierandeler(prisma, eiendomId), beregnDriftskonto(prisma, eiendomId),
      ]);
      return {
        driftskonto, eierandeler,
        innskudd: innskudd.map((i) => ({ id: i.id, dato: iso(i.dato), belop: i.belop, innbetaltAv: i.brukerNavn, beskrivelse: i.beskrivelse })),
      };
    }
  );

  verktoy(
    "registrer_innskudd",
    "Registrerer en innbetaling til eiendommens driftskonto.",
    {
      eiendomId: idSkjema, dato: datoSkjema, belop: z.number().int().positive().max(MAKS_BELOP).describe("Hele kroner"),
      innbetaltAv: z.string().describe("Navnet på eieren, eller «ingen» for lån og annet som ikke gir eierandel"),
      beskrivelse: z.string().max(500).optional(),
    },
    { skriver: true },
    async ({ eiendomId, dato, belop, innbetaltAv, beskrivelse }) => {
      await krevEiendom(eiendomId);
      const utenEier = ["ingen", "lån", "lån / annet", "annet"].includes(innbetaltAv.trim().toLowerCase());
      const brukerId = utenEier ? null : (await finnBruker(innbetaltAv, { kunEier: true })).id;
      const rad = await opprettKapitalinnskudd(prisma, { eiendomId, brukerId, dato: tilDato(dato), belop, beskrivelse });
      return { id: rad.id };
    }
  );

  verktoy("slett_innskudd", "Sletter en innbetaling permanent.", { eiendomId: idSkjema, innskuddId: idSkjema }, { sletter: true }, async ({ eiendomId, innskuddId }) => {
    const rad = await prisma.kapitalinnskudd.findUnique({ where: { id: innskuddId }, select: { eiendomId: true } });
    if (!rad || rad.eiendomId !== eiendomId) throw new Brukerfeil(KAPITALINNSKUDD_FEIL);
    await slettKapitalinnskudd(prisma, innskuddId);
    return { ok: true };
  });

  verktoy("hent_fortjeneste", "Viser fortjenestefordelingen per eier (likedel, arbeidsdel, kapitaldel). Før salg er det et estimat basert på forventet salgspris.", { eiendomId: idSkjema }, {},
    async ({ eiendomId }) => {
      await krevEiendom(eiendomId);
      return beregnFortjenestefordeling(prisma, eiendomId);
    }
  );

  // ---------- Ønsker ----------

  verktoy(
    "list_onsker",
    "Lister ønsker og feilmeldinger brukerne har sendt inn om selve appen, mest støttet først. Ferdige og avviste vises bare hvis inkluderAvsluttede er true.",
    { inkluderAvsluttede: z.boolean().default(false) },
    {},
    async ({ inkluderAvsluttede }) =>
      (await hentOnsker(prisma, bruker.id))
        .filter((o) => inkluderAvsluttede || erApent(o.status))
        .map((o) => ({
          id: o.id, tittel: o.tittel, beskrivelse: o.beskrivelse, type: o.type, status: o.status, svar: o.svar,
          fra: o.forfatter?.navn ?? null, sendt: iso(o.opprettet), stemmer: o.stemmer,
        }))
  );

  verktoy(
    "opprett_onske",
    `Sender inn et ønske (eller en feilmelding) om appen på vegne av ${bruker.navn}.`,
    { tittel: z.string().min(1).max(200), beskrivelse: z.string().max(4000).nullable().optional(), type: z.enum(ONSKE_TYPER).default("onske") },
    { skriver: true },
    async ({ tittel, beskrivelse, type }) => {
      const input = { tittel, beskrivelse: beskrivelse ?? null, type };
      const feil = validerOnske(input);
      if (feil) throw new Brukerfeil(feil);
      return opprettOnske(prisma, bruker.id, input);
    }
  );

  verktoy(
    "sett_onske_status",
    "Setter status på et ønske (ny, planlagt, ferdig, avvist) og eventuelt et svar til den som sendte det. Bare eiere. Utelatt svar lar svaret stå.",
    { onskeId: idSkjema, status: z.enum(ONSKE_STATUSER), svar: z.string().max(4000).nullable().optional() },
    { skriver: true },
    async ({ onskeId, status, svar }) => {
      krevEier();
      const naa = (await hentOnsker(prisma, bruker.id)).find((o) => o.id === onskeId);
      if (!naa) throw new Brukerfeil(ONSKE_FEIL);
      await settOnskeStatus(prisma, onskeId, { status, svar: svar === undefined ? naa.svar : svar });
      return { ok: true };
    }
  );

  // ---------- Oppgaver ----------

  verktoy("list_oppgaver", "Lister oppgaver (mangler og gjøremål) på en eiendom, sortert etter ferdigdato (frist). Ferdige vises bare hvis inkluderFerdige er true.", { eiendomId: idSkjema, inkluderFerdige: z.boolean().default(false) }, {},
    async ({ eiendomId, inkluderFerdige }) => {
      await krevEiendom(eiendomId);
      return (await hentOppgaverForEiendom(prisma, eiendomId))
        .filter((o) => inkluderFerdige || o.status !== "ferdig")
        .map((o) => ({
          id: o.id, tittel: o.tittel, beskrivelse: o.beskrivelse, status: o.status, start: iso(o.start), frist: iso(o.frist), ansvarlige: o.ansvarlige.map((a) => a.navn),
          delprosjektId: o.delprosjektId, delprosjekt: o.delprosjektNavn, estimerteTimer: o.estimerteTimer, estimertKostnad: o.estimertKostnad,
          prosentFerdig: o.prosentFerdig, timerIgjen: gjenstaendeTimer(o), ekstern: o.ekstern, firma: o.firma,
          pauset: o.pauset, pauseFra: iso(o.pauseFra), pauseTil: iso(o.pauseTil),
          avhengerAv: o.avhengerAv.map((a) => ({ id: a.id, tittel: a.tittel, status: a.status, frist: iso(a.frist) })),
        }));
    }
  );

  const oppgaveFelt = {
    tittel: z.string().min(1).max(200).describe("Hva som mangler eller skal gjøres"),
    beskrivelse: z.string().max(4000).nullable().optional(),
    ansvarlige: z.array(z.string()).optional().describe("Navn på én eller flere ansvarlige"),
    start: datoSkjema.nullable().optional().describe("Planlagt start"),
    frist: datoSkjema.nullable().optional().describe("Planlagt ferdig. Kan ikke være før start."),
    estimerteTimer: z.number().min(0).nullable().optional(),
    estimertKostnad: z.number().int().min(0).nullable().optional().describe("Hele kroner"),
    delprosjektId: idSkjema.nullable().optional(),
    status: z.enum(OPPGAVE_STATUSER).optional(),
    prosentFerdig: z.number().int().min(0).max(100).optional().describe("Hvor mange prosent av oppgaven som er gjort. Timer igjen = estimerteTimer × (100 − prosentFerdig) / 100."),
    pauset: z.boolean().optional().describe("Sett på pause (true) eller ta av pause (false)"),
    pauseTil: datoSkjema.nullable().optional().describe("Dagen oppgaven tas opp igjen. Bare med pauset: true. Null = på pause til noen opphever den."),
    pauseFra: datoSkjema.nullable().optional().describe("Dagen pausen starter. Bare med pauset: true. Null = fra begynnelsen av oppgaven."),
    avhengerAv: z.array(idSkjema).optional().describe("Id-er til oppgaver på samme eiendom som må være ferdige før denne kan starte. Erstatter hele listen."),
    ekstern: z.boolean().optional().describe("True når et eksternt firma gjør oppgaven. Da teller den ikke i egne timer (estimerteTimer tømmes), og start og frist er når firmaet gjør jobben."),
    firma: z.string().max(100).nullable().optional().describe("Navnet på det eksterne firmaet. Bare med ekstern: true."),
  };

  // Pause, avhengigheter og prosent ferdig sendes bare videre når de er nevnt, så en endring av andre felt lar dem stå.
  function pauseOgAvhengighet(felt: { pauset?: boolean; pauseTil?: string | null; pauseFra?: string | null; avhengerAv?: number[]; prosentFerdig?: number; ekstern?: boolean; firma?: string | null }): Partial<OppgaveInput> {
    return {
      ...(felt.ekstern === undefined ? {} : { ekstern: felt.ekstern }),
      ...(felt.firma === undefined ? {} : { firma: felt.firma }),
      ...(felt.prosentFerdig === undefined ? {} : { prosentFerdig: felt.prosentFerdig }),
      ...(felt.pauset === undefined ? {} : { pauset: felt.pauset, pauseTil: felt.pauseTil ?? null, pauseFra: felt.pauseFra ?? null }),
      ...(felt.avhengerAv === undefined ? {} : { avhengerAvIder: felt.avhengerAv }),
    };
  }

  async function somBrukerfeil<T>(arbeid: () => Promise<T>): Promise<T> {
    try {
      return await arbeid();
    } catch (err) {
      if (err instanceof Error && OPPGAVE_BRUKERFEIL.includes(err.message)) throw new Brukerfeil(err.message);
      throw err;
    }
  }

  async function ansvarligIder(navn: string[]): Promise<number[]> {
    const ider: number[] = [];
    for (const n of navn) ider.push((await finnBruker(n)).id);
    return ider;
  }

  verktoy("opprett_oppgave", "Oppretter en oppgave på en eiendom.", { eiendomId: idSkjema, ...oppgaveFelt }, { skriver: true }, async ({ eiendomId, ...felt }) => {
    await krevEiendom(eiendomId);
    if (felt.delprosjektId != null) await krevDelprosjekt(felt.delprosjektId, eiendomId);
    const input: OppgaveInput = {
      tittel: felt.tittel, beskrivelse: felt.beskrivelse ?? null, delprosjektId: felt.delprosjektId ?? null,
      ansvarligIder: await ansvarligIder(felt.ansvarlige ?? []), estimerteTimer: felt.estimerteTimer ?? null,
      estimertKostnad: felt.estimertKostnad ?? null, start: felt.start ?? null, frist: felt.frist ?? null, status: felt.status ?? "apen",
      ...pauseOgAvhengighet(felt),
    };
    const feil = validerOppgave(input);
    if (feil) throw new Brukerfeil(feil);
    return somBrukerfeil(() => opprettOppgave(prisma, eiendomId, input));
  });

  async function krevOppgave(oppgaveId: number, eiendomId: number) {
    const oppgave = (await hentOppgaverForEiendom(prisma, eiendomId)).find((o) => o.id === oppgaveId);
    if (!oppgave) throw new Brukerfeil(OPPGAVE_FEIL);
    return oppgave;
  }

  verktoy(
    "oppdater_oppgave",
    "Endrer en oppgave. Bare feltene som sendes med endres; null tømmer et felt. «ansvarlige» erstatter hele listen.",
    { eiendomId: idSkjema, oppgaveId: idSkjema, ...oppgaveFelt, tittel: oppgaveFelt.tittel.optional() },
    { skriver: true },
    async ({ eiendomId, oppgaveId, ...felt }) => {
      const o = await krevOppgave(oppgaveId, eiendomId);
      if (felt.delprosjektId != null) await krevDelprosjekt(felt.delprosjektId, eiendomId);
      const input: OppgaveInput = {
        tittel: felt.tittel ?? o.tittel,
        beskrivelse: felt.beskrivelse !== undefined ? felt.beskrivelse : o.beskrivelse,
        delprosjektId: felt.delprosjektId !== undefined ? felt.delprosjektId : o.delprosjektId,
        ansvarligIder: felt.ansvarlige !== undefined ? await ansvarligIder(felt.ansvarlige) : o.ansvarlige.map((a) => a.id),
        estimerteTimer: felt.estimerteTimer !== undefined ? felt.estimerteTimer : o.estimerteTimer,
        estimertKostnad: felt.estimertKostnad !== undefined ? felt.estimertKostnad : o.estimertKostnad,
        start: felt.start !== undefined ? felt.start : iso(o.start),
        frist: felt.frist !== undefined ? felt.frist : iso(o.frist),
        status: felt.status ?? o.status,
        ...pauseOgAvhengighet(felt),
      };
      const feil = validerOppgave(input);
      if (feil) throw new Brukerfeil(feil);
      await somBrukerfeil(() => oppdaterOppgave(prisma, oppgaveId, input));
      return { ok: true };
    }
  );

  verktoy("sett_oppgave_status", "Markerer en oppgave som ikke startet (apen), pågår (pagar) eller ferdig.", { eiendomId: idSkjema, oppgaveId: idSkjema, status: z.enum(OPPGAVE_STATUSER) }, { skriver: true },
    async ({ eiendomId, oppgaveId, status }) => {
      await krevOppgave(oppgaveId, eiendomId);
      await settOppgaveStatus(prisma, oppgaveId, status);
      return { ok: true };
    }
  );

  verktoy("slett_oppgave", "Sletter en oppgave permanent.", { eiendomId: idSkjema, oppgaveId: idSkjema }, { sletter: true }, async ({ eiendomId, oppgaveId }) => {
    await krevOppgave(oppgaveId, eiendomId);
    await slettOppgave(prisma, oppgaveId);
    return { ok: true };
  });

  // ---------- Lister ----------

  const listeFelt = {
    navn: z.string().min(1).max(120),
    kolonner: z.array(z.string().max(120)).min(1).max(20),
    rader: z.array(z.object({ ferdig: z.boolean().default(false), celler: z.array(z.string()) })).max(500),
    avkrysning: z.boolean().default(false).describe("true gir en avkrysningsboks per rad (handleliste/sjekkliste)"),
  };

  verktoy("list_lister", "Viser de frie listene/tabellene på en eiendom (handlelister, sjekklister, prissammenligninger, mål) med innhold og versjon.", { eiendomId: idSkjema }, {},
    async ({ eiendomId }) => {
      await krevEiendom(eiendomId);
      return (await hentTabellerForEiendom(prisma, eiendomId)).map((t) => ({ id: t.id, versjon: t.versjon, navn: t.navn, avkrysning: t.avkrysning, kolonner: t.kolonner, rader: t.rader }));
    }
  );

  verktoy("opprett_liste", "Oppretter en ny liste/tabell på en eiendom.", { eiendomId: idSkjema, ...listeFelt }, { skriver: true }, async ({ eiendomId, ...innhold }) => {
    await krevEiendom(eiendomId);
    const normalisert = normaliserTabell(innhold);
    if (!normalisert.ok) throw new Brukerfeil(normalisert.feilmelding);
    return opprettTabell(prisma, eiendomId, normalisert.data);
  });

  async function krevListe(listeId: number, eiendomId: number) {
    const liste = await prisma.tabell.findUnique({ where: { id: listeId }, select: { eiendomId: true } });
    if (!liste || liste.eiendomId !== eiendomId) throw new Brukerfeil(TABELL_FEIL);
  }

  verktoy(
    "lagre_liste",
    "Erstatter hele innholdet i en liste. Hent listen med list_lister først, endre det som skal endres, og send med versjonen du hentet. Avvises hvis noen andre har lagret i mellomtiden.",
    { eiendomId: idSkjema, listeId: idSkjema, versjon: z.number().int().positive(), ...listeFelt },
    { skriver: true },
    async ({ eiendomId, listeId, versjon, ...innhold }) => {
      await krevListe(listeId, eiendomId);
      const normalisert = normaliserTabell(innhold);
      if (!normalisert.ok) throw new Brukerfeil(normalisert.feilmelding);
      return oppdaterTabell(prisma, listeId, versjon, normalisert.data);
    }
  );

  verktoy("slett_liste", "Sletter en liste med alt innhold permanent.", { eiendomId: idSkjema, listeId: idSkjema }, { sletter: true }, async ({ eiendomId, listeId }) => {
    await krevListe(listeId, eiendomId);
    await slettTabell(prisma, listeId);
    return { ok: true };
  });

  // ---------- Kalender ----------

  verktoy("hent_kalender", "Viser alles tilgjengelighet, arbeidshendelser og uferdige oppgaver med start/ferdig i en periode (høyst 92 dager).", { fra: datoSkjema, til: datoSkjema }, {}, async ({ fra, til }) => {
    const fraDato = tilDato(fra);
    const tilDatoVerdi = tilDato(til);
    if (tilDatoVerdi.getTime() < fraDato.getTime() || tilDatoVerdi.getTime() - fraDato.getTime() > 92 * 86_400_000) {
      throw new Brukerfeil("Perioden må være fra og med «fra» til og med «til», og høyst 92 dager.");
    }
    const [tilgjengelighet, hendelser, oppgaver] = await Promise.all([
      hentTilgjengelighetForPeriode(prisma, fraDato, tilDatoVerdi),
      hentArbeidshendelserForPeriode(prisma, fraDato, tilDatoVerdi),
      hentOppgaverForKalender(prisma),
    ]);
    const iDag = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Oslo" }).format(new Date());
    return {
      oppgaver: oppgaver.flatMap((o) => {
        const kort = tilOppgaveKort(o);
        const periode = oppgavePeriode(kort, iDag);
        if (!periode || periode.til < fra || periode.fra > til) return [];
        return [{ id: o.id, tittel: o.tittel, eiendom: o.eiendomTittel, eiendomId: o.eiendomId, status: o.status, start: kort.start, frist: kort.frist, visesFra: periode.fra, visesTil: periode.til, ansvarlige: o.ansvarlige.map((a) => a.navn) }];
      }),
      tilgjengelighet: tilgjengelighet.map((t) => ({ id: t.id, dato: iso(t.dato), person: t.brukerNavn, status: t.status, fraKl: t.fraKl, tilKl: t.tilKl, erMin: t.brukerId === bruker.id })),
      arbeidshendelser: hendelser.map((h) => ({ id: h.id, dato: iso(h.dato), tittel: h.tittel, beskrivelse: h.beskrivelse, eiendom: h.eiendomTittel, eiendomId: h.eiendomId, fraKl: h.fraKl, tilKl: h.tilKl })),
    };
  });

  verktoy(
    "sett_tilgjengelighet",
    `Markerer ${bruker.navn} som ledig eller ikke ledig en dag, flere dager på rad (tilOgMed) eller gjentatt ukentlig. Erstatter det som sto på dagene fra før.`,
    {
      dato: datoSkjema, status: z.enum(TILGJENGELIGHET_STATUSER), fraKl: klSkjema.optional(), tilKl: klSkjema.optional(),
      tilOgMed: datoSkjema.optional().describe("Siste dag når det gjelder flere dager på rad, f.eks. en ferie"),
      gjentaUkerAntall: z.number().int().min(1).max(MAKS_GJENTAKELSER).optional().describe("Antall uker på rad, samme ukedag. Kan ikke kombineres med tilOgMed."),
    },
    { skriver: true },
    async ({ dato, status, fraKl, tilKl, tilOgMed, gjentaUkerAntall }) => {
      const klFeil = validerKlStartSlutt(fraKl, tilKl);
      if (klFeil) throw new Brukerfeil(klFeil);
      const flereDager = tilOgMed !== undefined && tilOgMed !== dato;
      if (flereDager) {
        const periodeFeil = validerPeriode(tilDato(dato), tilDato(tilOgMed));
        if (periodeFeil) throw new Brukerfeil(periodeFeil);
        if ((gjentaUkerAntall ?? 1) > 1) throw new Brukerfeil(PERIODE_OG_GJENTAKELSE_FEIL);
      }
      const rader = await settTilgjengelighet(prisma, {
        brukerId: bruker.id, dato: tilDato(dato), status, fraKl, tilKl, gjentaUkerAntall, tilOgMed: flereDager ? tilDato(tilOgMed) : undefined,
      });
      return { antallDager: rader.length };
    }
  );

  verktoy(
    "fjern_tilgjengelighet_periode",
    `Fjerner ${bruker.navn} sine egne markeringer (ledig/ikke ledig) fra og med «fra» til og med «til».`,
    { fra: datoSkjema, til: datoSkjema },
    { sletter: true },
    async ({ fra, til }) => {
      const periodeFeil = validerPeriode(tilDato(fra), tilDato(til));
      if (periodeFeil) throw new Brukerfeil(periodeFeil);
      return { antallFjernet: await slettTilgjengelighetIPeriode(prisma, bruker.id, tilDato(fra), tilDato(til)) };
    }
  );

  verktoy("slett_tilgjengelighet", "Fjerner en av dine egne tilgjengelighetsmarkeringer.", { tilgjengelighetId: idSkjema }, { sletter: true }, async ({ tilgjengelighetId }) => {
    await slettTilgjengelighet(prisma, tilgjengelighetId, bruker.id);
    return { ok: true };
  });

  verktoy(
    "opprett_arbeidshendelse",
    "Legger en arbeidshendelse (f.eks. dugnad) i den felles kalenderen, knyttet til en eiendom.",
    { eiendomId: idSkjema, tittel: z.string().min(1).max(200), dato: datoSkjema, beskrivelse: z.string().max(2000).optional(), fraKl: klSkjema.optional(), tilKl: klSkjema.optional() },
    { skriver: true },
    async ({ eiendomId, tittel, dato, beskrivelse, fraKl, tilKl }) => {
      await krevEiendom(eiendomId);
      const klFeil = validerKlStartSlutt(fraKl, tilKl);
      if (klFeil) throw new Brukerfeil(klFeil);
      const rad = await opprettArbeidshendelse(prisma, { eiendomId, tittel: tittel.trim(), beskrivelse, dato: tilDato(dato), fraKl, tilKl, opprettetAvBrukerId: bruker.id });
      return { id: rad.id };
    }
  );

  verktoy("slett_arbeidshendelse", "Sletter en arbeidshendelse fra kalenderen.", { arbeidshendelseId: idSkjema }, { sletter: true }, async ({ arbeidshendelseId }) => {
    await slettArbeidshendelse(prisma, arbeidshendelseId);
    return { ok: true };
  });

  // ---------- Kandidater: boliger som vurderes før kjøp ----------

  const kr = (belop: number) => Math.round(belop);
  const finnLenke = (finnkode: string | null) => (finnkode ? `https://www.finn.no/realestate/homes/ad.html?finnkode=${finnkode}` : null);

  function kalkyleUt(k: Kalkyle) {
    return {
      oppussing: kr(k.oppussing), baerekostnad: kr(k.baerekostnad), totalinvestering: kr(k.totalinvestering), laan: kr(k.laan), egenkapital: kr(k.egenkapital),
      salg: {
        fortjenesteForSkatt: kr(k.salg.fortjenesteForSkatt), skatt: kr(k.salg.skatt), fortjeneste: kr(k.salg.fortjeneste),
        egenkapitalavkastningProsent: k.salg.egenkapitalavkastning, verdiPerOppussingskrone: k.salg.verdiPerOppussingskrone,
      },
      leie: {
        bruttoYieldProsent: k.leie.bruttoYield, nettoYieldProsent: k.leie.nettoYield, kontantstromMnd: kr(k.leie.kontantstromMnd),
        egenkapitalavkastningProsent: k.leie.egenkapitalavkastning,
      },
    };
  }

  // Gjettede tall merkes, så Claude ikke presenterer dem som fakta.
  function scenarioUt(s: ScenarioVisning) {
    return {
      id: s.id, navn: s.navn, byggetidMnd: s.byggetidMnd,
      verdiEtter: kr(s.verdiEtter), verdiEtterErGjettet: s.verdiEtterGjettet,
      leieMnd: kr(s.leieMnd), leieErGjettet: s.leieGjettet,
      poster: s.poster.map((p) => ({ pakkeId: p.pakkeId, navn: p.navn, enhet: p.enhet, mengde: p.mengde, enhetspris: p.enhetspris, sum: kr(p.mengde * p.enhetspris) })),
      kalkyle: kalkyleUt(s.kalkyle),
      stresstest: {
        rentePluss2: { fortjenesteSalg: kr(s.stresstest.rente.salg.fortjeneste), kontantstromMnd: kr(s.stresstest.rente.leie.kontantstromMnd) },
        oppussingPluss20Prosent: { fortjenesteSalg: kr(s.stresstest.oppussing.salg.fortjeneste) },
        leieMinus10Prosent: { kontantstromMnd: kr(s.stresstest.leie.leie.kontantstromMnd) },
      },
    };
  }

  async function kandidatUt(kandidatId: number) {
    const funnet = await hentKandidat(prisma, kandidatId);
    if (!funnet) throw new Brukerfeil(`${KANDIDAT_FEIL} Bruk list_kandidater.`);
    const { kandidat: k, feltkilder, grunnlag, scenarier } = funnet;
    return {
      id: k.id, status: k.status, statusTekst: KANDIDAT_STATUS_LABELS[k.status as KandidatStatus] ?? k.status,
      finnkode: k.finnkode, lenke: finnLenke(k.finnkode), hentetFraFinn: k.hentet?.toISOString() ?? null, eiendomId: k.eiendomId,
      tittel: k.tittel, adresse: k.adresse, postnummer: k.postnummer, poststed: k.poststed,
      boligtype: k.boligtype, eieform: k.eieform, braI: k.braI, bra: k.bra, tomteareal: k.tomteareal, rom: k.rom, soverom: k.soverom,
      byggeaar: k.byggeaar, energimerke: k.energimerke, beskrivelse: k.beskrivelse,
      prisantydning: k.prisantydning, kjopesum: k.kjopesum, omkostninger: k.omkostninger, fellesgjeld: k.fellesgjeld, formuesverdi: k.formuesverdi,
      felleskostMnd: k.felleskostMnd, kommunaleAvgAar: k.kommunaleAvgAar, eiendomsskattAar: k.eiendomsskattAar,
      forsikringAar: k.forsikringAar, annetAar: k.annetAar,
      belaaningsgrad: k.belaaningsgrad, rente: k.rente, laanType: k.laanType, lopetidAar: k.lopetidAar,
      notat: k.notat,
      feltkilder,
      manglendeKostnader: manglendeKostnadsfelt(k).map((felt) => KOSTNADSFELT_NAVN[felt]),
      grunnlag: { kjopesum: kr(grunnlag.kjopesum), lopendePerAar: kr(grunnlag.lopendePerAar), laan: kr(grunnlag.laan) },
      scenarier: scenarier.map(scenarioUt),
    };
  }

  const kortTekst = z.string().max(200).nullable().optional();
  const heltall = z.number().int().min(0).max(MAKS_BELOP).nullable().optional();
  const belopFelt = heltall;

  // Fakta om boligen, slik de står i annonsen.
  const faktaSkjema = {
    tittel: kortTekst, postnummer: kortTekst, poststed: kortTekst,
    boligtype: kortTekst.describe("F.eks. Leilighet, Enebolig, Tomannsbolig, Rekkehus"),
    eieform: kortTekst.describe("F.eks. Eier (Selveier), Andel, Aksje"),
    braI: heltall.describe("Internt bruksareal i m²"), bra: heltall.describe("Bruksareal i m²"), tomteareal: heltall,
    rom: heltall, soverom: heltall.describe("Bare soverom som er godkjent for varig opphold"),
    byggeaar: heltall, energimerke: kortTekst.describe("Bokstav A til G"),
    beskrivelse: z.string().max(20_000).nullable().optional(),
    prisantydning: belopFelt, omkostninger: belopFelt, fellesgjeld: belopFelt, formuesverdi: belopFelt,
    felleskostMnd: belopFelt.describe("Felleskostnader per måned"),
    kommunaleAvgAar: belopFelt.describe("Kommunale avgifter per år"),
    eiendomsskattAar: belopFelt.describe("Eiendomsskatt per år"),
  };
  // Det eierne selv bestemmer for kalkylen.
  const eierSkjema = {
    kjopesum: belopFelt.describe("Antatt kjøpesum. Tom betyr at prisantydningen brukes."),
    forsikringAar: belopFelt, annetAar: belopFelt.describe("Andre løpende kostnader per år"),
    belaaningsgrad: z.number().min(0).max(100).nullable().optional().describe("Prosent. Tom betyr standard fra innstillingene."),
    rente: z.number().min(0).max(100).nullable().optional().describe("Prosent. Tom betyr standard fra innstillingene."),
    laanType: z.enum(LAAN_TYPER).optional(),
    lopetidAar: z.number().int().min(1).max(50).nullable().optional(),
    notat: z.string().max(20_000).nullable().optional().describe("Vurderingen: hvorfor boligen er aktuell, hva som må sjekkes, hva som er gjettet"),
  };

  const utenUdefinerte = (felter: Record<string, unknown>) =>
    Object.fromEntries(Object.entries(felter).filter(([, verdi]) => verdi !== undefined)) as Record<string, string | number | null>;

  async function krevFinnKvote() {
    const siden = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const hentet = await prisma.kandidat.count({ where: { hentet: { gte: siden } } });
    if (hentet >= MAKS_FINN_HENT_PER_DOGN) {
      throw new Brukerfeil(`Det er hentet ${hentet} annonser fra FINN det siste døgnet, og grensen er ${MAKS_FINN_HENT_PER_DOGN}. Prøv igjen senere, eller bruk legg_til_kandidat med det du har lest selv.`);
    }
  }

  const FINN_HENT_FEIL = {
    ugyldig_lenke: "Det ser ikke ut som en FINN-lenke eller finnkode.",
    ikke_funnet: "Fant ikke annonsen. Den kan være fjernet.",
    blokkert: "FINN slapp ikke serveren inn. Bruk legg_til_kandidat med det du har lest i annonsen selv.",
    feil: "Fikk ikke hentet annonsen. Bruk legg_til_kandidat med det du har lest i annonsen selv.",
  } as const;

  verktoy(
    "list_kandidater",
    "Lister boliger som vurderes for kjøp, med nøkkeltall fra det beste scenariet. Uten status vises alle unntatt forkastede; bruk status «alle» for å se hva som allerede er vurdert eller forkastet før du foreslår nye boliger.",
    { status: z.enum([...KANDIDAT_STATUSER, "alle"]).optional() },
    {},
    async ({ status }) =>
      (await hentKandidatliste(prisma, { status })).map(({ kandidat: k, beste }) => ({
        id: k.id, status: k.status, adresse: k.adresse, poststed: k.poststed, finnkode: k.finnkode, lenke: finnLenke(k.finnkode),
        boligtype: k.boligtype, eieform: k.eieform, braI: k.braI, soverom: k.soverom, byggeaar: k.byggeaar,
        prisantydning: k.prisantydning, kjopesum: k.kjopesum, lagtInn: iso(k.opprettet),
        besteScenario: beste && {
          navn: beste.navn, oppussing: kr(beste.kalkyle.oppussing), verdiEtter: kr(beste.verdiEtter), verdiEtterErGjettet: beste.verdiEtterGjettet,
          fortjenesteSalg: kr(beste.kalkyle.salg.fortjeneste), nettoYieldProsent: beste.kalkyle.leie.nettoYield, leieErGjettet: beste.leieGjettet,
        },
      }))
  );

  verktoy(
    "hent_kandidat",
    "Henter alt om én kandidat: fakta fra annonsen, hvor hvert felt kommer fra, kostnader som mangler, og kalkylen for hvert scenario (salg og utleie, med stresstest). Tall merket som gjettet er appens egne gjetninger og må ikke omtales som fakta.",
    { kandidatId: idSkjema },
    {},
    async ({ kandidatId }) => kandidatUt(kandidatId)
  );

  verktoy(
    "legg_til_kandidat_fra_finn",
    "Lagrer en bolig som kandidat ved å hente annonsen fra FINN. Tar én FINN-lenke eller finnkode om gangen, og bare boliger som passer kjøpskriteriene. Finnes annonsen fra før, returneres den eksisterende kandidaten.",
    { lenke: z.string().min(1).max(500).describe("Lenke til annonsen på finn.no, eller bare finnkoden"), notat: eierSkjema.notat },
    { skriver: true },
    async ({ lenke, notat }) => {
      const finnkode = finnkodeFra(lenke);
      if (!finnkode) throw new Brukerfeil(FINN_HENT_FEIL.ugyldig_lenke);
      const finnes = await prisma.kandidat.findUnique({ where: { finnkode }, select: { id: true } });
      if (finnes) return { fantesFraFor: true, kandidat: await kandidatUt(finnes.id) };

      await krevFinnKvote();
      const hentet = await hentFinn(finnkode);
      if (!hentet.ok) throw new Brukerfeil(FINN_HENT_FEIL[hentet.grunn]);
      const utkast = tolkFinnHtml(hentet.html);
      if (utkast.fakta.adresse == null && utkast.fakta.prisantydning == null) throw new Brukerfeil(FINN_HENT_FEIL.feil);
      const { id, fantes } = await opprettKandidat(prisma, { utkast: { ...utkast, finnkode }, kilde: "finn", brukerId: bruker.id });
      if (!fantes && notat) await oppdaterKandidat(prisma, id, { notat });
      return { fantesFraFor: fantes, manglerIAnnonsen: utkast.mangler, kandidat: await kandidatUt(id) };
    }
  );

  verktoy(
    "legg_til_kandidat",
    "Lagrer en bolig som kandidat med fakta du selv har lest i annonsen. Brukes når legg_til_kandidat_fra_finn ikke får hentet annonsen, eller boligen ikke ligger på FINN. Oppgi bare tall som står i annonsen; la resten stå tomt. Finnes finnkoden fra før, returneres den eksisterende kandidaten uendret.",
    { adresse: z.string().min(1).max(200), finnkode: z.string().regex(/^\d{6,12}$/).optional(), ...faktaSkjema, notat: eierSkjema.notat },
    { skriver: true },
    async ({ adresse, finnkode, notat, ...fakta }) => {
      const utkast = { finnkode: finnkode ?? null, fakta: { adresse, ...utenUdefinerte(fakta) } as Partial<KandidatFakta>, mangler: [] };
      // Med finnkode merkes feltene som hentet fra FINN, så «Oppdater fra FINN» i appen kan rette dem senere.
      const { id, fantes } = await opprettKandidat(prisma, { utkast, kilde: finnkode ? "finn" : "manuell", brukerId: bruker.id });
      if (!fantes && notat) await oppdaterKandidat(prisma, id, { notat });
      return { fantesFraFor: fantes, kandidat: await kandidatUt(id) };
    }
  );

  verktoy(
    "oppdater_kandidat",
    "Endrer felt på en kandidat: fakta, antatt kjøpesum, lån og notat. Bare feltene du oppgir endres; null tømmer et felt. Felt du endrer regnes som satt av eierne og overskrives ikke ved ny henting fra FINN.",
    { kandidatId: idSkjema, adresse: z.string().min(1).max(200).optional(), ...faktaSkjema, ...eierSkjema },
    { skriver: true },
    async ({ kandidatId, ...felter }) => {
      await oppdaterKandidat(prisma, kandidatId, utenUdefinerte(felter));
      return kandidatUt(kandidatId);
    }
  );

  verktoy(
    "oppdater_kandidat_fra_finn",
    "Henter annonsen på nytt fra FINN og oppdaterer kandidaten, f.eks. ved prisendring. Felt eierne har endret selv røres ikke.",
    { kandidatId: idSkjema },
    { skriver: true },
    async ({ kandidatId }) => {
      const rad = await prisma.kandidat.findUnique({ where: { id: kandidatId }, select: { finnkode: true } });
      if (!rad) throw new Brukerfeil(KANDIDAT_FEIL);
      if (!rad.finnkode) throw new Brukerfeil("Kandidaten har ingen finnkode.");
      await krevFinnKvote();
      const hentet = await hentFinn(rad.finnkode);
      if (!hentet.ok) throw new Brukerfeil(FINN_HENT_FEIL[hentet.grunn]);
      const utkast = tolkFinnHtml(hentet.html);
      if (utkast.fakta.adresse == null && utkast.fakta.prisantydning == null) throw new Brukerfeil(FINN_HENT_FEIL.feil);
      // FINN kan sende oss til en annen annonse; da skal ikke kandidaten overskrives med den.
      if (utkast.finnkode != null && utkast.finnkode !== rad.finnkode) throw new Brukerfeil("Den hentede annonsen har en annen FINN-kode enn kandidaten. Ingenting er endret.");
      const { endret } = await oppdaterFraUtkast(prisma, kandidatId, utkast);
      return { endredeFelt: endret, kandidat: await kandidatUt(kandidatId) };
    }
  );

  verktoy(
    "sett_kandidatstatus",
    "Setter status på en kandidat: ny, vurderes, bud_lagt eller forkastet. Skriv begrunnelsen i notatet når noe forkastes. «Kjøpt» settes bare i appen, når kandidaten gjøres om til eiendom.",
    { kandidatId: idSkjema, status: z.enum(["ny", "vurderes", "bud_lagt", "forkastet"]) },
    { skriver: true },
    async ({ kandidatId, status }) => {
      await settKandidatStatus(prisma, kandidatId, status);
      return { ok: true };
    }
  );

  verktoy("slett_kandidat", "Sletter en kandidat med alle scenarier. Forkast heller (sett_kandidatstatus) hvis boligen er vurdert, så den ikke foreslås på nytt.", { kandidatId: idSkjema }, { sletter: true }, async ({ kandidatId }) => {
    await slettKandidat(prisma, kandidatId);
    return { ok: true };
  });

  verktoy(
    "list_oppussingspakker",
    "Viser eiernes priskatalog for oppussing (kjøkken, bad, gulv osv.) med enhet og enhetspris. Bruk disse i sett_scenariopost i stedet for egne anslag på oppussingskostnad.",
    {},
    {},
    async () =>
      (await hentPakker(prisma, { kunAktive: true })).map((p) => ({
        id: p.id, navn: p.navn, enhet: p.enhet, enhetTekst: PAKKE_ENHET_LABELS[p.enhet] ?? p.enhet, enhetspris: p.enhetspris,
        standardMengde: p.standardMengde, mengdeFolgerAreal: p.mengdeFraAreal,
      }))
  );

  async function kandidatIdForScenario(scenarioId: number): Promise<number> {
    const scenario = await prisma.scenario.findUnique({ where: { id: scenarioId }, select: { kandidatId: true } });
    if (!scenario) throw new Brukerfeil(`${SCENARIO_FEIL} Bruk hent_kandidat for å se scenariene.`);
    return scenario.kandidatId;
  }

  verktoy(
    "opprett_scenario",
    "Lager et nytt oppussingsscenario på en kandidat, f.eks. «Bare kjøkken» ved siden av «Kjøkken og bad». Kan kopiere et eksisterende scenario som utgangspunkt.",
    { kandidatId: idSkjema, navn: z.string().min(1).max(100), kopierFraScenarioId: idSkjema.optional() },
    { skriver: true },
    async ({ kandidatId, navn, kopierFraScenarioId }) => {
      const { id } = await opprettScenario(prisma, kandidatId, navn, kopierFraScenarioId);
      return { scenarioId: id, kandidat: await kandidatUt(kandidatId) };
    }
  );

  verktoy(
    "oppdater_scenario",
    "Endrer et scenario: navn, byggetid i måneder, antatt verdi etter oppussing og månedsleie. Verdi og leie som står tomme gjettes av appen (verdi = kjøpesum + oppussing). Sett dem bare når du har grunnlag, f.eks. sammenlignbare salg, og skriv grunnlaget i kandidatens notat.",
    {
      scenarioId: idSkjema, navn: z.string().min(1).max(100).optional(), byggetidMnd: z.number().min(0).max(120).optional(),
      verdiEtter: belopFelt.describe("Antatt salgsverdi etter oppussing. null = la appen gjette."),
      leieMnd: belopFelt.describe("Antatt månedsleie. null = la appen gjette ut fra areal."),
    },
    { skriver: true },
    async ({ scenarioId, navn, byggetidMnd, verdiEtter, leieMnd }) => {
      const kandidatId = await kandidatIdForScenario(scenarioId);
      await oppdaterScenario(prisma, scenarioId, { navn, byggetidMnd, verdiEtter, leieMnd });
      return kandidatUt(kandidatId);
    }
  );

  verktoy(
    "sett_scenariopost",
    "Krysser av en oppussingspakke i et scenario, endrer mengde eller pris, eller fjerner krysset. Uten mengde og enhetspris brukes pakkens standard (mengden følger boligens areal der pakken er satt opp slik).",
    {
      scenarioId: idSkjema, pakkeId: idSkjema.describe("Fra list_oppussingspakker"),
      mengde: z.number().positive().optional(), enhetspris: z.number().int().min(0).max(MAKS_BELOP).optional(),
      fjern: z.boolean().default(false).describe("true fjerner pakken fra scenariet"),
    },
    { skriver: true },
    async ({ scenarioId, pakkeId, mengde, enhetspris, fjern }) => {
      const kandidatId = await kandidatIdForScenario(scenarioId);
      if (fjern) {
        await settScenarioPost(prisma, scenarioId, pakkeId, null);
        return kandidatUt(kandidatId);
      }
      const [pakke, kandidat, eksisterende] = await Promise.all([
        prisma.oppussingspakke.findUnique({ where: { id: pakkeId } }),
        prisma.kandidat.findUnique({ where: { id: kandidatId }, select: { braI: true } }),
        prisma.scenarioPost.findUnique({ where: { scenarioId_pakkeId: { scenarioId, pakkeId } } }),
      ]);
      if (!pakke) throw new Brukerfeil(`${PAKKE_FEIL} Bruk list_oppussingspakker.`);
      // Som i appen: mangler arealet mengden skal følge, foreslås 1.
      await settScenarioPost(prisma, scenarioId, pakkeId, {
        mengde: mengde ?? eksisterende?.mengde ?? (forslagMengde(pakke, kandidat?.braI ?? null) || 1),
        enhetspris: enhetspris ?? eksisterende?.enhetspris ?? pakke.enhetspris,
      });
      return kandidatUt(kandidatId);
    }
  );

  verktoy("slett_scenario", "Sletter et scenario. En kandidat må ha minst ett.", { scenarioId: idSkjema }, { sletter: true }, async ({ scenarioId }) => {
    await slettScenario(prisma, scenarioId);
    return { ok: true };
  });

  verktoy(
    "hent_kjopskriterier",
    "Viser hva som gjør en bolig aktuell for selskapet: eieform, type oppussing, hva som teller som areal og soverom, krav til fortjeneste. Les dette før du leter etter, vurderer eller foreslår boliger.",
    {},
    {},
    async () => hentKjopskriterier(prisma)
  );

  verktoy(
    "oppdater_kjopskriterier",
    "Erstatter hele teksten med kjøpskriterier. Gjelder alle eierne og alle framtidige samtaler, så hent gjeldende tekst først, endre bare det eieren ba om, og vis endringen før du lagrer. Kun eiere.",
    { tekst: z.string().max(MAKS_KJOPSKRITERIER) },
    { skriver: true },
    async ({ tekst }) => {
      krevEier();
      await oppdaterKjopskriterier(prisma, tekst);
      return hentKjopskriterier(prisma);
    }
  );

  // ---------- Dokumenter, henvendelser, innstillinger ----------

  verktoy("list_dokumenter", "Lister dokumentene som er lastet opp på en eiendom (navn, kategori, størrelse). Selve filene kan ikke hentes eller lastes opp her.", { eiendomId: idSkjema }, {},
    async ({ eiendomId }) => {
      await krevEiendom(eiendomId);
      return (await hentDokumenterForEiendom(prisma, eiendomId)).map((d) => ({
        id: d.id, navn: d.navn, kategori: d.kategori, mimeType: d.mimeType, storrelseByte: d.storrelse, opplastet: iso(d.opprettet), delprosjekt: d.delprosjektNavn, opplastetAv: d.opplastetAvNavn,
      }));
    }
  );

  verktoy("list_henvendelser", "Lister henvendelser fra kontaktskjemaet på nettsiden, nyeste først.", { kunUleste: z.boolean().default(false), maks: z.number().int().min(1).max(200).default(50) }, {},
    async ({ kunUleste, maks }) =>
      (await prisma.henvendelse.findMany({ where: kunUleste ? { lest: false } : {}, orderBy: { opprettet: "desc" }, take: maks })).map((h) => ({
        id: h.id, mottatt: h.opprettet.toISOString(), lest: h.lest, navn: h.navn, epost: h.epost, telefon: h.telefon, adresse: h.adresse, tilstand: h.tilstand, melding: h.melding,
      }))
  );

  verktoy("marker_henvendelse_lest", "Markerer en henvendelse som lest eller ulest.", { henvendelseId: idSkjema, lest: z.boolean().default(true) }, { skriver: true }, async ({ henvendelseId, lest }) => {
    const resultat = await prisma.henvendelse.updateMany({ where: { id: henvendelseId }, data: { lest } });
    if (resultat.count === 0) throw new Brukerfeil("Fant ikke henvendelsen.");
    return { ok: true };
  });

  verktoy("hent_innstillinger", "Viser fordelingsnøkkelen for fortjeneste: prosent etter arbeidstimer og etter kapital. Resten deles likt.", {}, {}, async () => hentInnstilling(prisma));

  verktoy(
    "oppdater_innstillinger",
    "Endrer fordelingsnøkkelen for fortjeneste. Påvirker fortjenesteberegningen for alle eiendommer. Kun eiere.",
    { arbeidstimerAndelProsent: z.number().min(0).max(100), kapitalAndelProsent: z.number().min(0).max(100) },
    { skriver: true },
    async (input) => {
      krevEier();
      await oppdaterInnstilling(prisma, input);
      return hentInnstilling(prisma);
    }
  );

  return navnPaaVerktoy;
}
