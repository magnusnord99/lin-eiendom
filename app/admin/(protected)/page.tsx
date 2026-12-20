import { prisma } from "@/lib/prisma";
import { erOffentligSynlig, statusLabel, OFFENTLIG_SYNLIGE_STATUSER } from "@/lib/eiendom-status";
import {
  hentTotalInvestert,
  hentTotalUtgifterDenneManeden,
  hentEiendomOversikt,
} from "@/lib/dashboard";
import { hentKommendeArbeidshendelser } from "@/lib/arbeidshendelse";
import Link from "next/link";
import BoligLenke from "@/components/admin/BoligLenke";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { hentPlanForBruker } from "@/lib/dagsplan";
import { formaterTimer } from "@/lib/kalenderplan";
import TellOpp from "@/components/admin/TellOpp";
import DashboardHandleliste from "@/components/admin/DashboardHandleliste";
import { hentHandleliste } from "@/lib/handleliste";
import { dagensDatoOslo } from "./kalender/kalenderData";

export const dynamic = "force-dynamic";

const nok = new Intl.NumberFormat("nb-NO");

// Same idiom as `dagensDatoOslo()` in kalender/page.tsx, KapitalPanel.tsx,
// TimeregistreringPanel.tsx og UtgiftPanel.tsx: Oslo-kalenderdatoen, ikke UTC-datoen,
// avgjør hva "i dag" betyr, men lagrede `dato`-felt er UTC-midnatt.
function dagensDatoOsloSomUtcMidnatt(): Date {
  const datoNokkel = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Oslo" }).format(new Date());
  return new Date(`${datoNokkel}T00:00:00.000Z`);
}

function formaterNorskDato(dato: Date): string {
  const dag = String(dato.getUTCDate()).padStart(2, "0");
  const maned = String(dato.getUTCMonth() + 1).padStart(2, "0");
  const aar = dato.getUTCFullYear();
  return `${dag}.${maned}.${aar}`;
}

