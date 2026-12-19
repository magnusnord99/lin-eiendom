import Link from "next/link";
import BoligLenke from "@/components/admin/BoligLenke";
import { prisma } from "@/lib/prisma";
import {
  beregnLangtidsprognose, hentForutsetninger, hentPrognoseEiendommer,
  HORISONTER, SCENARIER, SCENARIO_JUSTERING, SCENARIO_LABELS, type Scenario,
} from "@/lib/langtidsprognose";
import { formatHeleKr } from "@/lib/penger";
import LangtidsDiagram from "@/components/admin/LangtidsDiagram";
import LangtidsTabell from "@/components/admin/LangtidsTabell";

export const dynamic = "force-dynamic";

const kr = (verdi: number) => formatHeleKr(Math.round(verdi));
const pst = (verdi: number) => `${verdi.toLocaleString("nb-NO", { maximumFractionDigits: 2 })} %`;
const pp = (verdi: number) => `${verdi > 0 ? "+" : verdi < 0 ? "−" : ""}${Math.abs(verdi).toLocaleString("nb-NO", { maximumFractionDigits: 2 })}`;
const rod = "text-red-600 dark:text-red-400";

type Sok = { aar?: string; scenario?: string; med?: string; uten?: string; bare?: string };

// Kontantstrøm, boligverdi og gjeld flere år frem, for boligene selskapet eier og for
// kjøp som vurderes. Valgene ligger i adressen, så en visning kan deles som lenke.
export default async function LangtidsprognosePage({ searchParams }: { searchParams: Promise<Sok> }) {
  const sok = await searchParams;
  const horisont = HORISONTER.find((h) => String(h) === sok.aar) ?? 10;
  const scenario: Scenario = SCENARIER.find((s) => s === sok.scenario) ?? "forventet";
  const med = new Set((sok.med ?? "").split(",").filter(Boolean));
  const uten = new Set((sok.uten ?? "").split(",").filter(Boolean));

  const iDag = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Oslo" }).format(new Date());
  const [alle, forutsetninger] = await Promise.all([hentPrognoseEiendommer(prisma, iDag), hentForutsetninger(prisma)]);
  // Boliger selskapet eier er med til de slås av; kjøp som vurderes er av til de slås på.
  // `bare` viser én bolig alene (lenken fra boligens Økonomi-fane) til noe slås av eller på.
  const bare = alle.some((e) => e.id === sok.bare) ? sok.bare : undefined;
  const erMed = (e: { id: string; planlagt: boolean }) => (bare != null ? e.id === bare : e.planlagt ? med.has(e.id) : !uten.has(e.id));
  const valgte = alle.filter(erMed);

  const beregn = (s: Scenario) => beregnLangtidsprognose({ eiendommer: valgte, forutsetninger, justering: SCENARIO_JUSTERING[s], iDag, aar: horisont });
  const prognose = beregn(scenario);
  const siste = prognose.samlet[prognose.samlet.length - 1];
  const sammenligning = SCENARIER.map((s) => ({ scenario: s, prognose: s === scenario ? prognose : beregn(s) }));

  const lenke = (endring: { aar?: number; scenario?: Scenario; bytt?: { id: string; planlagt: boolean } }) => {
    // Fra visningen av én bolig: skriv ut hva som er med, så bryteren virker som ventet.
    const nyMed = bare != null ? new Set(alle.filter((e) => e.planlagt && e.id === bare).map((e) => e.id)) : new Set(med);
    const nyUten = bare != null ? new Set(alle.filter((e) => !e.planlagt && e.id !== bare).map((e) => e.id)) : new Set(uten);
    if (endring.bytt) {
      const sett = endring.bytt.planlagt ? nyMed : nyUten;
      if (sett.has(endring.bytt.id)) sett.delete(endring.bytt.id);
      else sett.add(endring.bytt.id);
    }
    const params = new URLSearchParams();
    const aar = endring.aar ?? horisont;
    const valgtScenario = endring.scenario ?? scenario;
    if (aar !== 10) params.set("aar", String(aar));
    if (valgtScenario !== "forventet") params.set("scenario", valgtScenario);
    if (nyMed.size > 0) params.set("med", [...nyMed].join(","));
    if (nyUten.size > 0) params.set("uten", [...nyUten].join(","));
    if (bare != null && !endring.bytt) {
      params.delete("med");
      params.delete("uten");
      params.set("bare", bare);
    }
    const tekst = params.toString();
    return `/admin/okonomi/prognose${tekst ? `?${tekst}` : ""}`;
  };

  const pille = (aktiv: boolean) =>
    `px-3 py-1.5 rounded-md text-sm font-medium border transition-colors ${
      aktiv
        ? "bg-[var(--primary)] text-white border-[var(--primary)]"
        : "bg-[var(--card)] text-[var(--foreground)] border-[var(--border)] hover:bg-[var(--surface)]"
    }`;

  const kort = [
    { label: `Kontantstrøm år 1`, verdi: kr(prognose.samlet[0].kontantstrom), negativ: prognose.samlet[0].kontantstrom < 0, hjelp: `År ${horisont}: ${kr(siste.kontantstrom)}` },
    { label: `Akkumulert kontantstrøm, ${horisont} år`, verdi: kr(siste.akkumulert), negativ: siste.akkumulert < 0, hjelp: "Summen av alle årene" },
    { label: `Egenkapital i boligene, år ${horisont}`, verdi: kr(siste.egenkapital), negativ: siste.egenkapital < 0, hjelp: `Verdi ${kr(siste.verdi)} − gjeld ${kr(siste.restgjeld)}` },
    { label: `Samlet, år ${horisont}`, verdi: kr(siste.egenkapital + siste.akkumulert), negativ: siste.egenkapital + siste.akkumulert < 0, hjelp: "Egenkapital + akkumulert kontantstrøm" },
  ];
  const j = SCENARIO_JUSTERING[scenario];
  const eide = alle.filter((e) => !e.planlagt);
  const planlagte = alle.filter((e) => e.planlagt);

  const eiendomsliste = (rader: typeof alle, tittel: string, tom: string) => (
    <div>
      <h3 className="text-sm font-semibold text-[var(--foreground)] mb-2">{tittel}</h3>
      {rader.length === 0 ? (
        <p className="text-sm text-[var(--muted)]">{tom}</p>
      ) : (
        <ul className="divide-y divide-[var(--border)] border border-[var(--border)] rounded-lg">
          {rader.map((e) => {
            const paa = erMed(e);
            const egen = [
              e.prisvekst != null ? `prisvekst ${pst(e.prisvekst)}` : "",
              e.leievekst != null ? `leievekst ${pst(e.leievekst)}` : "",
              e.kostnadsvekst != null ? `kostnadsvekst ${pst(e.kostnadsvekst)}` : "",
              e.kjop ? `kjøpes ${e.kjop.dato.split("-").reverse().join(".")} for ${kr(e.kjop.kjopesum)}` : "",
              e.salg ? `selges ${e.salg.dato.split("-").reverse().join(".")}${e.salg.sum != null ? ` for ${kr(e.salg.sum)}` : ""}` : "",
            ].filter(Boolean);
            const slutt = prognose.perEiendom.find((p) => p.id === e.id)?.aar.at(-1);
            return (
              <li key={e.id} className="flex items-center justify-between gap-4 px-4 py-2.5 text-sm">
                <span className="min-w-0">
                  <span className={`block font-medium truncate ${paa ? "text-[var(--foreground)]" : "text-[var(--muted)]"}`}>
                    {/^\d+$/.test(e.id) ? <BoligLenke id={e.id} tittel={e.tittel} /> : e.tittel}
                  </span>
                  <span className="block text-xs text-[var(--muted)] truncate">
                    {egen.length > 0 ? egen.join(" · ") : "Selskapets forutsetninger"}
                    {slutt && ` · egenkapital år ${horisont}: ${kr(slutt.egenkapital)}`}
                  </span>
                </span>
                <span className="flex items-center gap-3 shrink-0">
                  {/^\d+$/.test(e.id) && (
                    <Link href={`/admin/boliger/${e.id}/okonomi`} className="text-[var(--primary-text)] hover:underline">Endre</Link>
                  )}
                  <Link href={lenke({ bytt: e })} scroll={false} role="switch" aria-checked={paa} aria-label={`${e.tittel} i prognosen`} className={pille(paa)}>
                    {paa ? "Med" : "Ikke med"}
                  </Link>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );

  return (
    <div>
      <Link href="/admin/okonomi" className="text-sm text-[var(--muted)] hover:text-[var(--foreground)]">← Økonomi</Link>
      <div className="flex flex-wrap items-end justify-between gap-4 mt-2 mb-6">
        <div>
          <h1 className="text-2xl font-bold text-[var(--foreground)]">Langtidsprognose</h1>
          <p className="text-sm text-[var(--muted)] mt-1">Kontantstrøm, boligverdi og gjeld {horisont} år frem. Nominelle kroner før skatt.</p>
        </div>
        <div className="flex flex-wrap gap-x-6 gap-y-3">
          <div className="flex items-center gap-1.5" role="group" aria-label="Horisont">
            {HORISONTER.map((h) => (
              <Link key={h} href={lenke({ aar: h })} scroll={false} aria-current={h === horisont ? "true" : undefined} className={pille(h === horisont)}>{h} år</Link>
            ))}
          </div>
          <div className="flex items-center gap-1.5" role="group" aria-label="Scenario">
            {SCENARIER.map((s) => (
              <Link key={s} href={lenke({ scenario: s })} scroll={false} aria-current={s === scenario ? "true" : undefined} className={pille(s === scenario)}>{SCENARIO_LABELS[s]}</Link>
            ))}
          </div>
        </div>
      </div>

      {valgte.length === 0 ? (
        <p className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-6 text-sm text-[var(--muted)] mb-8">
          Ingen boliger er med i prognosen. Slå på minst én under.
        </p>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
            {kort.map((k) => (
              <div key={k.label} className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-5">
                <p className="text-xs text-[var(--muted)] mb-1">{k.label}</p>
                <p className={`text-xl font-bold tabular-nums ${k.negativ ? rod : "text-[var(--foreground)]"}`}>{k.verdi}</p>
                <p className="text-xs text-[var(--muted)] mt-1">{k.hjelp}</p>
              </div>
            ))}
          </div>

          <div className="mb-8">
            <LangtidsDiagram aar={prognose.samlet.map((a) => ({ aar: a.aar, til: a.til, kontantstrom: a.driftskontantstrom, salgOgKjop: a.salg + a.kjop, verdi: a.verdi, restgjeld: a.restgjeld, egenkapital: a.egenkapital }))} />
          </div>
        </>
      )}

      <div className="grid lg:grid-cols-2 gap-8 mb-8">
        <section className="min-w-0 bg-[var(--card)] rounded-xl border border-[var(--border)] p-6 space-y-5">
          <div>
            <h2 className="font-semibold text-[var(--foreground)]">Hva er med</h2>
            <p className="text-sm text-[var(--muted)] mt-1">Slå boliger av og på for å se selskapet med og uten dem. Kjøp som vurderes er av til du slår dem på.</p>
          </div>
          {eiendomsliste(eide, "Boliger vi eier", "Ingen boliger ennå.")}
          {eiendomsliste(planlagte, "Kjøp som vurderes", "Ingen kjøp vurderes. Boliger med status «Vurderes» dukker opp her, med kjøpsdato og kjøpesum fra Detaljer.")}
        </section>

        <section className="min-w-0 bg-[var(--card)] rounded-xl border border-[var(--border)] p-6 space-y-5">
          <div>
            <h2 className="font-semibold text-[var(--foreground)]">Forutsetninger og scenarier</h2>
            <p className="text-sm text-[var(--muted)] mt-1">
              Selskapets standard: prisvekst {pst(forutsetninger.prisvekst)}, leievekst {pst(forutsetninger.leievekst)}, kostnadsvekst {pst(forutsetninger.kostnadsvekst)} per år
              og renteendring {pp(forutsetninger.renteendring)} prosentpoeng.{" "}
              <Link href="/admin/innstillinger" className="text-[var(--primary-text)] hover:underline">Endre</Link>
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm whitespace-nowrap">
              <thead>
                <tr className="text-left text-xs text-[var(--muted)]">
                  <th className="py-1.5 pr-3 font-medium">Scenario</th>
                  <th className="py-1.5 px-2 font-medium text-right">Pris</th>
                  <th className="py-1.5 px-2 font-medium text-right">Leie</th>
                  <th className="py-1.5 px-2 font-medium text-right">Kostnad</th>
                  <th className="py-1.5 px-2 font-medium text-right">Rente</th>
                  <th className="py-1.5 px-2 font-medium text-right">Akkumulert</th>
                  <th className="py-1.5 pl-2 font-medium text-right">Egenkapital</th>
                </tr>
              </thead>
              <tbody>
                {sammenligning.map(({ scenario: s, prognose: p }) => {
                  const slutt = p.samlet[p.samlet.length - 1];
                  const just = SCENARIO_JUSTERING[s];
                  return (
                    <tr key={s} className={`border-t border-[var(--border)] ${s === scenario ? "font-semibold" : ""}`}>
                      <td className="py-2 pr-3">
                        <Link href={lenke({ scenario: s })} scroll={false} className="text-[var(--primary-text)] hover:underline">{SCENARIO_LABELS[s]}</Link>
                      </td>
                      <td className="py-2 px-2 text-right tabular-nums">{pst(forutsetninger.prisvekst + just.prisvekst)}</td>
                      <td className="py-2 px-2 text-right tabular-nums">{pst(forutsetninger.leievekst + just.leievekst)}</td>
                      <td className="py-2 px-2 text-right tabular-nums">{pst(forutsetninger.kostnadsvekst + just.kostnadsvekst)}</td>
                      <td className="py-2 px-2 text-right tabular-nums">{pp(forutsetninger.renteendring + just.renteendring)}</td>
                      <td className={`py-2 px-2 text-right tabular-nums ${slutt.akkumulert < 0 ? rod : ""}`}>{kr(slutt.akkumulert)}</td>
                      <td className={`py-2 pl-2 text-right tabular-nums ${slutt.egenkapital < 0 ? rod : ""}`}>{kr(slutt.egenkapital)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-[var(--muted)]">
            Akkumulert kontantstrøm og egenkapital etter {horisont} år. Rente er endring i prosentpoeng fra dagens lånerenter.
            {scenario !== "forventet" && ` ${SCENARIO_LABELS[scenario]} justerer også boliger med egne forutsetninger: pris ${pp(j.prisvekst)}, leie ${pp(j.leievekst)}, kostnad ${pp(j.kostnadsvekst)} prosentpoeng.`}
          </p>
        </section>
      </div>

      {valgte.length > 0 && (
        <>
          <section className="bg-[var(--card)] rounded-xl border border-[var(--border)] overflow-hidden mb-8">
            <h2 className="font-semibold text-[var(--foreground)] p-6 pb-4">År for år, {valgte.length === 1 ? valgte[0].tittel : `${valgte.length} boliger samlet`}</h2>
            <LangtidsTabell aar={prognose.samlet} />
          </section>

          {valgte.length > 1 && (
            <section className="space-y-3 mb-8">
              <h2 className="font-semibold text-[var(--foreground)]">Per bolig</h2>
              {prognose.perEiendom.map((e) => (
                <details key={e.id} className="bg-[var(--card)] rounded-xl border border-[var(--border)] overflow-hidden">
                  <summary className="px-6 py-3.5 cursor-pointer text-sm flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
                    <span className="font-medium text-[var(--foreground)]">{/^\d+$/.test(e.id) ? <BoligLenke id={e.id} tittel={e.tittel} /> : e.tittel}{e.planlagt && <span className="font-normal text-[var(--muted)]"> · vurderes</span>}</span>
                    <span className="text-[var(--muted)] tabular-nums">
                      akkumulert {kr(e.aar[e.aar.length - 1].akkumulert)} · egenkapital {kr(e.aar[e.aar.length - 1].egenkapital)}
                    </span>
                  </summary>
                  <LangtidsTabell aar={e.aar} />
                </details>
              ))}
            </section>
          )}
        </>
      )}

      <p className="text-xs text-[var(--muted)] max-w-3xl">
        Prognosen regnes måned for måned fra lån, inntekter og kostnader som er lagt inn under Økonomi på hver bolig, og summeres i tolvmånedersperioder fra og med denne måneden.
        Leie og driftskostnader justeres én gang i året, engangsbeløp justeres ikke, og boligverdien vokser jevnt fra estimert verdi nå (eller kjøpesum pluss utgifter når den mangler).
        En bolig under oppussing løftes til estimert verdi etter oppussing på planlagt ferdig-dato. Renteendringen gjelder alle lån fra første termin.
        Skatt, vedlikehold som ikke er lagt inn som kostnad, og ledighet er ikke med. Kjøp som vurderes belaster egenkapitalen (kjøpesum minus lån) i kjøpsmåneden.
      </p>
    </div>
  );
}
