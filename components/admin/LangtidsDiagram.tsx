"use client";

import { useState } from "react";

export type DiagramAar = { aar: number; til: string; kontantstrom: number; salgOgKjop: number; verdi: number; restgjeld: number; egenkapital: number };

const B = 640;
const H = 250;
const MARG = { topp: 14, hoyre: 96, bunn: 26, venstre: 58 };
const INNER_B = B - MARG.venstre - MARG.hoyre;
const INNER_H = H - MARG.topp - MARG.bunn;

const tall = (verdi: number, desimaler = 0) => new Intl.NumberFormat("nb-NO", { maximumFractionDigits: desimaler }).format(verdi);
const kr = (verdi: number) => `${tall(Math.round(verdi))} kr`;

function kort(verdi: number): string {
  const abs = Math.abs(verdi);
  if (abs >= 1_000_000) return `${tall(verdi / 1_000_000, 1)} mill`;
  if (abs >= 10_000) return `${tall(verdi / 1000)}k`;
  return tall(verdi);
}

// Pene akseverdier som dekker [min, maks] og alltid har med 0.
function akse(min: number, maks: number): number[] {
  const lav = Math.min(0, min);
  const hoy = Math.max(0, maks);
  if (hoy - lav <= 0) return [0, 1];
  const raa = (hoy - lav) / 4;
  const potens = Math.pow(10, Math.floor(Math.log10(raa)));
  const steg = [1, 2, 2.5, 5, 10].map((m) => m * potens).find((s) => s >= raa) ?? raa;
  const ticks: number[] = [];
  for (let v = Math.floor(lav / steg) * steg; v < hoy + steg * 0.999; v += steg) ticks.push(Math.round(v * 100) / 100);
  return ticks;
}

function Ramme({
  tittel, aar, ticks, aktiv, settAktiv, avlesning, children,
}: {
  tittel: string;
  aar: DiagramAar[];
  ticks: number[];
  aktiv: number | null;
  settAktiv: (i: number | null) => void;
  avlesning: React.ReactNode;
  children: (hjelp: { x: (i: number) => number; y: (v: number) => number; bredde: number }) => React.ReactNode;
}) {
  const yMin = ticks[0];
  const yMaks = ticks[ticks.length - 1];
  const bredde = INNER_B / aar.length;
  const x = (i: number) => MARG.venstre + bredde * (i + 0.5);
  const y = (v: number) => MARG.topp + INNER_H - ((v - yMin) / (yMaks - yMin)) * INNER_H;
  // Vis hvert år opp til 10 år, ellers hvert femte.
  const visEtikett = (i: number) => aar.length <= 10 || (i + 1) % 5 === 0 || i === 0;

  return (
    <figure className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-5">
      <figcaption className="mb-3">
        <span className="block font-semibold text-[var(--foreground)]">{tittel}</span>
        <span className="block text-sm text-[var(--muted)] min-h-[1.25rem]" aria-live="polite">{avlesning}</span>
      </figcaption>
      <svg viewBox={`0 0 ${B} ${H}`} className="w-full h-auto" role="img" aria-label={tittel} onMouseLeave={() => settAktiv(null)}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={MARG.venstre} x2={B - MARG.hoyre} y1={y(t)} y2={y(t)} stroke="var(--border)" strokeWidth={t === 0 ? 1.5 : 1} />
            <text x={MARG.venstre - 8} y={y(t) + 4} textAnchor="end" fontSize={11} fill="var(--muted)">{kort(t)}</text>
          </g>
        ))}
        {aar.map((a, i) => visEtikett(i) && (
          <text key={a.aar} x={x(i)} y={H - 8} textAnchor="middle" fontSize={11} fill="var(--muted)">{`År ${a.aar}`}</text>
        ))}
        {aktiv != null && <rect x={x(aktiv) - bredde / 2} y={MARG.topp} width={bredde} height={INNER_H} fill="var(--foreground)" opacity={0.06} />}
        {children({ x, y, bredde })}
        {aar.map((a, i) => (
          <rect
            key={a.aar} x={x(i) - bredde / 2} y={MARG.topp} width={bredde} height={INNER_H} fill="transparent"
            onMouseEnter={() => settAktiv(i)} onFocus={() => settAktiv(i)} onBlur={() => settAktiv(null)} tabIndex={0}
            aria-label={`År ${a.aar}`} style={{ outline: "none" }}
          />
        ))}
      </svg>
    </figure>
  );
}