export default async function AdminDashboard() {
  const [totalt, salg, leie, synligOffentlig, totalInvestert, totalUtgifterDenneManeden] = await Promise.all([
    prisma.bolig.count(),
    prisma.bolig.count({ where: { type: "salg" } }),
    prisma.bolig.count({ where: { type: "leie" } }),
    prisma.bolig.count({ where: { status: { in: OFFENTLIG_SYNLIGE_STATUSER } } }),
    hentTotalInvestert(prisma),
    hentTotalUtgifterDenneManeden(prisma),
  ]);

  // Det den innloggede er satt opp på i dag og i morgen (fra «Planlegg dag»).
  const session = await getServerSession(authOptions);
  const iDagDato = dagensDatoOsloSomUtcMidnatt();
  const iMorgenDato = new Date(iDagDato.getTime() + 86_400_000);
  const minPlan = session?.user?.id ? await hentPlanForBruker(prisma, Number(session.user.id), iDagDato, iMorgenDato).catch(() => []) : [];
  const planDager = [
    { navn: "I dag", dato: iDagDato.toISOString().slice(0, 10) },
    { navn: "I morgen", dato: iMorgenDato.toISOString().slice(0, 10) },
  ]
    .map((dag) => ({ ...dag, rader: minPlan.filter((rad) => rad.dato === dag.dato) }))
    .filter((dag) => dag.rader.length > 0);

  const eiendomOversikt = await hentEiendomOversikt(prisma);
  const kommendeArbeidshendelser = await hentKommendeArbeidshendelser(
    prisma,
    dagensDatoOsloSomUtcMidnatt(),
    5
  );

  const iDagOslo = dagensDatoOslo();
  const handleliste = await hentHandleliste(prisma, iDagOslo, iDagOslo).catch(() => null);

  const sisteeBoliger = await prisma.bolig.findMany({
    orderBy: { opprettet: "desc" },
    take: 5,
  });

  return (
    <div>
      <div className="flex items-center justify-between mb-8">
        <h1 className="text-2xl font-bold text-[var(--foreground)]">Dashboard</h1>
        <div className="flex items-center gap-3">
          <Link
            href="/admin/timer"
            className="bg-[var(--primary)] text-white px-4 py-2 rounded-md text-sm font-medium hover:bg-[var(--primary-light)] transition-colors"
          >
            Før timer
          </Link>
          <Link
            href="/admin/oppgaver/planlegg"
            className="border border-[var(--border)] bg-[var(--card)] text-[var(--foreground)] px-4 py-2 rounded-md text-sm font-medium hover:bg-[var(--surface)] transition-colors"
          >
            Planlegg dag
          </Link>
          <Link
            href="/admin/boliger/ny"
            className="border border-[var(--border)] bg-[var(--card)] text-[var(--foreground)] px-4 py-2 rounded-md text-sm font-medium hover:bg-[var(--surface)] transition-colors"
          >
            + Ny bolig
          </Link>
        </div>
      </div>

      {/* Stats */}
      <div className="inn-rekke grid grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4 mb-8 sm:mb-10">
        {[
          { label: "Totalt boliger", verdi: <TellOpp verdi={totalt} />, farge: "text-[var(--foreground)]" },
          { label: "Til salgs", verdi: <TellOpp verdi={salg} />, farge: "text-[var(--primary-text)]" },
          { label: "Til leie", verdi: <TellOpp verdi={leie} />, farge: "text-[var(--secondary)]" },
          { label: "Synlig offentlig", verdi: <TellOpp verdi={synligOffentlig} />, farge: "text-green-600 dark:text-green-400" },
          { label: "Totalt investert", verdi: <><TellOpp verdi={totalInvestert} /> kr</>, farge: "text-[var(--foreground)]" },
          { label: "Utgifter denne måneden", verdi: <><TellOpp verdi={totalUtgifterDenneManeden} /> kr</>, farge: "text-[var(--foreground)]" },
        ].map((stat) => (
          <div key={stat.label} className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-4 sm:p-6 min-w-0">
            <p className="text-[var(--muted)] text-sm mb-1">{stat.label}</p>
            <p className={`text-xl sm:text-3xl font-bold tabular-nums ${stat.farge}`}>{stat.verdi}</p>
          </div>
        ))}
      </div>

      {/* Planen din */}
      {planDager.length > 0 && (
        <div className="bg-[var(--card)] rounded-xl border border-[var(--border)] mb-8">
          <div className="flex items-center justify-between px-6 py-4 border-b border-[var(--border)]">
            <h2 className="font-semibold text-[var(--foreground)]">Planen din</h2>
            <Link href={`/admin/oppgaver/planlegg?dato=${planDager[0].dato}`} className="text-[var(--primary-text)] text-sm hover:underline">
              Åpne dagsplanen
            </Link>
          </div>
          <div className="divide-y divide-[var(--border)]">
            {planDager.map((dag) => {
              const sum = dag.rader.reduce((s, rad) => s + (rad.timerDenneDagen ?? 0), 0);
              return (
                <div key={dag.dato} className="px-6 py-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)] mb-2">
                    {dag.navn} · {formaterTimer(sum)}
                  </p>
                  <ul className="space-y-2">
                    {dag.rader.map((rad) => (
                      <li key={rad.id} className="flex items-baseline justify-between gap-3">
                        <div className="min-w-0">
                          <p className={`text-sm font-medium text-[var(--foreground)] ${rad.ferdig ? "line-through opacity-70" : ""}`}>{rad.tittel}</p>
                          <p className="text-xs text-[var(--muted)]">
                            <Link href={`/admin/boliger/${rad.eiendomId}/oppgaver`} className="text-[var(--primary-text)] hover:underline">
                              {rad.eiendomTittel}
                            </Link>
                            {rad.sammenMed.length > 0 && ` · sammen med ${rad.sammenMed.join(", ")}`}
                          </p>
                        </div>
                        <p className="text-sm text-[var(--foreground)] text-right whitespace-nowrap tabular-nums">
                          {rad.ferdig ? "Ferdig" : rad.gjorFerdig ? "Gjør ferdig" : "Jobb videre"}
                          {!rad.ferdig && <span className="text-[var(--muted)]"> · {rad.timerDenneDagen == null ? "? t" : formaterTimer(rad.timerDenneDagen)}</span>}
                        </p>
                      </li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Handleliste */}
      {handleliste && <DashboardHandleliste start={handleliste} />}

      {/* Siste boliger */}
      <div className="bg-[var(--card)] rounded-xl border border-[var(--border)]">
        <div className="flex items-center justify-between gap-4 px-4 sm:px-6 py-4 border-b border-[var(--border)]">
          <h2 className="font-semibold text-[var(--foreground)]">Siste boliger</h2>
          <Link href="/admin/boliger" className="text-[var(--primary-text)] text-sm hover:underline">
            Se alle
          </Link>
        </div>
        <div className="divide-y divide-[var(--border)]">
          {sisteeBoliger.map((bolig) => (
            <div key={bolig.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 sm:px-6 py-4">
              <div className="min-w-0">
                <p className="font-medium text-sm text-[var(--foreground)]"><BoligLenke id={bolig.id} tittel={bolig.tittel} /></p>
                <p className="text-xs text-[var(--muted)]">{bolig.adresse}, {bolig.by}</p>
              </div>
              <div className="flex items-center gap-3 whitespace-nowrap">
                <span className={`text-xs font-medium px-2 py-1 rounded-full ${
                  bolig.type === "salg"
                    ? "bg-blue-100 dark:bg-blue-400/15 text-blue-700 dark:text-blue-300"
                    : "bg-cyan-100 dark:bg-cyan-400/15 text-cyan-700 dark:text-cyan-300"
                }`}>
                  {bolig.type === "salg" ? "Salg" : "Leie"}
                </span>
                <span className={`text-xs font-medium px-2 py-1 rounded-full ${
                  erOffentligSynlig(bolig.status) ? "bg-green-100 dark:bg-green-400/15 text-green-700 dark:text-green-300" : "bg-[var(--surface)] text-[var(--muted)]"
                }`}>
                  {statusLabel(bolig.status)}
                </span>
                <Link
                  href={`/admin/boliger/${bolig.id}`}
                  className="text-[var(--primary-text)] text-xs hover:underline"
                >
                  Rediger
                </Link>
              </div>
            </div>
          ))}
          {sisteeBoliger.length === 0 && (
            <div className="px-6 py-10 text-center text-[var(--muted)] text-sm">
              Ingen boliger ennå.{" "}
              <Link href="/admin/boliger/ny" className="text-[var(--primary-text)] hover:underline">
                Opprett den første!
              </Link>
            </div>
          )}
        </div>
      </div>

      {/* Budsjett og utgifter per eiendom */}
      <div className="bg-[var(--card)] rounded-xl border border-[var(--border)] mt-8">
        <div className="flex items-center justify-between gap-4 px-4 sm:px-6 py-4 border-b border-[var(--border)]">
          <h2 className="font-semibold text-[var(--foreground)]">Budsjett og utgifter per eiendom</h2>
          <div className="hidden sm:flex gap-6 text-xs text-[var(--muted)]">
            <span className="w-28 text-right">Utgift</span>
            <span className="w-28 text-right">Budsjett</span>
          </div>
        </div>
        <div className="divide-y divide-[var(--border)]">
          {eiendomOversikt.map((eiendom) => (
            <div key={eiendom.id} className="flex items-center justify-between gap-4 px-4 sm:px-6 py-4">
              <Link
                href={`/admin/boliger/${eiendom.id}/oversikt`}
                className="font-medium text-sm text-[var(--foreground)] hover:underline"
              >
                {eiendom.tittel}
              </Link>
              <div className="flex flex-col items-end gap-0.5 sm:flex-row sm:items-center sm:gap-6 text-sm text-[var(--foreground)] whitespace-nowrap shrink-0">
                <p className="sm:w-28 text-right tabular-nums">{nok.format(eiendom.totalUtgift)} kr</p>
                <p className="sm:w-28 text-right text-xs text-[var(--muted)] tabular-nums">
                  {eiendom.antallMedBudsjett === 0 ? (
                    "Ikke budsjettert"
                  ) : (
                    <>
                      <span className="sm:hidden">av </span>
                      {nok.format(eiendom.totalBudsjett)} kr
                      {eiendom.antallMedBudsjett < eiendom.antallDelprosjekter && (
                        <span className="text-[var(--muted)]"> (delvis)</span>
                      )}
                    </>
                  )}
                </p>
              </div>
            </div>
          ))}
          {eiendomOversikt.length === 0 && (
            <div className="px-6 py-10 text-center text-[var(--muted)] text-sm">
              Ingen boliger ennå.{" "}
              <Link href="/admin/boliger/ny" className="text-[var(--primary-text)] hover:underline">
                Opprett den første!
              </Link>
            </div>
          )}
        </div>
      </div>

      {/* Kommende arbeidshendelser */}
      <div className="bg-[var(--card)] rounded-xl border border-[var(--border)] mt-8">
        <div className="flex items-center justify-between gap-4 px-4 sm:px-6 py-4 border-b border-[var(--border)]">
          <h2 className="font-semibold text-[var(--foreground)]">Kommende arbeidshendelser</h2>
          <Link href="/admin/kalender" className="text-[var(--primary-text)] text-sm hover:underline whitespace-nowrap">
            Se kalenderen
          </Link>
        </div>
        <div className="divide-y divide-[var(--border)]">
          {kommendeArbeidshendelser.map((hendelse) => (
            <div key={hendelse.id} className="flex items-center justify-between gap-4 px-4 sm:px-6 py-4">
              <div className="min-w-0">
                <p className="font-medium text-sm text-[var(--foreground)]">{hendelse.tittel}</p>
                <Link
                  href={`/admin/boliger/${hendelse.eiendomId}`}
                  className="text-xs text-[var(--primary-text)] hover:underline"
                >
                  {hendelse.eiendomTittel}
                </Link>
              </div>
              <p className="text-sm text-[var(--muted)] whitespace-nowrap tabular-nums">{formaterNorskDato(hendelse.dato)}</p>
            </div>
          ))}
          {kommendeArbeidshendelser.length === 0 && (
            <div className="px-6 py-10 text-center text-[var(--muted)] text-sm">
              Ingen kommende arbeidshendelser.{" "}
              <Link href="/admin/kalender" className="text-[var(--primary-text)] hover:underline">
                Se kalenderen!
              </Link>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
