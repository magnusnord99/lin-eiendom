import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { hentOkonomi, nokkeltallFor, beregnLaan } from "@/lib/okonomi";
import { formatHeleKr } from "@/lib/penger";
import EiendomFaner from "@/components/admin/EiendomFaner";
import OkonomiPanel from "./OkonomiPanel";

export const dynamic = "force-dynamic";

const pst = (verdi: number | null) => (verdi == null ? "–" : `${verdi.toLocaleString("nb-NO", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`);

export default async function OkonomiPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const eiendomId = parseInt(id);
  const [eiendom] = Number.isInteger(eiendomId) ? await hentOkonomi(prisma, eiendomId) : [];
  if (!eiendom) notFound();

  const iDag = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Oslo" }).format(new Date());
  const tall = nokkeltallFor(eiendom, iDag);
  const scenarier = [1, 2, 3].map((tillegg) => ({ tillegg, tall: nokkeltallFor(eiendom, iDag, tillegg) }));
  const kr = (verdi: number) => formatHeleKr(Math.round(verdi));

  const kort = [
    { label: "Kontantstrøm per måned", verdi: kr(tall.kontantstrom), negativ: tall.kontantstrom < 0, hjelp: "Etter drift, renter og avdrag" },
    { label: "Lånekostnad per måned", verdi: kr(tall.laanekostnad), hjelp: `Renter ${kr(tall.renter)} · avdrag ${kr(tall.avdrag)}` },
    { label: "Netto yield", verdi: pst(tall.nettoYield), hjelp: `Brutto ${pst(tall.bruttoYield)}` },
    { label: "Avkastning på egenkapital", verdi: pst(tall.egenkapitalavkastning), hjelp: `Egenkapital ${kr(tall.egenkapital)}` },
    { label: "Restgjeld", verdi: kr(tall.restgjeld), hjelp: `Belåningsgrad ${pst(tall.belaaningsgrad)}` },
    { label: "Totalkostnad", verdi: kr(tall.totalkostnad), hjelp: `Kjøpesum ${eiendom.kjopesum != null ? kr(eiendom.kjopesum) : "mangler"} + utgifter ${kr(eiendom.sumUtgifter)}` },
  ];

  const linjer: Array<{ tekst: string; belop: number; sum?: boolean }> = [
    { tekst: "Inntekter", belop: tall.inntekt },
    { tekst: "Driftskostnader", belop: -tall.drift },
    { tekst: "Renter", belop: -tall.renter },
    { tekst: "Termingebyr", belop: -tall.gebyr },
    { tekst: "Resultat før avdrag", belop: tall.resultatForAvdrag, sum: true },
    { tekst: "Avdrag", belop: -tall.avdrag },
    { tekst: "Kontantstrøm", belop: tall.kontantstrom, sum: true },
  ];

  return (
    <div>
      <EiendomFaner eiendomId={eiendomId} tittel={eiendom.tittel} aktiv="okonomi">
        <Link href="/admin/okonomi" className="text-sm text-[var(--primary-text)] hover:underline">
          Økonomi for alle boliger →
        </Link>
      </EiendomFaner>

      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4 mb-8">
        {kort.map((k) => (
          <div key={k.label} className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-5">
            <p className="text-xs text-[var(--muted)] mb-1">{k.label}</p>
            <p className={`text-xl font-bold tabular-nums ${k.negativ ? "text-red-600 dark:text-red-400" : "text-[var(--foreground)]"}`}>{k.verdi}</p>
            <p className="text-xs text-[var(--muted)] mt-1">{k.hjelp}</p>
          </div>
        ))}
      </div>

      <div className="grid lg:grid-cols-2 gap-8 mb-8">
        <section className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-6">
          <h2 className="font-semibold text-[var(--foreground)] mb-4">Kontantstrøm per måned</h2>
          <table className="w-full text-sm">
            <tbody>
              {linjer.map((linje) => (
                <tr key={linje.tekst} className={linje.sum ? "border-t border-[var(--border)] font-semibold" : ""}>
                  <td className="py-1.5 text-[var(--foreground)]">{linje.tekst}</td>
                  <td className={`py-1.5 text-right tabular-nums ${linje.belop < 0 && linje.sum ? "text-red-600 dark:text-red-400" : "text-[var(--foreground)]"}`}>{kr(linje.belop)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-xs text-[var(--muted)] mt-4">Per år: kontantstrøm {kr(tall.kontantstrom * 12)}, resultat før avdrag {kr(tall.resultatForAvdrag * 12)}.</p>
        </section>

        <section className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-6">
          <h2 className="font-semibold text-[var(--foreground)] mb-4">Hvis renten øker</h2>
          {eiendom.laan.length === 0 ? (
            <p className="text-sm text-[var(--muted)]">Legg inn et lån for å se hva en renteøkning koster.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-[var(--muted)]">
                  <th className="py-1.5 font-medium">Rente</th>
                  <th className="py-1.5 font-medium text-right">Lånekostnad / mnd</th>
                  <th className="py-1.5 font-medium text-right">Kontantstrøm / mnd</th>
                </tr>
              </thead>
              <tbody>
                {[{ tillegg: 0, tall }, ...scenarier].map((s) => (
                  <tr key={s.tillegg} className="border-t border-[var(--border)]">
                    <td className="py-1.5 text-[var(--foreground)]">{s.tillegg === 0 ? "Som i dag" : `+${s.tillegg} prosentpoeng`}</td>
                    <td className="py-1.5 text-right tabular-nums">{kr(s.tall.laanekostnad)}</td>
                    <td className={`py-1.5 text-right tabular-nums ${s.tall.kontantstrom < 0 ? "text-red-600 dark:text-red-400 font-semibold" : ""}`}>{kr(s.tall.kontantstrom)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>

      <OkonomiPanel
        eiendomId={eiendomId}
        iDag={iDag}
        laan={eiendom.laan.map((l) => ({ ...l, status: beregnLaan(l, iDag) }))}
        poster={eiendom.poster}
      />

      <p className="text-xs text-[var(--muted)] mt-8 max-w-3xl">
        Tallene er beregnet ut fra lånevilkårene og de faste inntektene og kostnadene som er lagt inn her, ikke fra faktiske betalinger.
        Yield regnes av totalkostnaden (kjøpesum pluss registrerte utgifter). Belåningsgrad regnes av estimert verdi nå, eller av totalkostnaden når verdien ikke er satt under Detaljer.
      </p>
    </div>
  );
}
