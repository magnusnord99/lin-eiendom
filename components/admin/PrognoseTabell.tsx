import type { PrognoseManed } from "@/lib/okonomi";
import { formatHeleKr } from "@/lib/penger";

const kr = (verdi: number) => formatHeleKr(Math.round(verdi));
const MANEDER = ["jan", "feb", "mar", "apr", "mai", "jun", "jul", "aug", "sep", "okt", "nov", "des"];

export function manedLabel(maned: string): string {
  const [aar, m] = maned.split("-");
  return `${MANEDER[Number(m) - 1]} ${aar}`;
}

const th = "py-2 px-3 font-medium text-right";
const td = "py-2 px-3 text-right tabular-nums";
const rod = "text-red-600 dark:text-red-400";

function Rader({ maneder, storst }: { maneder: PrognoseManed[]; storst: number }) {
  return (
    <>
      {maneder.map((m) => {
        const usikker = m.inntekt - m.inntektAvtalt;
        // Søylen viser den løpende kontantstrømmen; et salg ville gjort alle andre måneder usynlige.
        const lopende = m.kontantstrom - m.salg;
        const bredde = storst > 0 ? Math.min(100, Math.round((Math.abs(lopende) / storst) * 100)) : 0;
        return (
          <tr key={m.maned} className="border-t border-[var(--border)] align-top">
            <td className="py-2 px-4">
              <span className="text-[var(--foreground)]">{manedLabel(m.maned)}</span>
              {m.hendelser.length > 0 && <span className="block text-xs text-[var(--muted)] whitespace-normal">{m.hendelser.join(" · ")}</span>}
            </td>
            <td className={td}>
              {kr(m.inntekt)}
              {usikker > 0 && <span className="block text-xs text-[var(--muted)]">herav ikke avtalt {kr(usikker)}</span>}
            </td>
            <td className={td}>{kr(m.drift)}</td>
            <td className={td}>{kr(m.renter + m.avdrag + m.gebyr)}</td>
            <td className={`${td} font-semibold ${m.kontantstrom < 0 ? rod : ""}`}>
              {kr(m.kontantstrom)}
              {m.salg !== 0 && <span className="block text-xs font-normal text-[var(--muted)]">herav salg {kr(m.salg)}</span>}
              <span className="block h-1 mt-1 rounded-full bg-[var(--surface)] overflow-hidden" aria-hidden="true">
                <span
                  className={`voks-bredde voks-bredde-hoyre block h-full ml-auto rounded-full ${lopende < 0 ? "bg-red-500" : "bg-green-600"}`}
                  style={{ width: `${bredde}%` }}
                />
              </span>
            </td>
            <td className={`${td} ${m.akkumulert < 0 ? rod : ""}`}>{kr(m.akkumulert)}</td>
          </tr>
        );
      })}
    </>
  );
}

// Kontantstrøm måned for måned. Viser det første året, og resten kan foldes ut.
export default function PrognoseTabell({ maneder }: { maneder: PrognoseManed[] }) {
  const storst = Math.max(0, ...maneder.map((m) => Math.abs(m.kontantstrom - m.salg)));
  const hode = (
    <thead>
      <tr className="text-xs text-[var(--muted)] bg-[var(--surface)]">
        <th className="py-2 px-4 font-medium text-left">Måned</th>
        <th className={th}>Inntekter</th>
        <th className={th}>Drift</th>
        <th className={th}>Lån</th>
        <th className={th}>Kontantstrøm</th>
        <th className={th}>Akkumulert</th>
      </tr>
    </thead>
  );
  const forste = maneder.slice(0, 12);
  const resten = maneder.slice(12);
  const kolonner = (
    <colgroup>
      <col className="w-[28%]" />
      <col className="w-[16%]" />
      <col className="w-[13%]" />
      <col className="w-[13%]" />
      <col className="w-[15%]" />
      <col className="w-[15%]" />
    </colgroup>
  );

  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] table-fixed text-sm whitespace-nowrap">
        {kolonner}
        {hode}
        <tbody>
          <Rader maneder={forste} storst={storst} />
        </tbody>
      </table>
      {resten.length > 0 && (
        <details>
          <summary className="px-4 py-2.5 border-t border-[var(--border)] text-sm text-[var(--primary-text)] cursor-pointer hover:underline">
            Vis {resten.length} måneder til
          </summary>
          <table className="w-full min-w-[640px] table-fixed text-sm whitespace-nowrap">
            {kolonner}
            <tbody>
              <Rader maneder={resten} storst={storst} />
            </tbody>
          </table>
        </details>
      )}
    </div>
  );
}
