import type { Prisma, PrismaClient } from "@/app/generated/prisma/client";
import { DAGSPLAN_BRUKER_FEIL, DAGSPLAN_FEIL, DAGSPLAN_OPPGAVE_FEIL, DAGSPLAN_TIMER_FEIL, erGyldigeTimer, foreslaTimer } from "./dagsplan";

// Endringer i dagsplanen der flere valg settes i ett kall (brukes av MCP-verktøyene).
// Tavlen i admin setter ett valg om gangen og bruker lib/dagsplan.ts.
//
// «Gjør ferdig» eller «jobb videre» er felles for alle på oppgaven den dagen. Her endres
// det aldri for andre uten at `gjorFerdig` er sendt uttrykkelig til endrePlanrad.

// En feil som kan vises til brukeren.
export class PlanvalgFeil extends Error {}

export const TIMER_OG_FERDIG_FEIL = "Timer kan bare settes når oppgaven skal jobbes videre på. Skal den gjøres ferdig, regnes timene ut fra det som er igjen.";

type Valg = { gjorFerdig?: boolean; timer?: number };
type Tx = Prisma.TransactionClient;

const OPPGAVEFELT = { estimerteTimer: true, prosentFerdig: true, status: true } as const;

// Timer alene betyr «jobb videre».
function tolkValg({ gjorFerdig, timer }: Valg): boolean | undefined {
  if (timer !== undefined && !erGyldigeTimer(timer)) throw new PlanvalgFeil(DAGSPLAN_TIMER_FEIL);
  if (timer !== undefined && gjorFerdig === true) throw new PlanvalgFeil(TIMER_OG_FERDIG_FEIL);
  return gjorFerdig ?? (timer !== undefined ? false : undefined);
}

function konflikt(andre: Array<{ gjorFerdig: boolean; bruker: { navn: string } }>): PlanvalgFeil {
  const navn = andre.map((a) => a.bruker.navn).join(", ");
  return new PlanvalgFeil(
    `${navn} står allerede på oppgaven den dagen med «${andre[0].gjorFerdig ? "gjør ferdig" : "jobb videre"}», og valget er felles for alle på oppgaven. ` +
      "Ingenting er endret. Vil brukeren endre det for alle, bruk oppdater_dagsplan med gjorFerdig på en av radene."
  );
}

async function krevBruker(tx: Tx, brukerId: number) {
  if (!(await tx.adminUser.findUnique({ where: { id: brukerId }, select: { id: true } }))) throw new PlanvalgFeil(DAGSPLAN_BRUKER_FEIL);
}

const rader = (tx: Tx, dato: Date, oppgaveId: number) =>
  tx.planlagtArbeid.findMany({ where: { dato, oppgaveId }, orderBy: { id: "asc" }, include: { bruker: { select: { navn: true } } } });

// Setter en person på en oppgave en dag. Står personen der fra før, endres ingenting.
export async function leggTilMedValg(
  prisma: PrismaClient,
  { dato, oppgaveId, brukerId, ...valg }: { dato: Date; oppgaveId: number; brukerId: number } & Valg
): Promise<{ radId: number; fantes: boolean }> {
  const onsket = tolkValg(valg);
  return prisma.$transaction(async (tx) => {
    const oppgave = await tx.oppgave.findUnique({ where: { id: oppgaveId }, select: OPPGAVEFELT });
    if (!oppgave) throw new PlanvalgFeil(DAGSPLAN_OPPGAVE_FEIL);
    await krevBruker(tx, brukerId);

    const andre = await rader(tx, dato, oppgaveId);
    const egen = andre.find((r) => r.brukerId === brukerId);
    if (egen) return { radId: egen.id, fantes: true };
    if (andre.length > 0 && onsket !== undefined && andre[0].gjorFerdig !== onsket) throw konflikt(andre);

    const gjorFerdig = onsket ?? andre[0]?.gjorFerdig ?? true;
    const timer = gjorFerdig ? null : (valg.timer ?? foreslaTimer({ ...oppgave, ferdig: oppgave.status === "ferdig" }, andre.length + 1));
    const rad = await tx.planlagtArbeid.create({ data: { dato, oppgaveId, brukerId, gjorFerdig, timer }, select: { id: true } });
    return { radId: rad.id, fantes: false };
  });
}

// Endrer person, valg og timer på en rad. Enten går alt gjennom, eller så endres ingenting.
export async function endrePlanrad(prisma: PrismaClient, radId: number, { brukerId, ...valg }: { brukerId?: number } & Valg): Promise<void> {
  const onsket = tolkValg(valg);
  await prisma.$transaction(async (tx) => {
    const rad = await tx.planlagtArbeid.findUnique({ where: { id: radId }, include: { oppgave: { select: OPPGAVEFELT } } });
    if (!rad) throw new PlanvalgFeil(DAGSPLAN_FEIL);
    const alle = await rader(tx, rad.dato, rad.oppgaveId);
    const andre = alle.filter((r) => r.id !== radId);

    if (brukerId !== undefined && brukerId !== rad.brukerId) {
      await krevBruker(tx, brukerId);
      const opptatt = andre.find((r) => r.brukerId === brukerId);
      if (opptatt) throw new PlanvalgFeil(`${opptatt.bruker.navn} står allerede på oppgaven den dagen. Bruk fjern_fra_dagsplan hvis raden skal bort.`);
      await tx.planlagtArbeid.update({ where: { id: radId }, data: { brukerId } });
    }

    if (onsket !== undefined && onsket !== rad.gjorFerdig) {
      if (valg.gjorFerdig === undefined && andre.length > 0) throw konflikt(andre);
      const forslag = onsket ? null : foreslaTimer({ ...rad.oppgave, ferdig: rad.oppgave.status === "ferdig" }, alle.length);
      for (const r of alle) {
        await tx.planlagtArbeid.update({ where: { id: r.id }, data: { gjorFerdig: onsket, ...(onsket || r.timer != null ? {} : { timer: forslag }) } });
      }
    }
    if (valg.timer !== undefined) await tx.planlagtArbeid.update({ where: { id: radId }, data: { timer: valg.timer } });
  });
}
