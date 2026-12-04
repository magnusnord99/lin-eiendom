import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { hentOkonomi, nokkeltallFor } from "@/lib/okonomi";
import { statusLabel } from "@/lib/eiendom-status";
import { formatHeleKr } from "@/lib/penger";

export const dynamic = "force-dynamic";

const pst = (verdi: number | null) => (verdi == null ? "–" : `${verdi.toLocaleString("nb-NO", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`);
const kr = (verdi: number) => formatHeleKr(Math.round(verdi));

// Kontantstrøm, yield og lånekostnader for alle boliger side om side.
export default async function OkonomiOversiktPage() {
  const iDag = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Oslo" }).format(new Date());
  const rader = (await hentOkonomi(prisma)).map((eiendom) => ({ eiendom, tall: nokkeltallFor(eiendom, iDag) }));

  const sum = (felt: "inntekt" | "drift" | "renter" | "avdrag" | "laanekostnad" | "kontantstrom" | "restgjeld" | "totalkostnad" | "verdi") =>
    rader.reduce((s, r) => s + r.tall[felt], 0);
  const andel = (teller: number, nevner: number) => (nevner > 0 ? Math.round((teller / nevner) * 1000) / 10 : null);
  const totalt = {
    kontantstrom: sum("kontantstrom"),
    laanekostnad: sum("laanekostnad"),
    restgjeld: sum("restgjeld"),
    nettoYield: andel((sum("inntekt") - sum("drift")) * 12, sum("totalkostnad")),
    bruttoYield: andel(sum("inntekt") * 12, sum("totalkostnad")),
    belaaningsgrad: andel(sum("restgjeld"), sum("verdi")),
  };

  const kort = [
    { label: "Kontantstrøm per måned", verdi: kr(totalt.kontantstrom), negativ: totalt.kontantstrom < 0 },
    { label: "Lånekostnader per måned", verdi: kr(totalt.laanekostnad) },
    { label: "Netto yield samlet", verdi: pst(totalt.nettoYield) },
    { label: "Samlet restgjeld", verdi: kr(totalt.restgjeld) },
  ];
  const th = "py-2 px-3 font-medium text-right";
  const td = "py-2.5 px-3 text-right tabular-nums";

  return (
    <div>
      <h1 className="text-2xl font-bold text-[var(--foreground)] mb-8">Økonomi</h1>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        {kort.map((k) => (
          <div key={k.label} className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-5">
            <p className="text-xs text-[var(--muted)] mb-1">{k.label}</p>
            <p className={`text-xl font-bold tabular-nums ${k.negativ ? "text-red-600 dark:text-red-400" : "text-[var(--foreground)]"}`}>{k.verdi}</p>
          </div>
        ))}
      </div>

      <div className="bg-[var(--card)] rounded-xl border border-[var(--border)] overflow-x-auto">
        <table className="w-full text-sm whitespace-nowrap">
          <thead>
            <tr className="text-xs text-[var(--muted)] bg-[var(--surface)] border-b border-[var(--border)]">
              <th className="py-2 px-4 font-medium text-left">Bolig</th>
              <th className={th}>Inntekt / mnd</th>
              <th className={th}>Drift / mnd</th>
              <th className={th}>Renter / mnd</th>
              <th className={th}>Avdrag / mnd</th>
              <th className={th}>Kontantstrøm / mnd</th>
              <th className={th}>Brutto yield</th>
              <th className={th}>Netto yield</th>
              <th className={th}>Restgjeld</th>
              <th className={th}>Belåningsgrad</th>
            </tr>
          </thead>
          <tbody>
            {rader.map(({ eiendom, tall }) => {
              const tom = eiendom.laan.length === 0 && eiendom.poster.length === 0;
              return (
                <tr key={eiendom.eiendomId} className="border-b border-[var(--border)] last:border-b-0">
                  <td className="py-2.5 px-4">
                    <Link href={`/admin/boliger/${eiendom.eiendomId}/okonomi`} className="font-medium text-[var(--primary-text)] hover:underline">
                      {eiendom.tittel}
                    </Link>
                    <span className="block text-xs text-[var(--muted)]">{tom ? "Ingen lån eller leie lagt inn ennå" : statusLabel(eiendom.status)}</span>
                  </td>
                  <td className={td}>{kr(tall.inntekt)}</td>
                  <td className={td}>{kr(tall.drift)}</td>
                  <td className={td}>{kr(tall.renter)}</td>
                  <td className={td}>{kr(tall.avdrag)}</td>
                  <td className={`${td} font-semibold ${tall.kontantstrom < 0 ? "text-red-600 dark:text-red-400" : ""}`}>{kr(tall.kontantstrom)}</td>
                  <td className={td}>{pst(tall.bruttoYield)}</td>
                  <td className={td}>{pst(tall.nettoYield)}</td>
                  <td className={td}>{kr(tall.restgjeld)}</td>
                  <td className={td}>{eiendom.laan.length === 0 ? "–" : pst(tall.belaaningsgrad)}</td>
                </tr>
              );
            })}
            {rader.length === 0 && (
              <tr>
                <td colSpan={10} className="py-6 px-4 text-[var(--muted)]">Ingen boliger ennå.</td>
              </tr>
            )}
          </tbody>
          {rader.length > 1 && (
            <tfoot>
              <tr className="border-t-2 border-[var(--border)] font-semibold bg-[var(--surface)]">
                <td className="py-2.5 px-4">Samlet</td>
                <td className={td}>{kr(sum("inntekt"))}</td>
                <td className={td}>{kr(sum("drift"))}</td>
                <td className={td}>{kr(sum("renter"))}</td>
                <td className={td}>{kr(sum("avdrag"))}</td>
                <td className={`${td} ${totalt.kontantstrom < 0 ? "text-red-600 dark:text-red-400" : ""}`}>{kr(totalt.kontantstrom)}</td>
                <td className={td}>{pst(totalt.bruttoYield)}</td>
                <td className={td}>{pst(totalt.nettoYield)}</td>
                <td className={td}>{kr(totalt.restgjeld)}</td>
                <td className={td}>{totalt.restgjeld > 0 ? pst(totalt.belaaningsgrad) : "–"}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      <p className="text-xs text-[var(--muted)] mt-6 max-w-3xl">
        Lån, leie og driftskostnader legges inn under Økonomi på hver bolig. Tallene er beregnet ut fra det som er lagt inn, ikke fra faktiske betalinger.
        Yield regnes av kjøpesum pluss registrerte utgifter.
      </p>
    </div>
  );
}
