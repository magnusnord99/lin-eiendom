import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { hentTilgjengelighetForPeriode, tellLedigePerDag } from "@/lib/tilgjengelighet";
import { hentArbeidshendelserForPeriode } from "@/lib/arbeidshendelse";
import { hentOppgaver, oppgavePeriode, tilOppgaveKort } from "@/lib/oppgave";
import type { PlanOppgave } from "@/lib/kalenderplan";
import KalenderGrid from "./KalenderGrid";

export const dynamic = "force-dynamic";

// Same idiom as `dagensDatoOslo()` in TimeregistreringPanel.tsx/UtgiftPanel.tsx/KapitalPanel.tsx
// and the Dokumenter page: the Oslo calendar date, used as a fallback when the
// `?dato=` search param is missing or invalid.
function dagensDatoOslo(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Oslo" }).format(new Date());
}

// Same validation idiom as `registrerTimerAction`/`registrerUtgiftAction` (and this
// feature's own `settTilgjengelighetAction`/`opprettArbeidshendelseAction`): a regex
// format check alone would accept `2026-13-01` or `2026-02-31` syntactically, so an
// exact round-trip through `Date` (which normalizes out-of-range months/days into a
// *different* calendar date) is what actually catches those.
function erGyldigDatoStreng(verdi: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(verdi)) {
    return false;
  }
  const dato = new Date(`${verdi}T00:00:00.000Z`);
  return !Number.isNaN(dato.getTime()) && dato.toISOString().slice(0, 10) === verdi;
}

// `Tilgjengelighet.dato`/`Arbeidshendelse.dato` are plain user-entered dates stored as
// midnight-UTC (same convention as `Utgift.dato` etc. — see the Dokumenter page's note
// on why that's *not* true of real timestamps like `Dokument.opprettet`), so truncating
// the ISO string is the correct, timezone-safe way back to the `YYYY-MM-DD` key.
function tilDatoNokkel(dato: Date): string {
  return dato.toISOString().slice(0, 10);
}

export default async function KalenderPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const datoParam = params.dato;
  const visningParam = params.visning;

  // A repeated `?dato=` query param arrives as an array — treat that as invalid,
  // same as any other validation failure, and fall back to today.
  const anker =
    typeof datoParam === "string" && erGyldigDatoStreng(datoParam) ? datoParam : dagensDatoOslo();

  // Whitelist exactly "maned"/"uke" — anything else (missing, repeated-array, typo)
  // defaults to "maned". This only decides which of the already-fetched date-keys
  // KalenderGrid renders on first paint; it never changes what gets fetched above.
  const initialVisning: "maned" | "uke" = visningParam === "uke" ? "uke" : "maned";
  // Samme hvitelisting for planleggingsmodus (`?modus=planlegg`).
  const initialModus: "vanlig" | "planlegg" = params.modus === "planlegg" ? "planlegg" : "vanlig";

  const [aar, maaned] = anker.split("-").map(Number);

  // The anchor's month is always what gets fetched/displayed — there is no separate
  // `?maned=` param (see plan review notes).
  const manedStart = new Date(Date.UTC(aar, maaned - 1, 1));
  const manedSlutt = new Date(Date.UTC(aar, maaned, 0)); // day 0 of next month = last day of this month

  // Pad to full Monday-start weeks (Norwegian convention). getUTCDay() is 0=Sun..6=Sat;
  // shifting by +6 mod 7 remaps it to 0=Mon..6=Sun.
  const startUkedag = (manedStart.getUTCDay() + 6) % 7;
  const sluttUkedag = (manedSlutt.getUTCDay() + 6) % 7;

  const gridStart = new Date(manedStart);
  gridStart.setUTCDate(gridStart.getUTCDate() - startUkedag);

  const gridSlutt = new Date(manedSlutt);
  gridSlutt.setUTCDate(gridSlutt.getUTCDate() + (6 - sluttUkedag));

  // Since the anchor always falls inside [manedStart, manedSlutt] and the padding only
  // extends outward to whole weeks, the anchor's own Mon–Sun week is always a subset of
  // this range — which is what makes the week-view toggle a safe pure client-side re-slice.
  const gridDatoer: string[] = [];
  for (const d = new Date(gridStart); d <= gridSlutt; d.setUTCDate(d.getUTCDate() + 1)) {
    gridDatoer.push(tilDatoNokkel(d));
  }

  const [session, tilgjengelighetRader, arbeidshendelseRader, oppgaveRader, boliger] = await Promise.all([
    getServerSession(authOptions),
    // Én dag ekstra på hver side: da ser kalenderen om en markering fortsetter utenfor
    // de viste ukene, og gir ikke et håndtak der stripen egentlig ikke slutter.
    hentTilgjengelighetForPeriode(prisma, new Date(gridStart.getTime() - 86_400_000), new Date(gridSlutt.getTime() + 86_400_000)),
    hentArbeidshendelserForPeriode(prisma, gridStart, gridSlutt),
    hentOppgaver(prisma),
    prisma.bolig.findMany({ orderBy: { tittel: "asc" }, select: { id: true, tittel: true } }),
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

  // Uferdige oppgaver med start/ferdig (eller som pågår) som har minst én dag i rutenettet.
  const iDag = dagensDatoOslo();
  const forsteDag = gridDatoer[0];
  const sisteDag = gridDatoer[gridDatoer.length - 1];
  // Resten av de uferdige oppgavene tegnes ikke, men telles i planleggingsmodusen.
  const andrePlanOppgaver: PlanOppgave[] = [];
  const oppgaver = oppgaveRader.flatMap((rad) => {
    if (rad.status === "ferdig") return [];
    const kort = tilOppgaveKort(rad);
    const periode = oppgavePeriode(kort, iDag);
    if (!periode || periode.til < forsteDag || periode.fra > sisteDag) {
      andrePlanOppgaver.push({
        id: kort.id,
        tittel: kort.tittel,
        start: kort.start,
        frist: kort.frist,
        estimerteTimer: kort.estimerteTimer,
        ansvarligIder: kort.ansvarlige.map((a) => a.id),
      });
      return [];
    }
    return [
      {
        id: kort.id,
        tittel: kort.tittel,
        eiendomId: kort.eiendomId,
        eiendomTittel: kort.eiendomTittel,
        delprosjektNavn: kort.delprosjektNavn,
        status: kort.status,
        start: kort.start,
        frist: kort.frist,
        fra: periode.fra,
        til: periode.til,
        forfalt: kort.frist != null && kort.frist < iDag,
        ansvarlige: kort.ansvarlige,
        estimerteTimer: kort.estimerteTimer,
      },
    ];
  });

  const ledigTelling = tellLedigePerDag(
    tilgjengelighet.filter((rad) => rad.dato >= forsteDag && rad.dato <= sisteDag).map((rad) => ({ dato: rad.dato, status: rad.status }))
  );

  const naavaerendeBrukerId = session?.user?.id ? Number(session.user.id) : null;

  return (
    <div>
      <h1 className="text-2xl font-bold text-[var(--foreground)] mb-6">Kalender</h1>
      <KalenderGrid
        anker={anker}
        initialVisning={initialVisning}
        initialModus={initialModus}
        iDag={iDag}
        gridDatoer={gridDatoer}
        boliger={boliger}
        tilgjengelighet={tilgjengelighet}
        arbeidshendelser={arbeidshendelser}
        oppgaver={oppgaver}
        andrePlanOppgaver={andrePlanOppgaver}
        ledigTelling={ledigTelling}
        naavaerendeBrukerId={naavaerendeBrukerId}
      />
    </div>
  );
}
