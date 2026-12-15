"use client";

import { useState } from "react";
import { CircleCheck, TriangleAlert } from "lucide-react";
import type { SelskapManed } from "@/lib/kandidat/tidslinje";
import { manedLabel } from "@/components/admin/PrognoseTabell";
import { settDisponibeltAction, settPlanlagtKjopAction } from "../actions";
import { TallFelt, kjor, kr, inputKlasse } from "./KandidatPanel";

export type SelskapScenario = { id: number; navn: string; strategi: string; rader: SelskapManed[] };

// Faste farger i fast rekkefølge: fargen følger scenariet, ikke plassen i lista.
const FARGER = [
  { strek: "stroke-[#257de0] dark:stroke-[#338ced]", fyll: "fill-[#257de0] dark:fill-[#338ced]", bakgrunn: "bg-[#257de0] dark:bg-[#338ced]" },
  { strek: "stroke-[#f47230] dark:stroke-[#e76624]", fyll: "fill-[#f47230] dark:fill-[#e76624]", bakgrunn: "bg-[#f47230] dark:bg-[#e76624]" },
  { strek: "stroke-[#00b894] dark:stroke-[#00a888]", fyll: "fill-[#00b894] dark:fill-[#00a888]", bakgrunn: "bg-[#00b894] dark:bg-[#00a888]" },
  { strek: "stroke-[#f2a600] dark:stroke-[#d28e05]", fyll: "fill-[#f2a600] dark:fill-[#d28e05]", bakgrunn: "bg-[#f2a600] dark:bg-[#d28e05]" },
];
const MAKS_I_DIAGRAM = FARGER.length;

const B = 720;
const H = 260;
const MARG = { topp: 14, hoyre: 16, bunn: 26, venstre: 62 };
const INNER_B = B - MARG.venstre - MARG.hoyre;
const INNER_H = H - MARG.topp - MARG.bunn;

const tall = (verdi: number, desimaler = 0) => new Intl.NumberFormat("nb-NO", { maximumFractionDigits: desimaler }).format(verdi);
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

