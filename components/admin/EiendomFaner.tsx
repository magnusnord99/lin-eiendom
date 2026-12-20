import Link from "next/link";
import FaneRad from "./FaneRad";

export type EiendomFane =
  | "oversikt"
  | "oppgaver"
  | "chat"
  | "budsjett"
  | "delprosjekter"
  | "kapital"
  | "okonomi"
  | "fortjeneste"
  | "dokumenter"
  | "bilder"
  | "lister"
  | "detaljer";

const FANER: Array<{ id: EiendomFane; label: string; sti: string }> = [
  { id: "oversikt", label: "Oversikt", sti: "/oversikt" },
  { id: "oppgaver", label: "Oppgaver", sti: "/oppgaver" },
  { id: "chat", label: "Chat", sti: "/chat" },
  { id: "budsjett", label: "Budsjett", sti: "/budsjett" },
  { id: "delprosjekter", label: "Utgifter og timer", sti: "/delprosjekter" },
  { id: "kapital", label: "Kapital", sti: "/kapital" },
  { id: "okonomi", label: "Økonomi", sti: "/okonomi" },
  { id: "fortjeneste", label: "Fortjeneste", sti: "/fortjeneste" },
  { id: "dokumenter", label: "Dokumenter", sti: "/dokumenter" },
  { id: "bilder", label: "Bilder", sti: "/bilder" },
  { id: "lister", label: "Lister", sti: "/lister" },
  { id: "detaljer", label: "Detaljer", sti: "" },
];

// Felles topp for alle sidene under en eiendom: tittel og faner.
export default function EiendomFaner({
  eiendomId,
  tittel,
  aktiv,
  children,
}: {
  eiendomId: number;
  tittel: string;
  aktiv: EiendomFane;
  children?: React.ReactNode;
}) {
  return (
    <div className="mb-8">
      <Link href="/admin/boliger" className="text-[var(--muted)] text-sm hover:text-[var(--foreground)]">
        ← Alle boliger
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3 mt-2 mb-4">
        <h1 className="text-2xl font-bold text-[var(--foreground)]">{tittel}</h1>
        {children}
      </div>
      <FaneRad label="Eiendom" className="flex gap-1 overflow-x-auto overflow-y-hidden border-b border-[var(--border)] [scrollbar-width:none] -mx-4 px-4 sm:mx-0 sm:px-0">
        {FANER.map((fane) => (
          <Link
            key={fane.id}
            href={`/admin/boliger/${eiendomId}${fane.sti}`}
            aria-current={fane.id === aktiv ? "page" : undefined}
            className={`px-3 py-2.5 sm:py-2 text-sm whitespace-nowrap border-b-2 transition-colors ${
              fane.id === aktiv
                ? "border-[var(--primary-text)] text-[var(--primary-text)] font-semibold"
                : "border-transparent text-[var(--muted)] hover:text-[var(--foreground)]"
            }`}
          >
            {fane.label}
          </Link>
        ))}
      </FaneRad>
    </div>
  );
}
