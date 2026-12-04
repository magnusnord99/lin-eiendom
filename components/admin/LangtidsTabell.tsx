import type { PrognoseAar } from "@/lib/langtidsprognose";
import { formatHeleKr } from "@/lib/penger";

const kr = (verdi: number) => formatHeleKr(Math.round(verdi));
const pst = (verdi: number | null) => (verdi == null ? "–" : `${verdi.toLocaleString("nb-NO", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`);
const MANEDER = ["jan", "feb", "mar", "apr", "mai", "jun", "jul", "aug", "sep", "okt", "nov", "des"];
const kortManed = (maned: string) => `${MANEDER[Number(maned.slice(5)) - 1]} ${maned.slice(2, 4)}`;

const th = "py-2 px-3 font-medium text-right";
const td = "py-2 px-3 text-right tabular-nums";
const rod = "text-red-600 dark:text-red-400";

// Prognosen år for år. «Salg og kjøp» vises bare når det finnes noe i kolonnen.
export default function LangtidsTabell({ aar }: { aar: PrognoseAar[] }) {
  const harSalgKjop = aar.some((a) => a.salg !== 0 || a.kjop !== 0);
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm whitespace-nowrap">
        <thead>
          <tr className="text-xs text-[var(--muted)] bg-[var(--surface)]">
            <th className="py-2 px-4 font-medium text-left">År</th>
            <th className={th}>Inntekter</th>
            <th className={th}>Drift</th>
            <th className={th}>Renter</th>
            <th className={th}>Avdrag</th>
            {harSalgKjop && <th className={th}>Salg og kjøp</th>}
            <th className={th}>Kontantstrøm</th>
            <th className={th}>Akkumulert</th>
            <th className={th}>Boligverdi</th>
            <th className={th}>Restgjeld</th>
            <th className={th}>Egenkapital</th>
            <th className={th}>Belåning</th>
          </tr>
        </thead>
        <tbody>
          {aar.map((a) => (
            <tr key={a.aar} className="border-t border-[var(--border)]">
              <td className="py-2 px-4">
                <span className="text-[var(--foreground)]">År {a.aar}</span>
                <span className="block text-xs text-[var(--muted)]">{kortManed(a.fra)} – {kortManed(a.til)}</span>
              </td>
              <td className={td}>{kr(a.inntekt)}</td>
              <td className={td}>{kr(a.drift)}</td>
              <td className={td}>{kr(a.renter + a.gebyr)}</td>
              <td className={td}>{kr(a.avdrag)}</td>
              {harSalgKjop && <td className={`${td} ${a.salg + a.kjop < 0 ? rod : ""}`}>{a.salg + a.kjop === 0 ? "–" : kr(a.salg + a.kjop)}</td>}
              <td className={`${td} font-semibold ${a.kontantstrom < 0 ? rod : ""}`}>{kr(a.kontantstrom)}</td>
              <td className={`${td} ${a.akkumulert < 0 ? rod : ""}`}>{kr(a.akkumulert)}</td>
              <td className={td}>{kr(a.verdi)}</td>
              <td className={td}>{kr(a.restgjeld)}</td>
              <td className={`${td} font-semibold ${a.egenkapital < 0 ? rod : ""}`}>{kr(a.egenkapital)}</td>
              <td className={td}>{pst(a.belaaningsgrad)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
