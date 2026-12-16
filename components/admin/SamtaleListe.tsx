import Link from "next/link";
import type { SamtaleRad, Samtaleoversikt } from "@/lib/chat";

export type ValgtSamtale = { type: "prosjekt" | "bruker" | "oppgave"; id: number } | null;

export function samtaleLenke(type: "prosjekt" | "bruker" | "oppgave", id: number): string {
  return `/admin/chat?${type}=${id}`;
}

function Rad({ href, rad, aktiv, dempet = false }: { href: string; rad: SamtaleRad; aktiv: boolean; dempet?: boolean }) {
  return (
    <li>
      <Link
        href={href}
        aria-current={aktiv ? "page" : undefined}
        className={`flex items-center gap-2 px-3 py-2 rounded-md text-sm transition-colors ${
          aktiv ? "bg-[var(--primary)] text-white" : "text-[var(--foreground)] hover:bg-[var(--surface)]"
        }`}
      >
        <span className="min-w-0 flex-1">
          <span className={`block truncate ${rad.ulest > 0 ? "font-semibold" : ""} ${dempet && !aktiv ? "text-[var(--muted)]" : ""}`}>{rad.tittel}</span>
          {rad.undertittel && rad.undertittel !== rad.tittel && (
            <span className={`block truncate text-xs ${aktiv ? "text-white/70" : "text-[var(--muted)]"}`}>{rad.undertittel}</span>
          )}
        </span>
        {rad.ulest > 0 && (
          <span
            aria-label={`${rad.ulest} uleste`}
            className={`shrink-0 px-1.5 py-0.5 rounded-full text-xs font-semibold ${aktiv ? "bg-white text-[var(--primary)]" : "bg-[var(--primary)] text-white"}`}
          >
            {rad.ulest}
          </span>
        )}
      </Link>
    </li>
  );
}

function Seksjon({ tittel, tomTekst, children }: { tittel: string; tomTekst: string; children: React.ReactNode[] }) {
  return (
    <section>
      <h2 className="px-3 pb-1 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">{tittel}</h2>
      {children.length > 0 ? <ul className="space-y-0.5">{children}</ul> : <p className="px-3 py-1 text-sm text-[var(--muted)]">{tomTekst}</p>}
    </section>
  );
}

// Alle samtalene brukeren kan gå inn i, gruppert etter type.
export default function SamtaleListe({ oversikt, valgt }: { oversikt: Samtaleoversikt; valgt: ValgtSamtale }) {
  const erValgt = (type: NonNullable<ValgtSamtale>["type"], id: number) => valgt?.type === type && valgt.id === id;
  return (
    <nav aria-label="Samtaler" className="space-y-5">
      <Seksjon tittel="Prosjekter" tomTekst="Ingen eiendommer ennå.">
        {oversikt.prosjekter.map((p) => (
          <Rad key={p.eiendomId} href={samtaleLenke("prosjekt", p.eiendomId)} rad={p} aktiv={erValgt("prosjekt", p.eiendomId)} />
        ))}
      </Seksjon>
      <Seksjon tittel="Direktemeldinger" tomTekst="Ingen andre brukere ennå.">
        {oversikt.direkte.map((d) => (
          <Rad key={d.brukerId} href={samtaleLenke("bruker", d.brukerId)} rad={d} aktiv={erValgt("bruker", d.brukerId)} />
        ))}
      </Seksjon>
      <Seksjon tittel="Oppgaver" tomTekst="Ingen oppgaver har meldinger ennå. Åpne en oppgave for å starte en tråd.">
        {oversikt.oppgaver.map((o) => (
          <Rad key={o.oppgaveId} href={samtaleLenke("oppgave", o.oppgaveId)} rad={o} aktiv={erValgt("oppgave", o.oppgaveId)} dempet={o.ferdig} />
        ))}
      </Seksjon>
    </nav>
  );
}
