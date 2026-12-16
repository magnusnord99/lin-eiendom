import { CircleCheck, TriangleAlert } from "lucide-react";
import { STRATEGI_LABELS, type ScenarioVisning } from "@/lib/kandidat/kandidat";
import type { Tidslinje } from "@/lib/kandidat/tidslinje";
import { manedLabel } from "@/components/admin/PrognoseTabell";
import { beregnRegnestykke, type RegneLinje } from "@/lib/kalkyle";
import { formatHeleKr } from "@/lib/penger";

const kr = (verdi: number) => formatHeleKr(Math.round(verdi));
const pst = (verdi: number | null) =>
  verdi == null ? "–" : `${verdi.toLocaleString("nb-NO", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;
const mnd = (antall: number) => (antall === 1 ? "1 måned" : `${antall.toLocaleString("nb-NO")} måneder`);

export type ScenarioMedTidslinje = { scenario: ScenarioVisning; tidslinje: Tidslinje };

function Tall({ label, verdi, hjelp }: { label: string; verdi: string; hjelp?: string }) {
  return (
    <div>
      <dt className="text-xs text-[var(--muted)]">{label}</dt>
      <dd className="text-sm font-semibold text-[var(--foreground)] tabular-nums">{verdi}</dd>
      {hjelp && <dd className="text-xs text-[var(--muted)]">{hjelp}</dd>}
    </div>
  );
}

const rod = "text-red-600 dark:text-red-400";

function Linje({ linje }: { linje: RegneLinje }) {
  return (
    <tr className="align-top">
      <th scope="row" className="py-1 pr-3 text-left font-normal text-[var(--foreground)]">
        {linje.navn}
        {linje.hjelp && <span className="block text-xs text-[var(--muted)]">{linje.hjelp}</span>}
      </th>
      <td className="py-1 text-right tabular-nums whitespace-nowrap text-[var(--foreground)]">{kr(linje.belop)}</td>
    </tr>
  );
}

function Sum({ navn, belop, endelig }: { navn: string; belop: number; endelig?: boolean }) {
  return (
    <tr className={`border-t ${endelig ? "border-[var(--foreground)]" : "border-[var(--border)]"}`}>
      <th scope="row" className="py-1.5 pr-3 text-left font-semibold text-[var(--foreground)]">{navn}</th>
      <td className={`py-1.5 text-right tabular-nums whitespace-nowrap font-semibold ${belop < 0 ? rod : "text-[var(--foreground)]"}`}>{kr(belop)}</td>
    </tr>
  );
}

// Regnestykket bak hovedtallet på kortet, linje for linje. Lukket til man åpner det.
function Regnestykke({ scenario: s }: { scenario: ScenarioVisning }) {
  const r = beregnRegnestykke(s.input);
  const salg = s.strategi === "salg";
  return (
    <details className="pt-4 border-t border-[var(--border)] text-sm">
      <summary className="text-[var(--primary-text)] cursor-pointer hover:underline">Vis regnestykket</summary>
      <table className="w-full mt-3">
        <caption className="text-left text-xs text-[var(--muted)] pb-2">
          {salg ? "Fra salgspris til fortjeneste. Kostnader står med minus." : "En vanlig måned med utleie. Kostnader står med minus."}
        </caption>
        <tbody>
          {(salg ? r.salg.linjer : r.leie.linjer).map((linje) => (
            <Linje key={linje.navn} linje={linje} />
          ))}
          {salg ? (
            <>
              <Sum navn="Fortjeneste før skatt" belop={r.salg.forSkatt} />
              <Linje linje={r.salg.skatt} />
              <Sum navn="Fortjeneste etter skatt" belop={r.salg.etterSkatt} endelig />
            </>
          ) : (
            <Sum navn="Kontantstrøm per måned, før skatt" belop={r.leie.kontantstrom} endelig />
          )}
        </tbody>
      </table>
    </details>
  );
}

// Ett kort per scenario, side om side, med det viktigste tallet øverst.
export default function ScenarioResultat({ scenarier }: { scenarier: ScenarioMedTidslinje[] }) {
  return (
    <section aria-labelledby="resultat-tittel">
      <div className="mb-3">
        <h2 id="resultat-tittel" className="font-semibold text-[var(--foreground)]">Resultat</h2>
        <p className="text-xs text-[var(--muted)]">Ett kort per scenario. Oppsettet endres i tabellen lenger ned.</p>
      </div>
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
        {scenarier.map(({ scenario: s, tidslinje: t }) => {
          const salg = s.strategi === "salg";
          const hoved = salg ? s.kalkyle.salg.fortjeneste : s.kalkyle.leie.kontantstromMnd;
          const gjettet = salg ? s.verdiEtterGjettet : s.leieGjettet;
          const bra = hoved >= 0;
          return (
            <article key={s.id} className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-5 flex flex-col gap-4">
              <header className="flex items-start justify-between gap-3">
                <h3 className="font-semibold text-[var(--foreground)] break-words min-w-0">{s.navn}</h3>
                <span className="shrink-0 text-xs font-semibold px-2 py-0.5 rounded-full border border-[var(--border)] text-[var(--primary-text)]">
                  {STRATEGI_LABELS[s.strategi]}{s.utenOppussing ? " som den er" : ""}
                </span>
              </header>

              <div>
                <p className="text-xs text-[var(--muted)]">{salg ? "Fortjeneste etter skatt" : "Kontantstrøm per måned, før skatt"}</p>
                <p className={`text-3xl font-bold tabular-nums ${bra ? "text-[var(--foreground)]" : "text-red-600 dark:text-red-400"} ${gjettet ? "italic" : ""}`}>
                  {kr(hoved)}
                </p>
                <p className={`mt-1 inline-flex items-center gap-1.5 text-sm font-medium ${bra ? "text-green-700 dark:text-green-400" : "text-red-600 dark:text-red-400"}`}>
                  {bra ? <CircleCheck className="w-4 h-4" aria-hidden="true" /> : <TriangleAlert className="w-4 h-4" aria-hidden="true" />}
                  {salg ? (bra ? "Gir overskudd" : "Gir tap") : bra ? "Går i pluss hver måned" : "Går i minus hver måned"}
                </p>
                {gjettet && (
                  <p className="text-xs text-[var(--muted)] mt-1">
                    Bygger på en gjettet {salg ? "salgspris" : "leie"}. Skriv inn din egen i oppsettet.
                  </p>
                )}
              </div>

              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 pt-4 border-t border-[var(--border)]">
                <Tall label="Egenkapitalbehov" verdi={kr(s.kalkyle.egenkapital)} />
                <Tall label="Binder på det meste" verdi={kr(-t.bundet)} hjelp={manedLabel(t.bundetManed)} />
                {s.utenOppussing ? (
                  <Tall label="Oppussing" verdi="Ingen" hjelp={salg ? "Selges som den er" : "Leies ut fra overtakelsen"} />
                ) : (
                  <Tall
                    label="Oppussing"
                    verdi={kr(s.kalkyle.oppussing)}
                    hjelp={t.byggeMnd > 0 ? `${mnd(t.byggeMnd)}, ferdig ${manedLabel(t.ferdig)}` : "Ingen oppussingstid satt"}
                  />
                )}
                {salg ? (
                  <>
                    <Tall label="Pengene tilbake" verdi={t.solgt ? manedLabel(t.solgt) : "–"} hjelp={`Salgspris ${kr(s.verdiEtter)}`} />
                    <Tall label="Avkastning på egenkapital" verdi={pst(s.kalkyle.salg.egenkapitalavkastning)} hjelp="Etter skatt, hele prosjektet" />
                    <Tall label="Skatt på gevinsten" verdi={kr(s.kalkyle.salg.skatt)} />
                  </>
                ) : (
                  <>
                    <Tall label="Leie per måned" verdi={kr(s.leieMnd)} hjelp={`Fra ${manedLabel(t.ferdig)}`} />
                    <Tall label="Netto yield" verdi={pst(s.kalkyle.leie.nettoYield)} hjelp="Før skatt" />
                    <Tall label="Avkastning på egenkapital" verdi={pst(s.kalkyle.leie.egenkapitalavkastning)} hjelp="Per år, før skatt" />
                    <Tall
                      label={s.utenOppussing ? "Verdi" : "Verdi etter oppussing"}
                      verdi={kr(s.verdiEtter)}
                      hjelp={s.verdiEtterGjettet ? (s.utenOppussing ? "Gjettet: lik kjøpesummen" : "Gjettet: kjøpesum + oppussing") : `Egenkapital i boligen ${kr(s.kalkyle.verdi.egenkapitalIBoligen)}`}
                    />
                    <Tall
                      label="Verdiskaping"
                      verdi={kr(s.kalkyle.verdi.verdiskaping)}
                      hjelp={s.verdiEtterGjettet ? "Sett en verdi i oppsettet" : "Verdi minus alt dere har lagt ut"}
                    />
                  </>
                )}
                {s.leieUnderOppussingMnd > 0 && t.byggeMnd > 0 && (
                  <Tall label="Leie under oppussingen" verdi={`${kr(s.leieUnderOppussingMnd)} /mnd`} hjelp={`I ${mnd(t.byggeMnd)}`} />
                )}
              </dl>

              <Regnestykke scenario={s} />
            </article>
          );
        })}
      </div>
    </section>
  );
}
