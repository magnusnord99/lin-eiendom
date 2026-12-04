"use client";

import { useState } from "react";
import Link from "next/link";
import { formatHeleKr } from "@/lib/penger";
import { advarselKlasse } from "./[id]/KandidatPanel";

export type KandidatListerad = {
  id: number;
  adresse: string;
  poststed: string | null;
  bilde: string | null;
  pris: number | null;
  braI: number | null;
  status: string;
  statusLabel: string;
  scenario: string | null;
  nettoYield: number | null;
  kontantstromMnd: number | null;
  fortjeneste: number | null;
  egenkapital: number | null;
  leieGjettet: boolean;
  verdiGjettet: boolean;
  // Norske navn på påkrevde kostnadsfelt som står tomme og teller som 0.
  mangler: string[];
};

type Sorterbar = "adresse" | "pris" | "braI" | "status" | "nettoYield" | "kontantstromMnd" | "fortjeneste" | "egenkapital";

const KOLONNER: Array<{ felt: Sorterbar; label: string; tall: boolean }> = [
  { felt: "adresse", label: "Adresse", tall: false },
  { felt: "pris", label: "Pris", tall: true },
  { felt: "braI", label: "BRA-i", tall: true },
  { felt: "status", label: "Status", tall: false },
  { felt: "nettoYield", label: "Netto yield", tall: true },
  { felt: "kontantstromMnd", label: "Kontantstrøm / mnd", tall: true },
  { felt: "fortjeneste", label: "Fortjeneste ved salg etter skatt", tall: true },
  { felt: "egenkapital", label: "Egenkapitalbehov", tall: true },
];

const kr = (verdi: number | null) => (verdi == null ? "–" : formatHeleKr(verdi));
const pst = (verdi: number | null) =>
  verdi == null ? "–" : `${verdi.toLocaleString("nb-NO", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;
const rod = (verdi: number | null) => (verdi != null && verdi < 0 ? "text-red-600 dark:text-red-400" : "text-[var(--foreground)]");

// Tomme verdier havner alltid sist, uansett retning.
function sammenlign(a: KandidatListerad, b: KandidatListerad, felt: Sorterbar, stigende: boolean): number {
  const va = a[felt];
  const vb = b[felt];
  if (va == null && vb == null) return 0;
  if (va == null) return 1;
  if (vb == null) return -1;
  const forskjell = typeof va === "string" && typeof vb === "string" ? va.localeCompare(vb, "nb") : Number(va) - Number(vb);
  return stigende ? forskjell : -forskjell;
}

export default function KandidatListe({ rader }: { rader: KandidatListerad[] }) {
  const [sortering, setSortering] = useState<{ felt: Sorterbar; stigende: boolean } | null>(null);

  const sortert = sortering ? [...rader].sort((a, b) => sammenlign(a, b, sortering.felt, sortering.stigende)) : rader;

  function sorterPaa(felt: Sorterbar, tall: boolean) {
    setSortering((naa) =>
      naa?.felt === felt ? { felt, stigende: !naa.stigende } : { felt, stigende: !tall } // tall: høyest først
    );
  }

  return (
    <div className="bg-[var(--card)] rounded-xl border border-[var(--border)] overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-[var(--surface)] border-b border-[var(--border)]">
          <tr>
            <th className="px-4 py-3" aria-label="Bilde" />
            {KOLONNER.map((k) => {
              const aktiv = sortering?.felt === k.felt;
              return (
                <th
                  key={k.felt}
                  aria-sort={aktiv ? (sortering.stigende ? "ascending" : "descending") : undefined}
                  className={`px-4 py-3 font-medium text-[var(--muted)] whitespace-nowrap ${k.tall ? "text-right" : "text-left"}`}
                >
                  <button type="button" onClick={() => sorterPaa(k.felt, k.tall)} className="hover:text-[var(--foreground)]">
                    {k.label}
                    <span className="ml-1 text-xs">{aktiv ? (sortering.stigende ? "▲" : "▼") : ""}</span>
                  </button>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--border)]">
          {sortert.map((r) => (
            <tr key={r.id} className="hover:bg-[var(--surface)] transition-colors">
              <td className="px-4 py-2 w-20">
                {r.bilde ? (
                  // eslint-disable-next-line @next/next/no-img-element -- annonsebilder vises direkte fra FINN
                  <img src={r.bilde} alt="" loading="lazy" className="h-12 w-16 min-w-16 max-w-none object-cover rounded" />
                ) : (
                  <div className="h-12 w-16 min-w-16 rounded bg-[var(--surface)] border border-[var(--border)]" />
                )}
              </td>
              <td className="px-4 py-2">
                <Link href={`/admin/kandidater/${r.id}`} className="font-medium text-[var(--foreground)] hover:underline">
                  {r.adresse}
                </Link>
                <p className="text-xs text-[var(--muted)]">
                  {[r.poststed, r.scenario && `beste: ${r.scenario}`].filter(Boolean).join(" · ")}
                </p>
              </td>
              <td className="px-4 py-2 text-right tabular-nums text-[var(--foreground)] whitespace-nowrap">{kr(r.pris)}</td>
              <td className="px-4 py-2 text-right tabular-nums text-[var(--foreground)] whitespace-nowrap">
                {r.braI == null ? "–" : `${r.braI} m²`}
              </td>
              <td className="px-4 py-2">
                <span className="text-xs font-medium px-2 py-1 rounded-full bg-[var(--surface)] text-[var(--muted)] whitespace-nowrap">
                  {r.statusLabel}
                </span>
              </td>
              <td className={`px-4 py-2 text-right tabular-nums whitespace-nowrap ${r.leieGjettet ? "italic" : ""} ${rod(r.nettoYield)}`}>
                {r.mangler.length > 0 && (
                  <span className={`${advarselKlasse} not-italic mr-2`} title={`Mangler: ${r.mangler.join(", ")}`}>ufullstendig</span>
                )}
                {pst(r.nettoYield)}
              </td>
              <td className={`px-4 py-2 text-right tabular-nums whitespace-nowrap ${r.leieGjettet ? "italic" : ""} ${rod(r.kontantstromMnd)}`}>
                {kr(r.kontantstromMnd)}
              </td>
              <td className={`px-4 py-2 text-right tabular-nums whitespace-nowrap ${r.verdiGjettet ? "italic" : ""} ${rod(r.fortjeneste)}`}>
                {kr(r.fortjeneste)}
              </td>
              <td className="px-4 py-2 text-right tabular-nums whitespace-nowrap text-[var(--foreground)]">{kr(r.egenkapital)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
