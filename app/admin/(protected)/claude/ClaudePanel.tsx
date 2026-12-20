"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { opprettNokkelAction, slettTilgangAction } from "./actions";

type Tilgang = { id: number; type: string; navn: string; sistBrukt: string | null; opprettet: string };

const inputKlasse =
  "w-full px-3 py-2 border border-[var(--border)] rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)] focus:border-transparent bg-[var(--card)]";

function formaterTid(iso: string): string {
  return new Intl.DateTimeFormat("nb-NO", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Oslo" }).format(new Date(iso));
}

function Kopierbar({ verdi, label }: { verdi: string; label: string }) {
  const [kopiert, setKopiert] = useState(false);
  return (
    <div className="flex gap-2">
      <input readOnly aria-label={label} value={verdi} onFocus={(e) => e.target.select()} className={`${inputKlasse} font-mono text-xs`} />
      <button
        type="button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(verdi);
            setKopiert(true);
          } catch {
            setKopiert(false);
          }
        }}
        className="px-4 py-2 border border-[var(--primary-text)] text-[var(--primary-text)] rounded-md text-sm font-semibold whitespace-nowrap hover:bg-[var(--surface)]"
      >
        {kopiert ? "Kopiert" : "Kopier"}
      </button>
    </div>
  );
}

export default function ClaudePanel({ mcpUrl, tilganger }: { mcpUrl: string; tilganger: Tilgang[] }) {
  const router = useRouter();
  const [navn, setNavn] = useState("");
  const [nyNokkel, setNyNokkel] = useState<string | null>(null);
  const [laster, setLaster] = useState(false);
  const [feil, setFeil] = useState("");

  async function opprett(e: React.FormEvent) {
    e.preventDefault();
    setLaster(true);
    setFeil("");
    try {
      const resultat = await opprettNokkelAction(navn);
      if (resultat.ok) {
        setNyNokkel(resultat.token);
        setNavn("");
        router.refresh();
      } else {
        setFeil(resultat.feilmelding);
      }
    } catch {
      setFeil("Noe gikk galt. Prøv igjen.");
    } finally {
      setLaster(false);
    }
  }

  async function slett(tilgang: Tilgang) {
    if (!window.confirm(`Trekke tilbake tilgangen «${tilgang.navn}»? Claude mister tilgangen med en gang.`)) return;
    setFeil("");
    const resultat = await slettTilgangAction(tilgang.id);
    if (resultat.ok) router.refresh();
    else setFeil(resultat.feilmelding);
  }

  return (
    <div className="space-y-8">
      <section className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-6">
        <h2 className="font-semibold text-[var(--foreground)] mb-1">1. Claude-appen (nett, mobil og desktop)</h2>
        <p className="text-sm text-[var(--muted)] mb-4">
          I Claude: Innstillinger → Koblinger → Legg til egendefinert kobling, og lim inn adressen under. Du blir sendt hit for å logge inn og godkjenne.
          Ingen nøkkel trengs.
        </p>
        <Kopierbar verdi={mcpUrl} label="MCP-adresse" />
      </section>

      <section className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-6">
        <h2 className="font-semibold text-[var(--foreground)] mb-1">2. Claude Code og andre verktøy</h2>
        <p className="text-sm text-[var(--muted)] mb-4">
          Lag en personlig nøkkel og bruk den som Bearer-token. Nøkkelen gir samme tilgang som innloggingen din, så behandle den som et passord.
        </p>

        <form onSubmit={opprett} className="flex flex-col sm:flex-row gap-3 sm:items-end mb-4">
          <label className="flex-1 text-sm font-medium text-[var(--foreground)]">
            Navn på nøkkelen
            <input required value={navn} onChange={(e) => setNavn(e.target.value)} maxLength={80} placeholder="F.eks. Claude Code på MacBook" className={`${inputKlasse} mt-1 font-normal`} />
          </label>
          <button type="submit" disabled={laster} className="px-4 py-2 bg-[var(--primary)] text-white rounded-md text-sm font-semibold hover:bg-[var(--primary-light)] disabled:opacity-50">
            {laster ? "Lager..." : "Lag nøkkel"}
          </button>
        </form>

        {nyNokkel && (
          <div className="border border-[var(--primary-text)] rounded-lg p-4 space-y-3" role="status">
            <p className="text-sm text-[var(--foreground)]">
              <strong>Nøkkelen vises bare nå.</strong> Kopier den, eller kopier hele kommandoen for Claude Code:
            </p>
            <Kopierbar verdi={nyNokkel} label="Personlig nøkkel" />
            <Kopierbar
              verdi={`claude mcp add --transport http yappuccino ${mcpUrl} --header "Authorization: Bearer ${nyNokkel}"`}
              label="Kommando for Claude Code"
            />
          </div>
        )}
      </section>

      {feil && <p className="text-red-600 dark:text-red-400 text-sm">{feil}</p>}

      <section className="bg-[var(--card)] rounded-xl border border-[var(--border)] overflow-hidden">
        <h2 className="font-semibold text-[var(--foreground)] px-6 pt-6 pb-4">Dine tilkoblinger</h2>
        {tilganger.length === 0 ? (
          <p className="text-sm text-[var(--muted)] px-6 pb-6">Ingen tilkoblinger ennå.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="bg-[var(--surface)] border-y border-[var(--border)]">
              <tr>
                <th className="text-left px-6 py-3 font-medium text-[var(--muted)]">Navn</th>
                <th className="text-left px-6 py-3 font-medium text-[var(--muted)]">Type</th>
                <th className="text-left px-6 py-3 font-medium text-[var(--muted)]">Sist brukt</th>
                <th className="text-right px-6 py-3 font-medium text-[var(--muted)]"><span className="sr-only">Handlinger</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {tilganger.map((tilgang) => (
                <tr key={tilgang.id}>
                  <td className="px-6 py-4 font-medium text-[var(--foreground)]">{tilgang.navn}</td>
                  <td className="px-6 py-4 text-[var(--foreground)]">{tilgang.type === "oauth" ? "Claude-appen" : "Personlig nøkkel"}</td>
                  <td className="px-6 py-4 text-[var(--muted)]">{tilgang.sistBrukt ? formaterTid(tilgang.sistBrukt) : "Aldri"}</td>
                  <td className="px-6 py-4 text-right">
                    <button type="button" onClick={() => slett(tilgang)} className="text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300">
                      Trekk tilbake
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
