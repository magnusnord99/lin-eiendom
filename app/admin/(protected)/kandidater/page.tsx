import Link from "next/link";
import { prisma } from "@/lib/prisma";
import {
  hentKandidatliste, lesBilder, kjopesumFor, manglendeKostnadsfelt, KOSTNADSFELT_NAVN, KANDIDAT_STATUSER, KANDIDAT_STATUS_LABELS, type KandidatStatus,
} from "@/lib/kandidat/kandidat";
import NyKandidat from "./NyKandidat";
import KandidatListe, { type KandidatListerad } from "./KandidatListe";

export const dynamic = "force-dynamic";

const FILTRE: Array<{ verdi: KandidatStatus | "alle" | null; label: string }> = [
  { verdi: null, label: "Aktive" },
  ...KANDIDAT_STATUSER.map((s) => ({ verdi: s, label: KANDIDAT_STATUS_LABELS[s] })),
  { verdi: "alle", label: "Alle" },
];

export default async function KandidaterPage({ searchParams }: { searchParams: Promise<{ status?: string | string[] }> }) {
  const { status: raa } = await searchParams;
  const status = FILTRE.find((f) => f.verdi != null && f.verdi === raa)?.verdi ?? undefined;

  const liste = await hentKandidatliste(prisma, { status });
  const rader: KandidatListerad[] = liste.map(({ kandidat, beste }) => ({
    id: kandidat.id,
    adresse: kandidat.adresse,
    poststed: kandidat.poststed,
    bilde: lesBilder(kandidat)[0] ?? null,
    pris: kandidat.kjopesum != null || kandidat.prisantydning != null ? kjopesumFor(kandidat) : null,
    braI: kandidat.braI,
    status: kandidat.status,
    statusLabel: KANDIDAT_STATUS_LABELS[kandidat.status as KandidatStatus] ?? kandidat.status,
    scenario: beste?.navn ?? null,
    nettoYield: beste?.kalkyle.leie.nettoYield ?? null,
    kontantstromMnd: beste?.kalkyle.leie.kontantstromMnd ?? null,
    fortjeneste: beste?.kalkyle.salg.fortjeneste ?? null,
    egenkapital: beste?.kalkyle.egenkapital ?? null,
    leieGjettet: beste?.leieGjettet ?? false,
    verdiGjettet: beste?.verdiEtterGjettet ?? false,
    mangler: manglendeKostnadsfelt(kandidat).map((felt) => KOSTNADSFELT_NAVN[felt]),
  }));

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[var(--foreground)]">Kandidater</h1>
        <p className="text-sm text-[var(--muted)] mt-1">Boliger vi vurderer å kjøpe, pusse opp og leie ut eller selge.</p>
      </div>

      <NyKandidat />

      <nav className="flex flex-wrap gap-2" aria-label="Filtrer på status">
        {FILTRE.map((f) => {
          const aktiv = (f.verdi ?? undefined) === status;
          return (
            <Link
              key={f.label}
              href={f.verdi ? `/admin/kandidater?status=${f.verdi}` : "/admin/kandidater"}
              className={`px-3 py-1 rounded-full text-sm border transition-colors ${
                aktiv
                  ? "bg-[var(--primary)] text-white border-[var(--primary)]"
                  : "border-[var(--border)] text-[var(--foreground)] hover:bg-[var(--card)]"
              }`}
            >
              {f.label}
            </Link>
          );
        })}
      </nav>

      {rader.length === 0 ? (
        <div className="bg-[var(--card)] rounded-xl border border-[var(--border)] px-6 py-12 text-center text-sm text-[var(--muted)]">
          {status ? (
            "Ingen kandidater med denne statusen."
          ) : (
            <>
              Ingen kandidater ennå. Legg inn adressen til en bolig over, så får du en kalkyle for utleie og salg
              der du kan sammenligne ulike oppussinger.
            </>
          )}
        </div>
      ) : (
        <>
          <KandidatListe rader={rader} />
          <p className="text-xs text-[var(--muted)]">
            Nøkkeltallene er fra scenariet med høyest netto yield. Tall i kursiv bygger på gjettet leie eller verdi.
            «ufullstendig» betyr at omkostninger, fellesgjeld eller faste kostnader mangler og teller som 0, så tallene er for gode.
            Forkastede kandidater vises bare under «Forkastet» og «Alle».
          </p>
        </>
      )}
    </div>
  );
}
