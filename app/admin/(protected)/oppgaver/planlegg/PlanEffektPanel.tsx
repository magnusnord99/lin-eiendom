"use client";

import BoligLenke from "@/components/admin/BoligLenke";
import { useState } from "react";
import TellOpp from "@/components/admin/TellOpp";
import { formaterTimer } from "@/lib/kalenderplan";
import type { PlanEffekt } from "@/lib/dagsplan";
import { formaterDagManed } from "../../kalender/kalenderTyper";

const B = 640;
const H = 220;
const MARG = { topp: 14, hoyre: 16, bunn: 26, venstre: 40 };
// Samme to farger som i fremdriftsdiagrammene: blå for det som skjer, oransje for målet.
const FARGE_PLAN = "#257de0";
const FARGE_FRIST = "#f47230";

function penAkse(maks: number): number[] {
  const raa = Math.max(maks, 1) / 4;
  const potens = Math.pow(10, Math.floor(Math.log10(raa)));
  const steg = [1, 2, 2.5, 5, 10].map((m) => m * potens).find((s) => s >= raa) ?? raa;
  const ticks: number[] = [];
  for (let v = 0; v < maks + steg - 1e-9; v += steg) ticks.push(Math.round(v * 100) / 100);
  return ticks;
}

function Tall({ tittel, verdi, under, tone }: { tittel: string; verdi: React.ReactNode; under: React.ReactNode; tone?: "bra" | "darlig" }) {
  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 min-w-0">
      <p className="text-xs text-[var(--muted)]">{tittel}</p>
      <p className="text-xl font-semibold text-[var(--foreground)] leading-tight">{verdi}</p>
      <p className={`text-xs ${tone === "bra" ? "text-green-700 dark:text-green-400" : tone === "darlig" ? "text-red-600 dark:text-red-400" : "text-[var(--muted)]"}`}>{under}</p>
    </div>
  );
}

