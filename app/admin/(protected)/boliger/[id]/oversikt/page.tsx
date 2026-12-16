import { notFound } from "next/navigation";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { hentProsjektoversikt } from "@/lib/oversikt";
import { formatHeleKr } from "@/lib/penger";
import { statusLabel } from "@/lib/eiendom-status";
import EiendomFaner from "@/components/admin/EiendomFaner";
import BurnupDiagram from "./BurnupDiagram";
import TellOpp from "@/components/admin/TellOpp";

export const dynamic = "force-dynamic";

const timerFormat = new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 1 });

function Nokkeltall({ label, verdi, hjelp }: { label: string; verdi: React.ReactNode; hjelp?: string }) {
  return (
    <div className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-5">
      <p className="text-xs text-[var(--muted)] mb-1">{label}</p>
      <p className="text-xl font-bold text-[var(--foreground)] tabular-nums">{verdi}</p>
      {hjelp && <p className="text-xs text-[var(--muted)] mt-1">{hjelp}</p>}
    </div>
  );
}

function Forbruk({ brukt, ramme }: { brukt: number; ramme: number }) {
  const andel = ramme > 0 ? Math.min(100, (brukt / ramme) * 100) : 0;
  const over = brukt > ramme;
  return (
    <div className="h-2 rounded-full bg-[var(--surface)] overflow-hidden" aria-hidden>
      <div className={`voks-bredde h-full rounded-full ${over ? "bg-red-600" : "bg-[var(--secondary)]"}`} style={{ width: `${andel}%` }} />
    </div>
  );
}