function SaldoDiagram({ scenarier, valgt, harSaldo }: { scenarier: SelskapScenario[]; valgt: number; harSaldo: boolean }) {
  const [aktiv, settAktiv] = useState<number | null>(null);
  const vist = scenarier.slice(0, MAKS_I_DIAGRAM);
  const uten = scenarier[0]?.rader.map((r) => r.saldoUten) ?? [];
  const maneder = scenarier[0]?.rader.map((r) => r.maned) ?? [];
  const n = maneder.length;
  if (n < 2) return null;

  const alle = [...uten, ...vist.flatMap((s) => s.rader.map((r) => r.saldoMed))];
  const ticks = akse(Math.min(...alle), Math.max(...alle));
  const yMin = ticks[0];
  const yMaks = ticks[ticks.length - 1];
  const x = (i: number) => MARG.venstre + (INNER_B * i) / (n - 1);
  const y = (v: number) => MARG.topp + INNER_H - ((v - yMin) / (yMaks - yMin)) * INNER_H;
  const sti = (verdier: number[]) => verdier.map((v, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  // Første måned og hvert årsskifte. Et årsskifte rett etter starten ville kollidert med den.
  const visEtikett = (i: number) => i === 0 || (i >= 4 && maneder[i].endsWith("-01"));

  function finnManed(e: React.PointerEvent<SVGSVGElement>) {
    const boks = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - boks.left) / boks.width) * B;
    settAktiv(Math.max(0, Math.min(n - 1, Math.round(((px - MARG.venstre) / INNER_B) * (n - 1)))));
  }

  return (
    <figure>
      <figcaption className="mb-2">
        <span className="block text-sm font-semibold text-[var(--foreground)]">
          {harSaldo ? "Penger på konto, måned for måned" : "Endring i kassen, måned for måned"}
        </span>
        <span className="flex flex-wrap gap-x-4 gap-y-1 mt-1.5 text-xs text-[var(--foreground)]">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block w-4 border-t-2 border-dashed border-[var(--muted)]" aria-hidden="true" />
            Uten kjøpet{aktiv != null && <span className="tabular-nums text-[var(--muted)]"> {kr(uten[aktiv])}</span>}
          </span>
          {vist.map((s, i) => (
            <span key={s.id} className={`inline-flex items-center gap-1.5 ${s.id === valgt ? "font-semibold" : ""}`}>
              <span className={`inline-block w-4 h-0.5 rounded ${FARGER[i].bakgrunn}`} aria-hidden="true" />
              {s.navn}{aktiv != null && <span className="tabular-nums font-normal text-[var(--muted)]"> {kr(s.rader[aktiv].saldoMed)}</span>}
            </span>
          ))}
        </span>
        <span className="block text-xs text-[var(--muted)] mt-1 min-h-[1rem]" aria-live="polite">
          {aktiv != null ? manedLabel(maneder[aktiv]) : "Pek på diagrammet for å lese av en måned."}
        </span>
      </figcaption>
      <svg
        viewBox={`0 0 ${B} ${H}`}
        className="w-full h-auto touch-none"
        role="img"
        aria-label="Linjediagram over saldoen måned for måned, uten kjøpet og med hvert scenario. Tallene står i tabellen under."
        onPointerMove={finnManed}
        onPointerDown={finnManed}
        onPointerLeave={() => settAktiv(null)}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line
              x1={MARG.venstre} x2={B - MARG.hoyre} y1={y(t)} y2={y(t)}
              className={t === 0 ? "stroke-[var(--muted)]" : "stroke-[var(--border)]"} strokeWidth={1}
            />
            <text x={MARG.venstre - 8} y={y(t) + 4} textAnchor="end" className="fill-[var(--muted)] text-[11px] tabular-nums">{kort(t)}</text>
          </g>
        ))}
        {maneder.map((m, i) =>
          visEtikett(i) ? (
            <text key={m} x={x(i)} y={H - 8} textAnchor={i === 0 ? "start" : "middle"} className="fill-[var(--muted)] text-[11px]">
              {i === 0 ? manedLabel(m) : m.slice(0, 4)}
            </text>
          ) : null
        )}
        {aktiv != null && (
          <line x1={x(aktiv)} x2={x(aktiv)} y1={MARG.topp} y2={MARG.topp + INNER_H} className="stroke-[var(--muted)]" strokeWidth={1} />
        )}
        <path d={sti(uten)} fill="none" className="stroke-[var(--muted)]" strokeWidth={2} strokeDasharray="5 4" strokeLinejoin="round" />
        {vist.map((s, i) => (
          <path
            key={s.id}
            d={sti(s.rader.map((r) => r.saldoMed))}
            fill="none"
            className={FARGER[i].strek}
            strokeWidth={s.id === valgt ? 3 : 2}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        ))}
        {aktiv != null &&
          vist.map((s, i) => (
            <circle key={s.id} cx={x(aktiv)} cy={y(s.rader[aktiv].saldoMed)} r={4.5} className={`${FARGER[i].fyll} stroke-[var(--card)]`} strokeWidth={2} />
          ))}
      </svg>
      {scenarier.length > MAKS_I_DIAGRAM && (
        <p className="text-xs text-[var(--muted)] mt-1">Diagrammet viser de {MAKS_I_DIAGRAM} første scenariene. Alle kan velges i tabellen.</p>
      )}
    </figure>
  );
}

