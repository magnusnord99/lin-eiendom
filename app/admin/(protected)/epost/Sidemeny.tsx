import Link from "next/link";
import { Archive, Inbox, OctagonAlert, Settings, Trash2 } from "lucide-react";
import { MAPPENAVN, MAPPER, type Mappe } from "@/lib/innboks/postkasse";

const IKON = { innboks: Inbox, arkiv: Archive, spam: OctagonAlert, papirkurv: Trash2 } as const;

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
    <aside className="space-y-5">
      {postkasser.map((p) => (
        <div key={p.id}>
          <p className="px-3 text-sm font-semibold text-[var(--foreground)] truncate">{p.navn}</p>
          <p className="px-3 mb-1.5 text-xs text-[var(--muted)] truncate">
            {p.adresse}@{domene}
          </p>
          <nav className="space-y-0.5">
            {MAPPER.map((mappe) => {
              const Ikon = IKON[mappe];
              const aktiv = p.id === valgtPostkasse && mappe === valgtMappe;
              return (
                <Link
                  key={mappe}
                  href={`/admin/epost?postkasse=${p.id}&mappe=${mappe}`}
                  aria-current={aktiv ? "page" : undefined}
                  className={`flex items-center gap-2.5 px-3 py-1.5 rounded-md text-sm transition-colors ${
                    aktiv
                      ? "bg-[var(--card)] border border-[var(--border)] text-[var(--primary-text)] font-semibold"
                      : "border border-transparent text-[var(--muted)] hover:text-[var(--foreground)] hover:bg-[var(--card)]"
                  }`}
                >
                  <Ikon className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span className="flex-1">{MAPPENAVN[mappe]}</span>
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
        className="flex items-center gap-2.5 px-3 py-1.5 rounded-md text-sm text-[var(--muted)] hover:text-[var(--foreground)] hover:bg-[var(--card)]"
      >
        <Settings className="w-4 h-4" aria-hidden="true" />
        Postkasser og oppsett
      </Link>
    </aside>
  );
}