// To diagrammer med hver sin akse: kontantstrøm fra drift per år (salg og kjøp er holdt
// utenfor søylene, ellers ville ett salg gjort resten uleselig), og verdi, gjeld og egenkapital.
// Hold pekeren over et år for å lese av tallene; hele tabellen står under på siden.
export default function LangtidsDiagram({ aar }: { aar: DiagramAar[] }) {
  const [aktiv, setAktiv] = useState<number | null>(null);
  if (aar.length === 0) return null;
  const valgt = aar[aktiv ?? aar.length - 1];
  const periode = aktiv != null ? `År ${valgt.aar}` : `År ${valgt.aar} (siste)`;

  const kontantTicks = akse(Math.min(...aar.map((a) => a.kontantstrom)), Math.max(...aar.map((a) => a.kontantstrom)));
  const verdiTicks = akse(Math.min(...aar.map((a) => Math.min(a.egenkapital, 0))), Math.max(...aar.map((a) => Math.max(a.verdi, a.restgjeld, a.egenkapital))));
  const serier = [
    { navn: "Boligverdi", farge: "var(--serie-1)", felt: "verdi" as const },
    { navn: "Restgjeld", farge: "var(--serie-2)", felt: "restgjeld" as const },
    { navn: "Egenkapital", farge: "var(--serie-3)", felt: "egenkapital" as const },
  ];

  return (
    <div className="grid lg:grid-cols-2 gap-6">
      <Ramme
        tittel="Kontantstrøm fra drift per år" aar={aar} ticks={kontantTicks} aktiv={aktiv} settAktiv={setAktiv}
        avlesning={`${periode}: ${kr(valgt.kontantstrom)}${valgt.salgOgKjop !== 0 ? ` · salg og kjøp ${kr(valgt.salgOgKjop)} kommer i tillegg` : ""}`}
      >
        {({ x, y, bredde }) => {
          const b = Math.max(2, Math.min(28, bredde - 2));
          return aar.map((a, i) => {
            const topp = Math.min(y(a.kontantstrom), y(0));
            const hoyde = Math.max(1, Math.abs(y(a.kontantstrom) - y(0)));
            return (
              <rect
                key={a.aar} x={x(i) - b / 2} y={topp} width={b} height={hoyde} rx={Math.min(4, b / 2, hoyde / 2)} fill="var(--serie-1)"
                className={`voks-hoyde ${a.kontantstrom < 0 ? "voks-hoyde-ned" : ""}`}
                style={{ animationDelay: `${Math.min(i * 30, 600)}ms` }}
              />
            );
          });
        }}
      </Ramme>

      <Ramme
        tittel="Verdi, gjeld og egenkapital" aar={aar} ticks={verdiTicks} aktiv={aktiv} settAktiv={setAktiv}
        avlesning={`${periode}: verdi ${kr(valgt.verdi)} · gjeld ${kr(valgt.restgjeld)} · egenkapital ${kr(valgt.egenkapital)}`}
      >
        {({ x, y }) => {
          // Etikettene til høyre skyves fra hverandre når linjene ender tett.
          const ender = serier
            .map((s) => ({ ...s, y: y(aar[aar.length - 1][s.felt]) }))
            .sort((a, b) => a.y - b.y);
          for (let i = 1; i < ender.length; i++) ender[i].y = Math.max(ender[i].y, ender[i - 1].y + 13);
          return (
            <>
              {serier.map((s) => (
                <g key={s.felt}>
                  <polyline
                    className="tegn-linje"
                    points={aar.map((a, i) => `${x(i).toFixed(1)},${y(a[s.felt]).toFixed(1)}`).join(" ")}
                    fill="none" stroke={s.farge} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round"
                  />
                  {aktiv != null && <circle cx={x(aktiv)} cy={y(aar[aktiv][s.felt])} r={4} fill={s.farge} stroke="var(--card)" strokeWidth={2} />}
                </g>
              ))}
              {ender.map((s) => (
                <g key={s.felt} className="tone-inn">
                  <circle cx={B - MARG.hoyre + 10} cy={s.y} r={4} fill={s.farge} />
                  <text x={B - MARG.hoyre + 18} y={s.y + 4} fontSize={11} fill="var(--foreground)">{s.navn}</text>
                </g>
              ))}
            </>
          );
        }}
      </Ramme>
    </div>
  );
}
