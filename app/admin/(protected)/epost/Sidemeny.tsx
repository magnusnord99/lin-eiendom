import Link from "next/link";
import { Archive, Inbox, OctagonAlert, Send, Settings, SquarePen, Trash2 } from "lucide-react";
import { MAPPENAVN, MAPPER, type Mappe } from "@/lib/innboks/postkasse";

const IKON = { innboks: Inbox, sendt: Send, arkiv: Archive, spam: OctagonAlert, papirkurv: Trash2 } as const;

export type MenyPostkasse = { id: number; adresse: string; navn: string; personlig: boolean; ulest: number };

export default function Sidemeny({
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
    <aside className="space-y-3 md:space-y-5">
      <Link
        href={valgtPostkasse != null ? `/admin/epost/ny?postkasse=${valgtPostkasse}` : "/admin/epost/ny"}
        className="flex items-center justify-center gap-2 px-4 py-2 bg-[var(--primary)] text-white rounded-md text-sm font-semibold hover:bg-[var(--primary-light)] transition-colors"
      >
        <SquarePen className="w-4 h-4" aria-hidden="true" />
        Ny e-post
      </Link>
      {postkasser.map((p) => (
        <div key={p.id}>
          <p className="px-3 text-sm font-semibold text-[var(--foreground)] truncate">{p.navn}</p>
          <p className="px-3 mb-1.5 text-xs text-[var(--muted)] truncate">
            {p.adresse}@{domene}
          </p>
          <nav aria-label={`Mapper i ${p.navn}`} className="flex flex-wrap gap-1 md:block md:space-y-0.5">
            {MAPPER.map((mappe) => {
              const Ikon = IKON[mappe];
              const aktiv = p.id === valgtPostkasse && mappe === valgtMappe;
              return (
                <Link
                  key={mappe}
                  href={`/admin/epost?postkasse=${p.id}&mappe=${mappe}`}
                  aria-current={aktiv ? "page" : undefined}
                  className={`flex items-center gap-2 md:gap-2.5 px-3 py-2 md:py-1.5 rounded-md text-sm transition-colors ${
                    aktiv
                      ? "bg-[var(--card)] border border-[var(--border)] text-[var(--primary-text)] font-semibold"
                      : "border border-transparent text-[var(--muted)] hover:text-[var(--foreground)] hover:bg-[var(--card)]"
                  }`}
                >
                  <Ikon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="md:flex-1">{MAPPENAVN[mappe]}</span>
                  {mappe === "innboks" && p.ulest > 0 && (
                    <span className="text-xs font-semibold text-[var(--primary-text)]">{p.ulest}</span>
                  )}
                </Link>
              );
            })}
          </nav>
        </div>
      ))}
      <Link
        href="/admin/epost/postkasser"
        className="flex items-center gap-2.5 px-3 py-2 md:py-1.5 rounded-md text-sm text-[var(--muted)] hover:text-[var(--foreground)] hover:bg-[var(--card)]"
      >
        <Settings className="w-4 h-4" aria-hidden="true" />
        Postkasser og oppsett
      </Link>
    </aside>
  );
}