export default function SelskapPanel({
  kandidatId, scenarier, kjopsmaned, kjopsmanedValgt, forste, disponibelt,
}: {
  kandidatId: number;
  scenarier: SelskapScenario[];
  // Måneden kjøpet er lagt til, og om den er valgt av brukeren eller bare foreslått.
  kjopsmaned: string;
  kjopsmanedValgt: boolean;
  forste: string;
  disponibelt: number | null;
}) {
  const [valgtId, settValgtId] = useState(scenarier[0]?.id);
  const [feil, setFeil] = useState("");
  const valgt = scenarier.find((s) => s.id === valgtId) ?? scenarier[0];
  if (!valgt) return null;

  const harSaldo = disponibelt != null;
  const lavest = valgt.rader.reduce((min, r) => (r.saldoMed < min.saldoMed ? r : min), valgt.rader[0]);
  const lavestUten = valgt.rader.reduce((min, r) => (r.saldoUten < min.saldoUten ? r : min), valgt.rader[0]);
  const siste = valgt.rader[valgt.rader.length - 1];
  const holder = lavest.saldoMed >= 0;
  const th = "py-2 px-3 font-medium text-right";
  const td = "py-2 px-3 text-right tabular-nums";
  const rod = "text-red-600 dark:text-red-400";

  return (
    <section className="bg-[var(--card)] rounded-xl border border-[var(--border)]" aria-labelledby="selskap-tittel">
      <div className="p-5 pb-4">
        <h2 id="selskap-tittel" className="font-semibold text-[var(--foreground)]">Selskapets økonomi med dette kjøpet</h2>
        <p className="text-xs text-[var(--muted)] max-w-3xl">
          Kontantstrømmen fra boligene selskapet har i dag, med og uten dette kjøpet, {valgt.rader.length} måneder frem. Leie er før skatt.
        </p>

        <div className="flex flex-wrap items-end gap-x-6 gap-y-3 mt-4">
          <label className="block">
            <span className="block text-xs font-medium text-[var(--muted)] mb-1">Kjøpet gjennomføres</span>
            <input
              type="month"
              key={kjopsmaned}
              defaultValue={kjopsmaned}
              min={forste}
              onChange={async (e) => {
                const verdi = e.target.value;
                if (!/^\d{4}-\d{2}$/.test(verdi) || verdi === kjopsmaned) return;
                setFeil((await kjor(() => settPlanlagtKjopAction(kandidatId, verdi))) ?? "");
              }}
              className={`${inputKlasse} w-40 text-left`}
            />
            {!kjopsmanedValgt && <span className="block text-xs text-[var(--muted)] mt-1">Foreslått: neste måned</span>}
          </label>
          <div>
            <span className="block text-xs font-medium text-[var(--muted)] mb-1">Penger selskapet har tilgjengelig nå</span>
            <TallFelt aria="Penger selskapet har tilgjengelig nå" verdi={disponibelt} etikett={null} enhet="kr" bredde="w-36"
              lagre={(v) => kjor(() => settDisponibeltAction(v))} />
            <span className="block text-xs text-[var(--muted)] mt-1">Gjelder alle kandidater</span>
          </div>
        </div>
        {feil && <p className="text-sm text-red-600 dark:text-red-400 mt-2">{feil}</p>}

        <div role="tablist" aria-label="Scenario" className="flex flex-wrap gap-2 mt-5">
          {scenarier.map((s) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={s.id === valgt.id}
              onClick={() => settValgtId(s.id)}
              className={`px-3 py-1.5 rounded-md text-sm font-medium border transition-colors ${
                s.id === valgt.id
                  ? "bg-[var(--primary)] text-white border-[var(--primary)]"
                  : "bg-[var(--card)] text-[var(--muted)] border-[var(--border)] hover:text-[var(--foreground)]"
              }`}
            >
              {s.navn}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-5">
          <div className="rounded-lg border border-[var(--border)] p-4">
            <p className="text-xs text-[var(--muted)]">{harSaldo ? "Laveste saldo med kjøpet" : "Største uttak fra kassen"}</p>
            <p className={`text-2xl font-bold tabular-nums ${lavest.saldoMed < 0 ? rod : "text-[var(--foreground)]"}`}>{kr(lavest.saldoMed)}</p>
            <p className="text-xs text-[var(--muted)]">{manedLabel(lavest.maned)}</p>
            {harSaldo ? (
              <p className={`mt-2 inline-flex items-center gap-1.5 text-sm font-medium ${holder ? "text-green-700 dark:text-green-400" : rod}`}>
                {holder ? <CircleCheck className="w-4 h-4" aria-hidden="true" /> : <TriangleAlert className="w-4 h-4" aria-hidden="true" />}
                {holder ? "Selskapet har råd" : `Mangler ${kr(-lavest.saldoMed)}`}
              </p>
            ) : (
              <p className="mt-2 text-xs text-[var(--muted)]">Fyll inn hva selskapet har tilgjengelig for å se om det holder.</p>
            )}
          </div>
          <div className="rounded-lg border border-[var(--border)] p-4">
            <p className="text-xs text-[var(--muted)]">{harSaldo ? "Laveste saldo uten kjøpet" : "Største uttak uten kjøpet"}</p>
            <p className={`text-2xl font-bold tabular-nums ${lavestUten.saldoUten < 0 ? rod : "text-[var(--foreground)]"}`}>{kr(lavestUten.saldoUten)}</p>
            <p className="text-xs text-[var(--muted)]">{manedLabel(lavestUten.maned)}</p>
          </div>
          <div className="rounded-lg border border-[var(--border)] p-4">
            <p className="text-xs text-[var(--muted)]">{harSaldo ? "Saldo" : "Endring"} ved slutten, {manedLabel(siste.maned)}</p>
            <p className={`text-2xl font-bold tabular-nums ${siste.saldoMed < 0 ? rod : "text-[var(--foreground)]"}`}>{kr(siste.saldoMed)}</p>
            <p className="text-xs text-[var(--muted)]">Uten kjøpet: {kr(siste.saldoUten)}</p>
          </div>
        </div>

        <div className="mt-6">
          <SaldoDiagram scenarier={scenarier} valgt={valgt.id} harSaldo={harSaldo} />
        </div>
      </div>

      <div className="overflow-x-auto max-h-[32rem] overflow-y-auto border-t border-[var(--border)]">
        <table className="w-full text-sm whitespace-nowrap">
          <caption className="sr-only">Kontantstrøm og saldo per måned for scenariet {valgt.navn}</caption>
          <thead className="sticky top-0 bg-[var(--card)] text-xs text-[var(--muted)]">
            <tr>
              <th className="py-2 px-4 font-medium text-left">Måned</th>
              <th className={th}>Selskapet i dag</th>
              <th className={th}>Dette kjøpet</th>
              <th className={th}>Sum</th>
              <th className={th}>{harSaldo ? "Saldo" : "Akkumulert"}</th>
            </tr>
          </thead>
          <tbody>
            {valgt.rader.map((r) => (
              <tr key={r.maned} className="border-t border-[var(--border)] align-top">
                <td className="py-2 px-4">
                  <span className="text-[var(--foreground)]">{manedLabel(r.maned)}</span>
                  {r.hendelser.length > 0 && <span className="block text-xs text-[var(--muted)] whitespace-normal">{r.hendelser.join(" · ")}</span>}
                </td>
                <td className={`${td} ${r.selskap < 0 ? rod : "text-[var(--foreground)]"}`}>{kr(r.selskap)}</td>
                <td className={`${td} ${r.scenario < 0 ? rod : "text-[var(--foreground)]"}`}>{r.scenario === 0 ? "–" : kr(r.scenario)}</td>
                <td className={`${td} font-semibold ${r.sum < 0 ? rod : "text-[var(--foreground)]"}`}>{kr(r.sum)}</td>
                <td className={`${td} font-semibold ${r.saldoMed < 0 ? rod : "text-[var(--foreground)]"}`}>{kr(r.saldoMed)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