// Det planen gjør med timene som er igjen. Regnes på nytt hver gang planen endres.
export default function PlanEffektPanel({
  effekt,
  dato,
  omfang,
  eiendomNavn,
}: {
  effekt: PlanEffekt;
  dato: string;
  // Navnet på boligen det er filtrert på, eller null for alle.
  omfang: string | null;
  eiendomNavn: Map<number, string>;
}) {
  const [aktiv, settAktiv] = useState<number | null>(null);
  if (effekt.oppgaverIgjen === 0) return null;

  const { kurve, krav } = effekt;
  const ticks = penAkse(effekt.igjenNaa);
  const yMaks = ticks[ticks.length - 1];
  const innerB = B - MARG.venstre - MARG.hoyre;
  const innerH = H - MARG.topp - MARG.bunn;
  const x = (i: number) => MARG.venstre + (i / (kurve.length - 1)) * innerB;
  const y = (v: number) => MARG.topp + innerH - (v / yMaks) * innerH;
  const punkt = (i: number, v: number) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`;

  const dagenSti = `M${punkt(0, kurve[0].plan)} L${punkt(1, kurve[1].plan)}`;
  const videreSti = kurve.slice(1).map((p, i) => `${i === 0 ? "M" : "L"}${punkt(i + 1, p.plan)}`).join(" ");
  // Fristene som trapp: nivået holder seg til dagen fristen går ut, og faller da.
  const fristSti =
    kurve[0].grense == null
      ? null
      : kurve.map((p, i) => (i === 0 ? `M${punkt(0, p.grense!)}` : `H${x(i).toFixed(1)} V${y(p.grense!).toFixed(1)}`)).join(" ");
  const etikettSteg = Math.max(1, Math.ceil((kurve.length - 1) / 7));
  const valgt = aktiv != null ? kurve[aktiv] : null;

  function finnNaermeste(e: React.PointerEvent<SVGSVGElement>) {
    const rekt = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - rekt.left) / rekt.width) * B;
    settAktiv(Math.max(0, Math.min(kurve.length - 1, Math.round(((px - MARG.venstre) / innerB) * (kurve.length - 1)))));
  }

  const mangler = krav ? krav.timerPerDag - effekt.avPlanen : 0;
  const maksEiendom = Math.max(1, ...effekt.perEiendom.map((e) => e.igjenNaa));
  const eiendommer = effekt.perEiendom
    .map((e) => ({ ...e, navn: eiendomNavn.get(e.eiendomId) ?? `Bolig ${e.eiendomId}` }))
    .sort((a, b) => b.igjenNaa - a.igjenNaa);

  const konklusjon =
    effekt.avPlanen <= 1e-9
      ? "Sett opp oppgaver for å se hvor langt planen rekker."
      : effekt.forsteBrudd == null
        ? krav
          ? "Blir hver dag som denne, holder alle fristene."
          : "Ingen av oppgavene har frist."
        : effekt.forsteBrudd === dato
          ? `${formaterTimer(effekt.forfaltEtter)} står igjen etter dagen på oppgaver som da er over fristen.`
          : `Blir hver dag som denne, ligger dere bak fristene fra ${formaterDagManed(effekt.forsteBrudd)}.`;

  return (
    <details open className="mb-6 bg-[var(--card)] rounded-xl border border-[var(--border)] group">
      <summary className="px-4 py-3 cursor-pointer flex flex-wrap items-baseline gap-x-2">
        <h2 className="inline font-semibold text-[var(--foreground)]">Hvis dere følger planen</h2>
        <span className="text-xs text-[var(--muted)]">{omfang ?? "Alle boliger"}</span>
      </summary>
      <div className="px-4 pb-4 grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)] items-start">
        <div className="space-y-4 min-w-0">
          <div className="grid grid-cols-2 gap-2">
            <Tall
              tittel="Timer igjen nå"
              verdi={<TellOpp verdi={effekt.igjenNaa} format="timer" />}
              under={`${effekt.oppgaverIgjen} ${effekt.oppgaverIgjen === 1 ? "oppgave" : "oppgaver"}`}
            />
            <Tall
              tittel="Planen tar unna"
              verdi={<TellOpp verdi={effekt.avPlanen} format="timer" />}
              under={`${effekt.blirFerdige} ${effekt.blirFerdige === 1 ? "oppgave blir ferdig" : "oppgaver blir ferdige"}`}
            />
            <Tall
              tittel="Igjen etter dagen"
              verdi={<TellOpp verdi={effekt.igjenEtter} format="timer" />}
              under={effekt.ferdigDato ? `Alt ferdig ${formaterDagManed(effekt.ferdigDato)} i dette tempoet` : "Ingenting tas unna ennå"}
            />
            <Tall
              tittel="Må jobbe per dag"
              verdi={krav ? <TellOpp verdi={krav.timerPerDag} format="timer" /> : "–"}
              under={
                !krav
                  ? "Ingen oppgaver har frist"
                  : mangler > 0.05
                    ? `! ${formaterTimer(mangler)} for lite for fristen ${formaterDagManed(krav.innen)}`
                    : effekt.forfaltEtter > 0.05
                      ? `! Nok timer, men ${formaterTimer(effekt.forfaltEtter)} over fristen står igjen`
                      : `✓ Planen holder til fristen ${formaterDagManed(krav.innen)}`
              }
              tone={!krav ? undefined : mangler > 0.05 || effekt.forfaltEtter > 0.05 ? "darlig" : "bra"}
            />
          </div>

          {!omfang && eiendommer.length > 0 && (
            <ul className="space-y-2">
              {eiendommer.map((e) => (
                <li key={e.eiendomId}>
                  <div className="flex items-baseline justify-between gap-3 text-xs">
                    <BoligLenke id={e.eiendomId} tittel={e.navn} className="font-medium text-[var(--foreground)] truncate" />
                    <span className="shrink-0 tabular-nums text-[var(--muted)]">
                      {formaterTimer(e.igjenNaa)} → <span className="text-[var(--foreground)] font-medium">{formaterTimer(e.igjenEtter)}</span>
                    </span>
                  </div>
                  <div
                    className="mt-1 flex h-2 rounded-full overflow-hidden bg-[var(--surface)]"
                    style={{ width: `${Math.max(4, (e.igjenNaa / maksEiendom) * 100)}%` }}
                    role="img"
                    aria-label={`${e.navn}: ${formaterTimer(e.igjenNaa)} igjen nå, ${formaterTimer(e.igjenEtter)} igjen etter dagen`}
                  >
                    <div className="h-full bg-[var(--muted)]/50 transition-[width] duration-500" style={{ width: `${e.igjenNaa > 0 ? (e.igjenEtter / e.igjenNaa) * 100 : 0}%` }} />
                    <div className="h-full transition-[width] duration-500" style={{ width: `${e.igjenNaa > 0 ? (e.avPlanen / e.igjenNaa) * 100 : 0}%`, background: FARGE_PLAN }} />
                  </div>
                </li>
              ))}
              <li className="flex flex-wrap gap-x-4 text-xs text-[var(--muted)]">
                <span className="flex items-center gap-1.5">
                  <span className="inline-block w-3 h-2 rounded-sm" style={{ background: FARGE_PLAN }} /> Tas unna denne dagen
                </span>
                <span className="flex items-center gap-1.5">
                  <span className="inline-block w-3 h-2 rounded-sm bg-[var(--muted)]/50" /> Igjen etterpå
                </span>
              </li>
            </ul>
          )}
        </div>

        <figure className="min-w-0">
          <figcaption className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 mb-1">
            <span className="text-sm font-medium text-[var(--foreground)]">Timer igjen dag for dag</span>
            <span className="flex flex-wrap items-center gap-x-4 text-xs text-[var(--muted)]">
              <span className="flex items-center gap-1.5">
                <span className="inline-block w-4 h-0.5 rounded" style={{ background: FARGE_PLAN }} /> Hver dag som denne
              </span>
              {fristSti && (
                <span className="flex items-center gap-1.5">
                  <span className="inline-block w-4 h-0.5 rounded" style={{ background: FARGE_FRIST }} /> Fristene krever
                </span>
              )}
            </span>
          </figcaption>
          <div className="relative">
            <svg
              viewBox={`0 0 ${B} ${H}`}
              className="w-full h-auto touch-none"
              role="img"
              aria-label={`Timer igjen: ${formaterTimer(effekt.igjenNaa)} nå, ${formaterTimer(effekt.igjenEtter)} etter dagen. ${konklusjon}`}
              onPointerMove={finnNaermeste}
              onPointerDown={finnNaermeste}
              onPointerLeave={() => settAktiv(null)}
            >
              {ticks.map((t) => (
                <g key={t}>
                  <line x1={MARG.venstre} x2={B - MARG.hoyre} y1={y(t)} y2={y(t)} stroke="var(--border)" strokeWidth={1} />
                  <text x={MARG.venstre - 8} y={y(t) + 4} textAnchor="end" fontSize={11} fill="var(--muted)">
                    {String(t).replace(".", ",")}
                  </text>
                </g>
              ))}
              {kurve.map((p, i) =>
                p.dato && ((i - 1) % etikettSteg === 0) ? (
                  <text key={p.dato} x={x(i)} y={H - 8} textAnchor={i === kurve.length - 1 ? "end" : "middle"} fontSize={11} fill="var(--muted)">
                    {formaterDagManed(p.dato)}
                  </text>
                ) : null
              )}
              {fristSti && <path d={fristSti} fill="none" stroke={FARGE_FRIST} strokeWidth={2} strokeLinejoin="round" />}
              <path d={videreSti} fill="none" stroke={FARGE_PLAN} strokeWidth={2} strokeDasharray="5 4" strokeLinecap="round" />
              <path d={dagenSti} fill="none" stroke={FARGE_PLAN} strokeWidth={3} strokeLinecap="round" />
              <circle cx={x(1)} cy={y(kurve[1].plan)} r={4.5} fill={FARGE_PLAN} stroke="var(--card)" strokeWidth={2} />

              {valgt && aktiv != null && (
                <g pointerEvents="none">
                  <line x1={x(aktiv)} x2={x(aktiv)} y1={MARG.topp} y2={H - MARG.bunn} stroke="var(--muted)" strokeWidth={1} />
                  {valgt.grense != null && <circle cx={x(aktiv)} cy={y(valgt.grense)} r={4} fill={FARGE_FRIST} stroke="var(--card)" strokeWidth={2} />}
                  <circle cx={x(aktiv)} cy={y(valgt.plan)} r={4} fill={FARGE_PLAN} stroke="var(--card)" strokeWidth={2} />
                </g>
              )}
            </svg>
            {valgt && aktiv != null && (
              <div
                className="absolute top-1 pointer-events-none bg-[var(--card)] border border-[var(--border)] rounded-md shadow-sm px-3 py-2 text-xs"
                style={x(aktiv) > B / 2 ? { right: `${100 - (x(aktiv) / B) * 100 + 2}%` } : { left: `${(x(aktiv) / B) * 100 + 2}%` }}
              >
                <p className="text-[var(--muted)] mb-1">{valgt.dato ? `Etter ${formaterDagManed(valgt.dato)}` : "Før dagen"}</p>
                <p className="flex items-center gap-1.5 text-[var(--foreground)]">
                  <span className="inline-block w-3 h-0.5 rounded" style={{ background: FARGE_PLAN }} />
                  <strong>{formaterTimer(valgt.plan)}</strong> igjen
                </p>
                {valgt.grense != null && (
                  <p className="flex items-center gap-1.5 text-[var(--foreground)]">
                    <span className="inline-block w-3 h-0.5 rounded" style={{ background: FARGE_FRIST }} />
                    høyst <strong>{formaterTimer(valgt.grense)}</strong> for fristene
                  </p>
                )}
              </div>
            )}
          </div>
          <p className={`mt-1 text-xs ${effekt.forsteBrudd && effekt.avPlanen > 1e-9 ? "text-red-600 dark:text-red-400" : "text-[var(--muted)]"}`}>
            {konklusjon}
            {effekt.utenEstimat > 0 && (
              <span className="text-[var(--muted)]">
                {" "}
                {effekt.utenEstimat} {effekt.utenEstimat === 1 ? "oppgave mangler" : "oppgaver mangler"} estimat og er ikke med i timene.
              </span>
            )}
          </p>
        </figure>
      </div>
    </details>
  );
}
