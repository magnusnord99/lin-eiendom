import Link from "next/link";
import { Archive, ChevronRight, Inbox, OctagonAlert, Send, Settings, Trash2 } from "lucide-react";
import { MAPPENAVN, MAPPER, type Mappe } from "@/lib/innboks/postkasse";
import { Bunnlinje, NyEpostKnapp } from "./Verktoy";

const IKON = { innboks: Inbox, sendt: Send, arkiv: Archive, spam: OctagonAlert, papirkurv: Trash2 } as const;

export type MenyPostkasse = { id: number; adresse: string; navn: string; personlig: boolean; ulest: number };

// Postkassene og mappene deres. Sidekolonne på store skjermer, egen skjerm på telefon.
export default function Postkassemeny({
  postkasser,
  domene,
  valgtPostkasse,
  valgtMappe,
}: {
  postkasser: MenyPostkasse[];
  domene: string;
  valgtPostkasse: number | null;
  valgtMappe: Mappe | null;
}) {
  return (
    <nav aria-label="Postkasser" className="px-4 pt-4 pb-6 md:px-2 md:pt-3">
      <h1 className="md:hidden text-[2rem] leading-tight font-bold text-[var(--foreground)] mb-4">Postkasser</h1>

      <div className="space-y-6 md:space-y-4">
        {postkasser.map((p) => (
          <section key={p.id}>
            <h2 className="px-1 md:px-2 mb-1.5 text-xs font-semibold uppercase tracking-wide text-[var(--muted)] truncate" title={`${p.adresse}@${domene}`}>
              {p.navn} <span className="normal-case font-normal tracking-normal">· {p.adresse}@{domene}</span>
            </h2>
            <ul className="rounded-xl md:rounded-none bg-[var(--card)] md:bg-transparent border border-[var(--border)] md:border-0 divide-y divide-[var(--border)] md:divide-y-0 overflow-hidden">
              {MAPPER.map((mappe) => {
                const Ikon = IKON[mappe];
                const aktiv = p.id === valgtPostkasse && mappe === valgtMappe;
                return (
                  <li key={mappe}>
                    <Link
                      href={`/admin/epost?postkasse=${p.id}&mappe=${mappe}`}
                      aria-current={aktiv ? "page" : undefined}
                      className={`flex items-center gap-3 px-4 py-3 md:px-2 md:py-1.5 md:rounded-md text-[0.95rem] md:text-sm transition-colors ${
                        aktiv
                          ? "md:bg-[var(--border)] font-semibold text-[var(--foreground)]"
                          : "text-[var(--foreground)] active:bg-[var(--surface)] md:hover:bg-[var(--border)]/60"
                      }`}
                    >
                      <Ikon className="w-5 h-5 md:w-4 md:h-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
                      <span className="flex-1 min-w-0 truncate">{MAPPENAVN[mappe]}</span>
                      {mappe === "innboks" && p.ulest > 0 && (
                        <span className="text-sm md:text-xs text-[var(--muted)] tabular-nums" aria-label={`${p.ulest} uleste`}>{p.ulest}</span>
                      )}
                      <ChevronRight className="md:hidden w-4 h-4 text-[var(--muted)] opacity-60" aria-hidden="true" />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>

      <Link
        href="/admin/epost/postkasser"
        className="mt-6 md:mt-5 flex items-center gap-3 px-4 py-3 md:px-2 md:py-1.5 rounded-xl md:rounded-md bg-[var(--card)] md:bg-transparent border border-[var(--border)] md:border-0 text-[0.95rem] md:text-sm text-[var(--muted)] hover:text-[var(--foreground)]"
      >
        <Settings className="w-5 h-5 md:w-4 md:h-4" aria-hidden="true" />
        Postkasser og oppsett
      </Link>

      <Bunnlinje>
        <span />
        <span className="text-xs text-[var(--muted)]">{postkasser.reduce((s, p) => s + p.ulest, 0) || "Ingen"} uleste</span>
        <NyEpostKnapp postkasseId={valgtPostkasse} />
      </Bunnlinje>
    </nav>
  );
}
