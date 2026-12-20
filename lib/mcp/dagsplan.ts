import { z } from "zod";
import { beregnDagsplan, DAGSPLAN_FEIL, fjernFraDagsplan, hentDagsplan } from "@/lib/dagsplan";
import { endrePlanrad, leggTilMedValg, PlanvalgFeil } from "@/lib/dagsplanValg";
import { hentOppgaver, tilOppgaveKort } from "@/lib/oppgave";
import { hentTilgjengelighetForPeriode } from "@/lib/tilgjengelighet";
import { Brukerfeil, datoSkjema, idSkjema, osloIDag, tilDato, type Verktoysett } from "./felles";

const FELLES_VALG = "Valget er felles for alle som står på oppgaven den dagen.";
const timerSkjema = z.number().min(0).max(24).optional().describe("Timer denne dagen når oppgaven jobbes videre på. Kan ikke brukes sammen med gjorFerdig: true.");

const plan = <T>(handling: () => Promise<T>) =>
  handling().catch((err) => {
    throw err instanceof PlanvalgFeil ? new Brukerfeil(err.message) : err;
  });

export function registrerDagsplanverktoy({ prisma, verktoy, finnBruker }: Verktoysett) {
  verktoy(
    "hent_dagsplan",
    "Viser planen for én dag: hvem som skal jobbe på hvilke oppgaver, timer per person, kapasitet og om noen er overbooket. " +
      "gjorFerdig = oppgaven skal gjøres ferdig den dagen, ellers jobbes det videre på den. ukjenteTimer er rader uten timetall, som ikke er med i summen.",
    { dato: datoSkjema.optional().describe("åååå-mm-dd. Utelat for i dag.") },
    {},
    async ({ dato }) => {
      const dag = dato ?? osloIDag();
      const dagDato = tilDato(dag);
      const [oppgaveRader, brukere, tilgRader, planRader] = await Promise.all([
        hentOppgaver(prisma),
        prisma.adminUser.findMany({ orderBy: { navn: "asc" }, select: { id: true, navn: true } }),
        hentTilgjengelighetForPeriode(prisma, dagDato, dagDato),
        hentDagsplan(prisma, dagDato),
      ]);
      const oppgaver = new Map(oppgaveRader.map(tilOppgaveKort).map((o) => [o.id, o]));
      const personer = beregnDagsplan(
        planRader,
        new Map([...oppgaver].map(([id, o]) => [id, { estimerteTimer: o.estimerteTimer, prosentFerdig: o.prosentFerdig, ferdig: o.status === "ferdig" }])),
        tilgRader.map((t) => ({ brukerId: t.brukerId, dato: dag, status: t.status, fraKl: t.fraKl, tilKl: t.tilKl })),
        brukere.map((b) => b.id)
      );
      const navn = new Map(brukere.map((b) => [b.id, b.navn]));
      return {
        dato: dag,
        personer: personer.map((p) => ({
          person: navn.get(p.brukerId), planlagteTimer: p.planlagt, kapasitetTimer: p.kapasitet, overbooket: p.overbooket, ukjenteTimer: p.ukjente,
          rader: p.rader.map((r) => {
            const o = oppgaver.get(r.oppgaveId)!;
            return { radId: r.id, oppgaveId: r.oppgaveId, oppgave: o.tittel, hus: o.eiendomTittel, gjorFerdig: r.gjorFerdig, timer: r.timerDenneDagen, alleredeFerdig: r.ferdig };
          }),
        })),
      };
    }
  );

  verktoy(
    "legg_til_i_dagsplan",
    `Setter en person på en oppgave en dag. Bruk list_oppgaver for oppgaveId. Uten valg gjelder det de andre på oppgaven har, ellers «gjør ferdig». timer alene betyr «jobb videre». ${FELLES_VALG} ` +
      "Er det i strid med det andre har, endres ingenting, og svaret sier hvem det gjelder.",
    {
      dato: datoSkjema,
      oppgaveId: idSkjema,
      person: z.string().max(100).describe("Fornavn, som i list_brukere"),
      gjorFerdig: z.boolean().optional().describe("true = skal gjøres ferdig den dagen. false = jobb videre."),
      timer: timerSkjema,
    },
    { skriver: true },
    async ({ dato, oppgaveId, person, gjorFerdig, timer }) => {
      const bruker = await finnBruker(person);
      const { radId, fantes } = await plan(() => leggTilMedValg(prisma, { dato: tilDato(dato), oppgaveId, brukerId: bruker.id, gjorFerdig, timer }));
      return fantes ? { radId, merknad: `${bruker.navn} stod allerede på oppgaven den dagen. Ingenting er endret; bruk oppdater_dagsplan.` } : { radId, person: bruker.navn, dato };
    }
  );

  verktoy(
    "oppdater_dagsplan",
    `Endrer en rad i dagsplanen: person, om oppgaven skal gjøres ferdig, eller timer. Felt som utelates, står urørt. ${FELLES_VALG} ` +
      "Sendes gjorFerdig, endres det derfor for alle på oppgaven: sjekk med brukeren når andre står der.",
    { radId: idSkjema.describe("Fra hent_dagsplan"), person: z.string().max(100).optional().describe("Flytt raden til denne personen"), gjorFerdig: z.boolean().optional(), timer: timerSkjema },
    { skriver: true },
    async ({ radId, person, gjorFerdig, timer }) => {
      if (person === undefined && gjorFerdig === undefined && timer === undefined) throw new Brukerfeil("Oppgi hva som skal endres.");
      const brukerId = person === undefined ? undefined : (await finnBruker(person)).id;
      await plan(() => endrePlanrad(prisma, radId, { brukerId, gjorFerdig, timer }));
      return { ok: true };
    }
  );

  verktoy("fjern_fra_dagsplan", "Tar en person av en oppgave i dagsplanen. Selve oppgaven blir stående.", { radId: idSkjema.describe("Fra hent_dagsplan") }, { sletter: true }, async ({ radId }) => {
    if (!(await prisma.planlagtArbeid.findUnique({ where: { id: radId }, select: { id: true } }))) throw new Brukerfeil(DAGSPLAN_FEIL);
    await fjernFraDagsplan(prisma, radId);
    return { ok: true };
  });
}
