import Link from "next/link";
import { ChevronLeft, SquarePen } from "lucide-react";

// Felles byggeklosser i Mail-stil: linjen øverst med tilbakeknapp og
// verktøylinjen nederst på telefon.

// Linjen øverst på telefon, som blir liggende under menyen når man ruller.
export function Topplinje({ tilbake, tilbakeTekst, children }: { tilbake?: string; tilbakeTekst?: string; children?: React.ReactNode }) {
  return (
    <div className="md:hidden sticky top-14 z-20 flex items-center justify-between gap-2 h-11 px-2 bg-[var(--surface)]/85 backdrop-blur-md border-b border-[var(--border)]/60">
      {tilbake ? (
        <Link href={tilbake} className="flex items-center gap-0.5 min-w-0 px-1 py-2 text-[var(--accent)] text-[1.0625rem]">
          <ChevronLeft className="w-6 h-6 -ml-1 shrink-0" aria-hidden="true" />
          <span className="truncate">{tilbakeTekst}</span>
        </Link>
      ) : (
        <span />
      )}
      <div className="flex items-center gap-1 shrink-0">{children}</div>
    </div>
  );
}

// Verktøylinjen nederst på telefon. Tre plasser: venstre, midt og høyre.
export function Bunnlinje({ children }: { children: React.ReactNode }) {
  return (
    <div className="md:hidden fixed inset-x-0 bottom-0 z-30 bg-[var(--surface)]/90 backdrop-blur-md border-t border-[var(--border)] pb-[env(safe-area-inset-bottom)] print:hidden">
      <div className="h-12 px-3 flex items-center justify-between gap-2">{children}</div>
    </div>
  );
}

export function NyEpostKnapp({ postkasseId, className = "" }: { postkasseId: number | null; className?: string }) {
  return (
    <Link
      href={postkasseId != null ? `/admin/epost/ny?postkasse=${postkasseId}` : "/admin/epost/ny"}
      aria-label="Ny e-post"
      title="Ny e-post"
      className={`inline-flex items-center justify-center w-11 h-11 rounded-full text-[var(--accent)] hover:bg-[var(--border)]/50 ${className}`}
    >
      <SquarePen className="w-[1.4rem] h-[1.4rem]" aria-hidden="true" />
    </Link>
  );
}