export default async function OversiktPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const eiendomId = parseInt(id);

  const eiendom = await prisma.bolig.findUnique({ where: { id: eiendomId }, select: { tittel: true, status: true, adresse: true, by: true } });
  if (!eiendom) notFound();

  const o = await hentProsjektoversikt(prisma, eiendomId);
  if (!o) notFound();

  const salgspris = o.salgssum ?? o.forventetSalgspris;
  const ramme = o.budsjettRamme ?? o.planlagteKostnader;

  return (
    <div>
      <EiendomFaner eiendomId={eiendomId} tittel={eiendom.tittel} aktiv="oversikt">
        <span className="text-xs font-medium px-2 py-1 rounded-full bg-[var(--surface)] text-[var(--muted)]">{statusLabel(eiendom.status)}</span>
      </EiendomFaner>

      <div className="inn-rekke grid grid-cols-2 lg:grid-cols-4 gap-4 mb-4">
        <Nokkeltall label="Kjøpesum" verdi={o.kjopesum != null ? <TellOpp verdi={o.kjopesum} format="heleKr" /> : "–"} />
        <Nokkeltall
          label={o.salgssum != null ? "Salgssum" : "Forventet salgspris"}
          verdi={salgspris != null ? <TellOpp verdi={salgspris} format="heleKr" /> : "–"}
        />
        <Nokkeltall
          label={o.fortjenesteErEstimat ? "Estimert fortjeneste" : "Fortjeneste"}
          verdi={o.estimertFortjeneste != null ? <TellOpp verdi={o.estimertFortjeneste} format="heleKr" /> : "–"}
          hjelp={
            o.estimertFortjeneste != null
              ? `Før skatt. Etter salgskostnader, omkostninger, ${o.fortjenesteErEstimat ? "det høyeste av budsjett og utgifter" : "utgifter"} og renter. Se Fortjeneste`
              : "Sett kjøpesum og forventet salgspris under Detaljer"
          }
        />
        <Nokkeltall
          label="Saldo driftskonto"
          verdi={<TellOpp verdi={o.driftskonto.saldo} format="kr" />}
          hjelp={`${formatHeleKr(o.driftskonto.innbetalt)} inn − ${formatHeleKr(o.driftskonto.betaltFraDriftskonto)} betalt fra kontoen`}
        />
      </div>

      <div className="inn-rekke grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        <Nokkeltall
          label="Totale utgifter"
          verdi={<TellOpp verdi={o.totalUtgifter} format="kr" />}
          hjelp={ramme > 0 ? `${Math.round((o.totalUtgifter / ramme) * 100)} % av ${o.budsjettRamme != null ? "kostnadsrammen" : "budsjettet"}` : undefined}
        />
        <Nokkeltall
          label="Budsjett (planlagte kostnader)"
          verdi={<TellOpp verdi={o.planlagteKostnader} format="heleKr" />}
          hjelp={
            o.budsjettRamme != null
              ? `Ramme ${formatHeleKr(o.budsjettRamme)} · ${o.budsjettRamme - o.planlagteKostnader >= 0 ? "ledig" : "over"} ${formatHeleKr(Math.abs(o.budsjettRamme - o.planlagteKostnader))}`
              : undefined
          }
        />
        <Nokkeltall
          label="Totale timer"
          verdi={<TellOpp verdi={o.totaleTimer} format="timer" />}
          hjelp={o.estimerteTimer != null ? `av ${timerFormat.format(o.estimerteTimer)} estimerte` : undefined}
        />
        <Nokkeltall label="Investert av eierne" verdi={<TellOpp verdi={o.totalInvestert} format="kr" />} hjelp="Innskudd + egne utlegg" />
      </div>

      <div className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-6 mb-8">
        <h2 className="font-semibold text-[var(--foreground)] mb-1">Fremdrift mot plan</h2>
        <p className="text-xs text-[var(--muted)] mb-5">Akkumulert per 14 dager fra prosjektstart. Planen er budsjettet fordelt jevnt frem til planlagt ferdig-dato.</p>
        {o.burnup ? (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
            <BurnupDiagram tittel="Utgifter" enhet="kr" punkter={o.burnup.map((p) => ({ dato: p.dato, planlagt: p.planlagtUtgift, faktisk: p.faktiskUtgift }))} />
            <BurnupDiagram tittel="Timer" enhet="t" punkter={o.burnup.map((p) => ({ dato: p.dato, planlagt: p.planlagteTimer, faktisk: p.faktiskeTimer }))} />
          </div>
        ) : (
          <p className="text-sm text-[var(--muted)]">
            {o.burnupMangler}{" "}
            <Link href={`/admin/boliger/${eiendomId}`} className="text-[var(--primary-text)] hover:underline">Gå til Detaljer</Link>
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
        <div className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-6">
          <div className="flex items-center justify-between mb-5">
            <h2 className="font-semibold text-[var(--foreground)]">Budsjettstatus per delprosjekt</h2>
            <Link href={`/admin/boliger/${eiendomId}/budsjett`} className="text-[var(--primary-text)] text-sm hover:underline">Åpne budsjett</Link>
          </div>
          {o.perDelprosjekt.length === 0 ? (
            <p className="text-sm text-[var(--muted)]">Ingen delprosjekter ennå.</p>
          ) : (
            <ul className="space-y-4">
              {o.perDelprosjekt.map((d) => {
                const rest = d.budsjett != null ? d.budsjett - d.faktisk : null;
                return (
                  <li key={d.id}>
                    <div className="flex items-baseline justify-between gap-3 mb-1">
                      <p className="text-sm font-medium text-[var(--foreground)]">{d.navn}</p>
                      <p className="text-sm text-[var(--foreground)] tabular-nums text-right">
                        {formatHeleKr(d.faktisk)}
                        <span className="text-[var(--muted)]"> / {d.budsjett != null ? formatHeleKr(d.budsjett) : "ikke budsjettert"}</span>
                      </p>
                    </div>
                    {d.budsjett != null && d.budsjett > 0 && <Forbruk brukt={d.faktisk} ramme={d.budsjett} />}
                    <p className="text-xs text-[var(--muted)] mt-1">
                      {rest != null && (rest >= 0 ? `${formatHeleKr(rest)} igjen` : `${formatHeleKr(-rest)} over budsjett`)}
                      {rest != null && d.timer > 0 && " · "}
                      {d.timer > 0 && `${timerFormat.format(d.timer)} timer`}
                    </p>
                  </li>
                );
              })}
              {o.faktiskUtenDelprosjekt > 0 && (
                <li className="flex items-baseline justify-between text-sm">
                  <p className="text-[var(--muted)]">Uten delprosjekt</p>
                  <p className="tabular-nums text-[var(--foreground)]">{formatHeleKr(o.faktiskUtenDelprosjekt)}</p>
                </li>
              )}
            </ul>
          )}
        </div>

        <div className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-6">
          <div className="flex items-center justify-between mb-5">
            <h2 className="font-semibold text-[var(--foreground)]">Per eier</h2>
            <Link href={`/admin/boliger/${eiendomId}/fortjeneste`} className="text-[var(--primary-text)] text-sm hover:underline">Se fortjenestefordeling</Link>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-[var(--muted)] text-xs border-b border-[var(--border)]">
                  <th className="py-2 pr-4 font-medium">Eier</th>
                  <th className="py-2 pr-4 font-medium text-right">Innskudd</th>
                  <th className="py-2 pr-4 font-medium text-right">Utlegg</th>
                  <th className="py-2 pr-4 font-medium text-right">Kapitalandel</th>
                  <th className="py-2 pr-4 font-medium text-right">Timer</th>
                  <th className="py-2 font-medium text-right">Timeandel</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {o.perEier.map((rad) => (
                  <tr key={rad.brukerId}>
                    <td className="py-3 pr-4 font-medium text-[var(--foreground)]">{rad.brukerNavn}</td>
                    <td className="py-3 pr-4 text-right tabular-nums">{formatHeleKr(rad.innskudd)}</td>
                    <td className="py-3 pr-4 text-right tabular-nums">{formatHeleKr(rad.utlegg)}</td>
                    <td className="py-3 pr-4 text-right tabular-nums">{rad.kapitalandelProsent.toFixed(1)} %</td>
                    <td className="py-3 pr-4 text-right tabular-nums">{timerFormat.format(rad.timer)}</td>
                    <td className="py-3 text-right tabular-nums">{rad.timeandelProsent.toFixed(1)} %</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-[var(--muted)] mt-4">
            Kapitalandel = (innskudd + egne utlegg) delt på summen for alle eierne.
          </p>
        </div>
      </div>
    </div>
  );
}
