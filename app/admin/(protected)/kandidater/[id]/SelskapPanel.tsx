"use client";

import { useState } from "react";
import { CircleCheck, TriangleAlert } from "lucide-react";
import type { ScenarioManed, SelskapManed } from "@/lib/kandidat/tidslinje";
import { manedLabel } from "@/components/admin/PrognoseTabell";
import { settDisponibeltAction, settPlanlagtKjopAction } from "../actions";
import { TallFelt, kjor, kr, inputKlasse } from "./KandidatPanel";

export type SelskapScenario = {
  id: number; navn: string; strategi: string;
  // Boligens verdi etter oppussingen, og om den bare er en gjetning.
  verdiEtter: number; verdiEtterGjettet: boolean;
  // Selskapet måned for måned med dette scenariet lagt oppå.
  rader: SelskapManed[];
  // Scenariet alene, fra og med kjøpsmåneden.
  prosjekt: ScenarioManed[];
};

type Visning = "selskap" | "prosjekt";

// Periodene brukeren kan velge, i måneder.
const HORISONTER = [36, 60, 120] as const;
const periode = (maneder: number) => (maneder % 12 === 0 ? `${maneder / 12} år` : `${maneder} måneder`);
type Serie = { id: number; navn: string; verdier: number[] };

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

// Én linje per scenario, og eventuelt en stiplet grunnlinje («uten kjøpet»).
function SaldoDiagram({
  tittel, maneder, serier, grunnlinje, valgt, antallScenarier,
}: {
  tittel: string; maneder: string[]; serier: Serie[]; grunnlinje: number[] | null; valgt: number; antallScenarier: number;
}) {
  const [aktivRaa, settAktiv] = useState<number | null>(null);
  const vist = serier.slice(0, MAKS_I_DIAGRAM);
  const uten = grunnlinje ?? [];
  const n = maneder.length;
  if (n < 2) return null;
  // Etter bytte av visning kan den avleste måneden ligge utenfor den nye perioden.
  const aktiv = aktivRaa != null && aktivRaa < n ? aktivRaa : null;

  const alle = [...uten, ...vist.flatMap((s) => s.verdier)];
  const ticks = akse(Math.min(...alle), Math.max(...alle));
  const yMin = ticks[0];
  const yMaks = ticks[ticks.length - 1];
  const x = (i: number) => MARG.venstre + (INNER_B * i) / (n - 1);
  const y = (v: number) => MARG.topp + INNER_H - ((v - yMin) / (yMaks - yMin)) * INNER_H;
  const sti = (verdier: number[]) => verdier.map((v, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  // Første måned og hvert årsskifte. Et årsskifte rett etter starten ville kollidert med den.
  const visEtikett = (i: number) => i === 0 || (i >= Math.ceil(n / 9) && maneder[i].endsWith("-01"));

  function finnManed(e: React.PointerEvent<SVGSVGElement>) {
    const boks = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - boks.left) / boks.width) * B;
    settAktiv(Math.max(0, Math.min(n - 1, Math.round(((px - MARG.venstre) / INNER_B) * (n - 1)))));
  }

  return (
    <figure>
      <figcaption className="mb-2">
        <span className="block text-sm font-semibold text-[var(--foreground)]">{tittel}</span>
        <span className="flex flex-wrap gap-x-4 gap-y-1 mt-1.5 text-xs text-[var(--foreground)]">
          {grunnlinje && (
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block w-4 border-t-2 border-dashed border-[var(--muted)]" aria-hidden="true" />
              Uten kjøpet{aktiv != null && <span className="tabular-nums text-[var(--muted)]"> {kr(uten[aktiv])}</span>}
            </span>
          )}
          {vist.map((s, i) => (
            <span key={s.id} className={`inline-flex items-center gap-1.5 ${s.id === valgt ? "font-semibold" : ""}`}>
              <span className={`inline-block w-4 h-0.5 rounded ${FARGER[i].bakgrunn}`} aria-hidden="true" />
              {s.navn}{aktiv != null && <span className="tabular-nums font-normal text-[var(--muted)]"> {kr(s.verdier[aktiv])}</span>}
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
        aria-label={`${tittel}. Linjediagram med én linje per scenario. Tallene står i tabellen under.`}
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
        {grunnlinje && (
          <path d={sti(uten)} fill="none" className="tegn-linje stroke-[var(--muted)]" strokeWidth={2} strokeDasharray="5 4" strokeLinejoin="round" />
        )}
        {vist.map((s, i) => (
          <path
            key={s.id}
            d={sti(s.verdier)}
            fill="none"
            className={`tegn-linje ${FARGER[i].strek}`}
            strokeWidth={s.id === valgt ? 3 : 2}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        ))}
        {aktiv != null &&
          vist.map((s, i) => (
            <circle key={s.id} cx={x(aktiv)} cy={y(s.verdier[aktiv])} r={4.5} className={`${FARGER[i].fyll} stroke-[var(--card)]`} strokeWidth={2} />
          ))}
      </svg>
      {antallScenarier > MAKS_I_DIAGRAM && (
        <p className="text-xs text-[var(--muted)] mt-1">Diagrammet viser de {MAKS_I_DIAGRAM} første scenariene. Alle kan velges i tabellen.</p>
      )}
    </figure>
  );
}

export default function SelskapPanel({
  kandidatId, scenarier: alle, kjopsmaned, kjopsmanedValgt, forste, disponibelt,
}: {
  kandidatId: number;
  scenarier: SelskapScenario[];
  // Måneden kjøpet er lagt til, og om den er valgt av brukeren eller bare foreslått.
  kjopsmaned: string;
  kjopsmanedValgt: boolean;
  forste: string;
  disponibelt: number | null;
}) {
  const [valgtId, settValgtId] = useState(alle[0]?.id);
  const [visning, settVisning] = useState<Visning>("selskap");
  const [horisont, settHorisont] = useState<number>(HORISONTER[0]);
  // Alt under regnes på den valgte perioden.
  const scenarier = alle.map((sc) => {
    const rader = sc.rader.slice(0, horisont);
    const sisteManed = rader[rader.length - 1]?.maned ?? "";
    return { ...sc, rader, prosjekt: sc.prosjekt.filter((m) => m.maned <= sisteManed) };
  });
  const [feil, setFeil] = useState("");
  const valgt = scenarier.find((s) => s.id === valgtId) ?? scenarier[0];
  if (!valgt) return null;

  const harSaldo = disponibelt != null;
  const lavest = valgt.rader.reduce((min, r) => (r.saldoMed < min.saldoMed ? r : min), valgt.rader[0]);
  const lavestUten = valgt.rader.reduce((min, r) => (r.saldoUten < min.saldoUten ? r : min), valgt.rader[0]);
  const siste = valgt.rader[valgt.rader.length - 1];
  const holder = lavest.saldoMed >= 0;
  const prosjekt = visning === "prosjekt";
  // Prosjektet alene: laveste punkt, første måned i pluss og status ved slutten.
  const p = valgt.prosjekt;
  const pLavest = p.reduce((min, r) => (r.akkumulert < min.akkumulert ? r : min), p[0]);
  const pSiste = p[p.length - 1];
  const pTjentInn = p.find((r, i) => i > 0 && r.akkumulert >= 0)?.maned ?? null;
  // Ved utleie står verdien igjen i boligen: verdien minus det som er igjen av lånet.
  const iBoligen = valgt.strategi === "salg" ? 0 : valgt.verdiEtter - pSiste.restgjeld;
  const th = "py-2 px-3 font-medium text-right";
  const td = "py-2 px-3 text-right tabular-nums";
  const rod = "text-red-600 dark:text-red-400";

  return (
    <section className="bg-[var(--card)] rounded-xl border border-[var(--border)]" aria-labelledby="selskap-tittel">
      <div className="p-5 pb-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="selskap-tittel" className="font-semibold text-[var(--foreground)]">
              {prosjekt ? "Økonomien i dette prosjektet" : "Selskapets økonomi med dette kjøpet"}
            </h2>
            <p className="text-xs text-[var(--muted)] max-w-3xl">
              {prosjekt
                ? `Bare pengene dette kjøpet tar ut og gir tilbake, ${periode(valgt.rader.length)} frem. Leie, kostnader og rente er holdt uendret.`
                : `Kontantstrømmen fra boligene selskapet har i dag, med og uten dette kjøpet, ${periode(valgt.rader.length)} frem. Leie, kostnader og rente er holdt uendret.`}
            </p>
          </div>
          <div role="radiogroup" aria-label="Hva som vises" className="inline-flex max-w-full rounded-md border border-[var(--border)] overflow-hidden">
            {([["selskap", "Hele selskapet"], ["prosjekt", "Bare dette prosjektet"]] as const).map(([verdi, navn]) => (
              <button
                key={verdi}
                type="button"
                role="radio"
                aria-checked={visning === verdi}
                onClick={() => settVisning(verdi)}
                className={`px-3 py-1.5 text-sm font-medium transition-colors ${
                  visning === verdi ? "bg-[var(--primary)] text-white" : "bg-[var(--card)] text-[var(--muted)] hover:text-[var(--foreground)]"
                }`}
              >
                {navn}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-x-6 gap-y-3 mt-4">
          <div>
            <span className="block text-xs font-medium text-[var(--muted)] mb-1">Periode</span>
            <div role="radiogroup" aria-label="Periode" className="inline-flex rounded-md border border-[var(--border)] overflow-hidden">
              {HORISONTER.filter((h) => h === HORISONTER[0] || alle[0]?.rader.length >= h).map((h) => (
                <button
                  key={h}
                  type="button"
                  role="radio"
                  aria-checked={horisont === h}
                  onClick={() => settHorisont(h)}
                  className={`px-3 py-2 text-sm font-medium transition-colors ${
                    horisont === h ? "bg-[var(--primary)] text-white" : "bg-[var(--card)] text-[var(--muted)] hover:text-[var(--foreground)]"
                  }`}
                >
                  {periode(h)}
                </button>
              ))}
            </div>
          </div>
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
          <div className={prosjekt ? "hidden" : ""}>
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

        {prosjekt ? (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-5">
          <div className="rounded-lg border border-[var(--border)] p-4">
            <p className="text-xs text-[var(--muted)]">Binder på det meste</p>
            <p className="text-2xl font-bold tabular-nums text-[var(--foreground)]">{kr(Math.max(0, -pLavest.akkumulert))}</p>
            <p className="text-xs text-[var(--muted)]">{manedLabel(pLavest.maned)}</p>
          </div>
          <div className="rounded-lg border border-[var(--border)] p-4">
            <p className="text-xs text-[var(--muted)]">Pengene er tjent inn igjen</p>
            <p className="text-2xl font-bold text-[var(--foreground)]">{pTjentInn ? manedLabel(pTjentInn) : "Ikke i perioden"}</p>
            <p className="text-xs text-[var(--muted)]">
              {pTjentInn ? "Første måned prosjektet er i pluss samlet" : "Ved slutten av perioden er prosjektet fortsatt i minus samlet"}
            </p>
          </div>
          {valgt.strategi === "salg" ? (
            <div className="rounded-lg border border-[var(--border)] p-4">
              <p className="text-xs text-[var(--muted)]">Samlet ved slutten, {manedLabel(pSiste.maned)}</p>
              <p className={`text-2xl font-bold tabular-nums ${pSiste.akkumulert < 0 ? rod : "text-[var(--foreground)]"}`}>{kr(pSiste.akkumulert)}</p>
              <p className="text-xs text-[var(--muted)]">Etter salg, innfridd lån og skatt</p>
            </div>
          ) : (
            <div className="rounded-lg border border-[var(--border)] p-4">
              <p className="text-xs text-[var(--muted)]">Resultat med boligens verdi, {manedLabel(pSiste.maned)}</p>
              <p className={`text-2xl font-bold tabular-nums ${pSiste.akkumulert + iBoligen < 0 ? rod : "text-[var(--foreground)]"} ${valgt.verdiEtterGjettet ? "italic" : ""}`}>
                {kr(pSiste.akkumulert + iBoligen)}
              </p>
              <p className="text-xs text-[var(--muted)]">
                Kontantstrøm {kr(pSiste.akkumulert)} + egenkapital i boligen {kr(iBoligen)}.{" "}
                {valgt.verdiEtterGjettet ? "Verdien er gjettet." : "Før salgskostnader og skatt."}
              </p>
            </div>
          )}
        </div>
        ) : (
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
        )}

        <div className="mt-6">
          {prosjekt ? (
            <SaldoDiagram
              tittel="Samlet kontantstrøm fra kjøpet, måned for måned"
              maneder={p.map((r) => r.maned)}
              serier={scenarier.map((sc) => ({ id: sc.id, navn: sc.navn, verdier: sc.prosjekt.map((r) => r.akkumulert) }))}
              grunnlinje={null}
              valgt={valgt.id}
              antallScenarier={scenarier.length}
            />
          ) : (
            <SaldoDiagram
              tittel={harSaldo ? "Penger på konto, måned for måned" : "Endring i kassen, måned for måned"}
              maneder={valgt.rader.map((r) => r.maned)}
              serier={scenarier.map((sc) => ({ id: sc.id, navn: sc.navn, verdier: sc.rader.map((r) => r.saldoMed) }))}
              grunnlinje={valgt.rader.map((r) => r.saldoUten)}
              valgt={valgt.id}
              antallScenarier={scenarier.length}
            />
          )}
        </div>
      </div>

      <div className="overflow-x-auto max-h-[32rem] overflow-y-auto border-t border-[var(--border)]">
        {prosjekt ? (
        <table className="w-full text-sm whitespace-nowrap">
          <caption className="sr-only">Kontantstrøm per måned for scenariet {valgt.navn}, bare dette prosjektet</caption>
          <thead className="sticky top-0 bg-[var(--card)] text-xs text-[var(--muted)]">
            <tr>
              <th className="py-2 px-4 font-medium text-left">Måned</th>
              <th className={th}>Kjøp</th>
              <th className={th}>Oppussing</th>
              <th className={th}>Leie</th>
              <th className={th}>Drift</th>
              <th className={th}>Renter og avdrag</th>
              <th className={th}>Salg</th>
              <th className={th}>Kontantstrøm</th>
              <th className={th}>Samlet</th>
            </tr>
          </thead>
          <tbody>
            {p.map((r) => {
              const laan = r.renter + r.avdrag;
              return (
                <tr key={r.maned} className="border-t border-[var(--border)] align-top">
                  <td className="py-2 px-4">
                    <span className="text-[var(--foreground)]">{manedLabel(r.maned)}</span>
                    {r.hendelser.length > 0 && <span className="block text-xs text-[var(--muted)] whitespace-normal">{r.hendelser.join(" · ")}</span>}
                  </td>
                  <td className={`${td} ${-r.kjop < 0 ? rod : "text-[var(--foreground)]"}`}>{r.kjop === 0 ? "–" : kr(-r.kjop)}</td>
                  <td className={`${td} ${-r.oppussing < 0 ? rod : "text-[var(--foreground)]"}`}>{r.oppussing === 0 ? "–" : kr(-r.oppussing)}</td>
                  <td className={`${td} ${r.leie < 0 ? rod : "text-[var(--foreground)]"}`}>{r.leie === 0 ? "–" : kr(r.leie)}</td>
                  <td className={`${td} ${-r.drift < 0 ? rod : "text-[var(--foreground)]"}`}>{r.drift === 0 ? "–" : kr(-r.drift)}</td>
                  <td className={`${td} ${laan > 0 ? rod : "text-[var(--foreground)]"}`}>{laan === 0 ? "–" : kr(-laan)}</td>
                  <td className={`${td} ${r.salg < 0 ? rod : "text-[var(--foreground)]"}`}>{r.salg === 0 ? "–" : kr(r.salg)}</td>
                  <td className={`${td} font-semibold ${r.kontantstrom < 0 ? rod : "text-[var(--foreground)]"}`}>{kr(r.kontantstrom)}</td>
                  <td className={`${td} font-semibold ${r.akkumulert < 0 ? rod : "text-[var(--foreground)]"}`}>{kr(r.akkumulert)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
        ) : (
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
        )}
      </div>
    </section>
  );
}
