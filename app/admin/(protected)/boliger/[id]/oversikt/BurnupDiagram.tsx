"use client";

import { useMemo, useState } from "react";

export type BurnupSerie = { dato: string; planlagt: number; faktisk: number | null };

const B = 640;
const H = 240;
const MARG = { topp: 16, hoyre: 76, bunn: 28, venstre: 52 };
const FARGE_FAKTISK = "#257de0";
const FARGE_PLANLAGT = "#f47230";

function penAkse(maks: number): number[] {
  if (maks <= 0) return [0, 1];
  const raa = maks / 4;
  const potens = Math.pow(10, Math.floor(Math.log10(raa)));
  const steg = [1, 2, 2.5, 5, 10].map((m) => m * potens).find((s) => s >= raa) ?? raa;
  const ticks: number[] = [];
  for (let v = 0; v < maks + steg; v += steg) ticks.push(Math.round(v * 100) / 100);
  return ticks;
}

function kortDato(iso: string): string {
  const [aar, maaned, dag] = iso.split("-");
  return `${dag}.${maaned}.${aar.slice(2)}`;
}

// Akkumulert plan mot faktisk forbruk i 14-dagersperioder. Én y-akse per diagram;
// kroner og timer vises som to diagrammer side om side, ikke på delt akse.
export default function BurnupDiagram({
  tittel,
  enhet,
  punkter,
}: {
  tittel: string;
  enhet: "kr" | "t";
  punkter: BurnupSerie[];
}) {
  const [aktiv, setAktiv] = useState<number | null>(null);

  const formater = (verdi: number) =>
    enhet === "kr"
      ? `${new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 0 }).format(verdi)} kr`
      : `${new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 1 }).format(verdi)} t`;
  const formaterAkse = (verdi: number) =>
    enhet === "kr" && verdi >= 10_000
      ? `${new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 0 }).format(verdi / 1000)}k`
      : new Intl.NumberFormat("nb-NO").format(verdi);

  const { ticks, x, y, planSti, faktiskSti, sisteFaktisk } = useMemo(() => {
    const maks = Math.max(1, ...punkter.map((p) => Math.max(p.planlagt, p.faktisk ?? 0)));
    const ticks = penAkse(maks);
    const yMaks = ticks[ticks.length - 1];
    const innerB = B - MARG.venstre - MARG.hoyre;
    const innerH = H - MARG.topp - MARG.bunn;
    const x = (i: number) => MARG.venstre + (punkter.length > 1 ? (i / (punkter.length - 1)) * innerB : innerB / 2);
    const y = (v: number) => MARG.topp + innerH - (v / yMaks) * innerH;
    const sti = (verdier: Array<number | null>) =>
      verdier
        .map((v, i) => (v == null ? null : `${x(i).toFixed(1)},${y(v).toFixed(1)}`))
        .filter((p): p is string => p !== null)
        .map((p, i) => `${i === 0 ? "M" : "L"}${p}`)
        .join(" ");
    let sisteFaktisk = -1;
    punkter.forEach((p, i) => {
      if (p.faktisk != null) sisteFaktisk = i;
    });
    return {
      ticks,
      x,
      y,
      planSti: sti(punkter.map((p) => p.planlagt)),
      faktiskSti: sti(punkter.map((p) => p.faktisk)),
      sisteFaktisk,
    };
  }, [punkter]);

  if (punkter.length === 0) return null;

  const sistePlan = punkter[punkter.length - 1];
  const sisteF = sisteFaktisk >= 0 ? punkter[sisteFaktisk] : null;
  const valgt = aktiv != null ? punkter[aktiv] : null;
  // Datoetiketter: første, siste og noen jevnt fordelt imellom.
  const etikettSteg = Math.max(1, Math.ceil(punkter.length / 6));

  function finnNaermeste(e: React.PointerEvent<SVGSVGElement>) {
    const rekt = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - rekt.left) / rekt.width) * B;
    let best = 0;
    for (let i = 1; i < punkter.length; i++) {
      if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i;
    }
    setAktiv(best);
  }

  // Unngå at de to endeetikettene havner oppå hverandre.
  const planEtikettY = y(sistePlan.planlagt);
  let faktiskEtikettY = sisteF ? y(sisteF.faktisk ?? 0) : 0;
  if (sisteF && sisteFaktisk === punkter.length - 1 && Math.abs(faktiskEtikettY - planEtikettY) < 14) {
    faktiskEtikettY = planEtikettY + (faktiskEtikettY >= planEtikettY ? 14 : -14);
  }

  return (
    <figure className="min-w-0">
      <figcaption className="flex flex-wrap items-center justify-between gap-2 mb-2">
        <span className="text-sm font-medium text-[var(--foreground)]">{tittel}</span>
        <span className="flex items-center gap-4 text-xs text-[var(--muted)]">
          <span className="flex items-center gap-1.5">
            <span className="inline-block w-4 h-0.5 rounded" style={{ background: FARGE_FAKTISK }} /> Faktisk
          </span>
          <span className="flex items-center gap-1.5">
            <span className="inline-block w-4 h-0.5 rounded" style={{ background: FARGE_PLANLAGT }} /> Planlagt
          </span>
        </span>
      </figcaption>
      <div className="relative">
        <svg
          viewBox={`0 0 ${B} ${H}`}
          className="w-full h-auto touch-none"
          role="img"
          aria-label={`${tittel}: faktisk ${sisteF ? formater(sisteF.faktisk ?? 0) : "ingen"} mot planlagt ${formater(sistePlan.planlagt)}`}
          onPointerMove={finnNaermeste}
          onPointerDown={finnNaermeste}
          onPointerLeave={() => setAktiv(null)}
        >
          {ticks.map((t) => (
            <g key={t}>
              <line x1={MARG.venstre} x2={B - MARG.hoyre} y1={y(t)} y2={y(t)} stroke="var(--border)" strokeWidth={1} />
              <text x={MARG.venstre - 8} y={y(t) + 4} textAnchor="end" fontSize={11} fill="var(--muted)">
                {formaterAkse(t)}
              </text>
            </g>
          ))}
          {punkter.map((p, i) =>
            i % etikettSteg === 0 || i === punkter.length - 1 ? (
              i !== punkter.length - 1 && punkter.length - 1 - i < etikettSteg * 0.75 ? null : (
                <text key={p.dato} x={x(i)} y={H - 8} textAnchor="middle" fontSize={11} fill="var(--muted)">
                  {kortDato(p.dato)}
                </text>
              )
            ) : null
          )}
          <path d={planSti} className="tegn-linje" fill="none" stroke={FARGE_PLANLAGT} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
          <path d={faktiskSti} className="tegn-linje" fill="none" stroke={FARGE_FAKTISK} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />

          <text className="tone-inn" x={B - MARG.hoyre + 8} y={planEtikettY + 4} fontSize={11} fill="var(--foreground)">
            {formaterAkse(sistePlan.planlagt)}
          </text>
          {sisteF && (
            <g className="tone-inn">
              <circle cx={x(sisteFaktisk)} cy={y(sisteF.faktisk ?? 0)} r={4} fill={FARGE_FAKTISK} stroke="#fff" strokeWidth={2} />
              <text
                x={sisteFaktisk === punkter.length - 1 ? B - MARG.hoyre + 8 : x(sisteFaktisk) + 8}
                y={faktiskEtikettY + 4}
                fontSize={11}
                fontWeight={600}
                fill="var(--foreground)"
              >
                {formaterAkse(sisteF.faktisk ?? 0)}
              </text>
            </g>
          )}

          {valgt && aktiv != null && (
            <g pointerEvents="none">
              <line x1={x(aktiv)} x2={x(aktiv)} y1={MARG.topp} y2={H - MARG.bunn} stroke="var(--muted)" strokeWidth={1} />
              <circle cx={x(aktiv)} cy={y(valgt.planlagt)} r={4} fill={FARGE_PLANLAGT} stroke="#fff" strokeWidth={2} />
              {valgt.faktisk != null && (
                <circle cx={x(aktiv)} cy={y(valgt.faktisk)} r={4} fill={FARGE_FAKTISK} stroke="#fff" strokeWidth={2} />
              )}
            </g>
          )}
        </svg>
        {valgt && aktiv != null && (
          <div
            className="absolute top-1 pointer-events-none bg-[var(--card)] border border-[var(--border)] rounded-md shadow-sm px-3 py-2 text-xs"
            style={
              x(aktiv) > B / 2
                ? { right: `${100 - (x(aktiv) / B) * 100 + 2}%` }
                : { left: `${(x(aktiv) / B) * 100 + 2}%` }
            }
          >
            <p className="text-[var(--muted)] mb-1">Til og med {kortDato(valgt.dato)}</p>
            <p className="flex items-center gap-1.5 text-[var(--foreground)]">
              <span className="inline-block w-3 h-0.5 rounded" style={{ background: FARGE_FAKTISK }} />
              <strong>{valgt.faktisk != null ? formater(valgt.faktisk) : "–"}</strong> faktisk
            </p>
            <p className="flex items-center gap-1.5 text-[var(--foreground)]">
              <span className="inline-block w-3 h-0.5 rounded" style={{ background: FARGE_PLANLAGT }} />
              <strong>{formater(valgt.planlagt)}</strong> planlagt
            </p>
          </div>
        )}
      </div>
      <details className="mt-2">
        <summary className="text-xs text-[var(--primary-text)] cursor-pointer hover:underline">Vis som tabell</summary>
        <div className="overflow-x-auto mt-2 max-h-64 overflow-y-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-[var(--muted)] border-b border-[var(--border)]">
                <th className="py-1 pr-4 font-medium">Til og med</th>
                <th className="py-1 pr-4 font-medium text-right">Planlagt</th>
                <th className="py-1 font-medium text-right">Faktisk</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {punkter.map((p) => (
                <tr key={p.dato}>
                  <td className="py-1 pr-4">{kortDato(p.dato)}</td>
                  <td className="py-1 pr-4 text-right tabular-nums">{formater(p.planlagt)}</td>
                  <td className="py-1 text-right tabular-nums">{p.faktisk != null ? formater(p.faktisk) : "–"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
