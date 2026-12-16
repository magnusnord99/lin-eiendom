import { notFound } from "next/navigation";
import Link from "next/link";
import EiendomFaner from "@/components/admin/EiendomFaner";
import { prisma } from "@/lib/prisma";
import { beregnFortjenestefordeling, type Prosjektresultat } from "@/lib/fortjeneste";

export const dynamic = "force-dynamic";

function formatKr(verdi: number): string {
  return `${new Intl.NumberFormat("nb-NO").format(Math.round(verdi))} kr`;
}

const datoFormat = new Intl.DateTimeFormat("nb-NO", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

// Regnestykket fra salgssum ned til fortjeneste etter skatt.
function linjer(r: Prosjektresultat): Array<{ tekst: string; belop: number; hjelp?: string; sum?: boolean }> {
  return [
    { tekst: r.estimert ? "Forventet salgspris" : "Salgssum", belop: r.salgssum },
    {
      tekst: "Salgskostnader",
      belop: -r.salgskostnad,
      hjelp: r.salgskostnadEstimert ? "Regnet fra standardprosenten i Innstillinger. Sett faktisk beløp under Detaljer." : undefined,
    },
    { tekst: "Kjøpesum", belop: -r.kjopesum },
    {
      tekst: "Kjøpsomkostninger",
      belop: -r.kjopsomkostninger,
      hjelp: r.kjopsomkostningerSatt ? undefined : "Ikke satt. Legg inn dokumentavgift og gebyrer under Detaljer.",
    },
    { tekst: r.estimert ? "Oppussing (høyeste av budsjett og utgifter)" : "Utgifter", belop: -r.kostnadsgrunnlag },
    {
      tekst: "Renter og gebyrer på lån",
      belop: -r.finanskostnad,
      hjelp: `Beregnet fra lånene under Økonomi, til ${datoFormat.format(new Date(`${r.renterTil}T00:00:00.000Z`))}. Ikke før renter som utgift i tillegg.`,
    },
    { tekst: r.estimert ? "Estimert fortjeneste før skatt" : "Fortjeneste før skatt", belop: r.fortjeneste, sum: true },
    { tekst: `Selskapsskatt (${formatProsent(r.skattProsent)} %)`, belop: -r.skatt },
    { tekst: "Etter skatt", belop: r.fortjenesteEtterSkatt, sum: true },
  ];
}

function formatProsent(verdi: number): string {
  return new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 2 }).format(verdi);
}

export default async function FortjenestePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const eiendomId = parseInt(id);

  const eiendom = await prisma.bolig.findUnique({ where: { id: eiendomId } });

  if (!eiendom) notFound();

  const resultat = await beregnFortjenestefordeling(prisma, eiendomId);

  return (
    <div>
      <EiendomFaner eiendomId={eiendomId} tittel={eiendom.tittel} aktiv="fortjeneste">
        <Link href="/admin/innstillinger" className="text-sm text-[var(--primary-text)] hover:underline">
          Juster fordelingsnøkkel
        </Link>
      </EiendomFaner>

      {!resultat.beregnet ? (
        <div className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-6">
          <p className="text-sm text-[var(--muted)]">{resultat.grunn}</p>
        </div>
      ) : (
        <>
          <div className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-6 mb-8">
            <h2 className="font-semibold text-[var(--foreground)] mb-2">Oppsummering</h2>
            {resultat.estimert ? (
              <p className="text-sm text-[var(--foreground)] bg-amber-50 dark:bg-amber-400/10 border border-amber-200 dark:border-amber-400/30 rounded-md px-3 py-2 mb-5">
                <strong>Estimat.</strong> Eiendommen er ikke solgt, så beregningen bruker forventet salgspris og det høyeste av
                budsjett ({formatKr(resultat.budsjettert)}) og faktiske utgifter ({formatKr(resultat.totalUtgifter)}). Når
                salgssum, salgskostnader og salgsdato er satt under Detaljer, brukes faktiske tall.
              </p>
            ) : (
              <div className="mb-3" />
            )}
            <table className="w-full max-w-xl text-sm">
              <tbody>
                {linjer(resultat).map((linje) => (
                  <tr key={linje.tekst} className={linje.sum ? "border-t border-[var(--border)]" : ""}>
                    <td className={`py-1.5 pr-4 ${linje.sum ? "font-semibold text-[var(--foreground)]" : "text-[var(--foreground)]"}`}>
                      {linje.tekst}
                      {linje.hjelp && <span className="block text-xs text-[var(--muted)]">{linje.hjelp}</span>}
                    </td>
                    <td className={`py-1.5 text-right align-top tabular-nums whitespace-nowrap ${linje.sum ? "font-bold text-[var(--foreground)]" : "text-[var(--foreground)]"}`}>
                      {formatKr(linje.belop)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="text-xs text-[var(--muted)] mt-4">
              Fordelingen mellom eierne under gjelder fortjenesten før skatt. Løpende driftskostnader og leieinntekter i eiertiden er
              bare med når de er ført som utgifter.
            </p>
          </div>

          <div className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-6 mb-8">
            <h2 className="font-semibold text-[var(--foreground)] mb-3">Fordelingsnøkkel</h2>
            <p className="text-sm text-[var(--foreground)]">
              Fordeling: {formatProsent(resultat.likedelProsent)} % likt, {formatProsent(resultat.arbeidstimerAndelProsent)} % etter arbeidstimer,{" "}
              {formatProsent(resultat.kapitalAndelProsent)} % etter kapital
            </p>
            {resultat.arbeidstimerFallbackBrukt && (
              <p className="text-xs text-[var(--muted)] mt-1">Ingen timer registrert — fordelt likt.</p>
            )}
            {resultat.kapitalFallbackBrukt && (
              <p className="text-xs text-[var(--muted)] mt-1">Ingen innskudd eller utlegg registrert, fordelt likt.</p>
            )}
          </div>

          <div className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-6">
            <h2 className="font-semibold text-[var(--foreground)] mb-5">Fordeling per eier</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[var(--muted)] text-xs border-b border-[var(--border)]">
                    <th className="py-2 pr-4">Eier</th>
                    <th className="py-2 pr-4">Arbeidsandel</th>
                    <th className="py-2 pr-4">Kapitalandel</th>
                    <th className="py-2 pr-4">Likedel</th>
                    <th className="py-2 pr-4">Arbeidsdel</th>
                    <th className="py-2 pr-4">Kapitaldel</th>
                    <th className="py-2">Totalt</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {resultat.perEier.map((rad) => (
                    <tr key={rad.brukerId}>
                      <td className="py-3 pr-4 font-medium text-[var(--foreground)]">{rad.brukerNavn}</td>
                      <td className="py-3 pr-4 text-[var(--foreground)]">{rad.arbeidsandelProsent.toFixed(1)} %</td>
                      <td className="py-3 pr-4 text-[var(--foreground)]">{rad.kapitalandelProsent.toFixed(1)} %</td>
                      <td className="py-3 pr-4 text-[var(--foreground)]">{formatKr(rad.likedel)}</td>
                      <td className="py-3 pr-4 text-[var(--foreground)]">{formatKr(rad.arbeidsdel)}</td>
                      <td className="py-3 pr-4 text-[var(--foreground)]">{formatKr(rad.kapitaldel)}</td>
                      <td className="py-3 font-semibold text-[var(--foreground)]">{formatKr(rad.totalt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="text-xs text-[var(--muted)] mt-4">Avrundet til nærmeste kr.</p>
          </div>
        </>
      )}
    </div>
  );
}
