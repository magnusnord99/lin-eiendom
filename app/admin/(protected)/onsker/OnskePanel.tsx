"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  ONSKE_TYPER,
  ONSKE_TYPE_LABELS,
  ONSKE_STATUSER,
  ONSKE_STATUS_LABELS,
  erApent,
  type OnskeVisning,
  type OnskeStatus,
  type OnskeType,
} from "@/lib/onske";
import { opprettOnskeAction, byttStemmeAction, settOnskeStatusAction, slettOnskeAction, type HandlingResultat } from "./actions";

export type OnskeKort = Omit<OnskeVisning, "opprettet"> & { opprettet: string };

const UVENTET = "Noe gikk galt. Prøv igjen.";
const inputKlasse =
  "w-full px-3 py-2 border border-[var(--border)] rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)] focus:border-transparent bg-[var(--card)]";
const labelKlasse = "block text-sm font-medium text-[var(--foreground)] mb-1";

const STATUS_FARGE: Record<OnskeStatus, string> = {
  ny: "bg-slate-100 text-slate-700 dark:bg-slate-400/15 dark:text-slate-300",
  planlagt: "bg-blue-100 text-blue-700 dark:bg-blue-400/15 dark:text-blue-300",
  ferdig: "bg-green-100 text-green-700 dark:bg-green-400/15 dark:text-green-300",
  avvist: "bg-amber-100 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300",
};

function formaterDato(iso: string): string {
  return new Intl.DateTimeFormat("nb-NO", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Oslo" }).format(new Date(iso));
}

// Eierens svar og status for ett ønske. Svaret lagres sammen med statusen.
function Behandling({ onske, onLagre }: { onske: OnskeKort; onLagre: (status: OnskeStatus, svar: string | null) => void }) {
  const [svar, setSvar] = useState(onske.svar ?? "");
  const endret = svar.trim() !== (onske.svar ?? "");
  return (
    <div className="flex flex-wrap items-center gap-2 pt-1">
      <select
        aria-label={`Status for «${onske.tittel}»`}
        value={onske.status}
        onChange={(e) => onLagre(e.target.value as OnskeStatus, svar.trim() || null)}
        className="px-2 py-1.5 border border-[var(--border)] rounded-md text-xs bg-[var(--card)]"
      >
        {ONSKE_STATUSER.map((s) => (
          <option key={s} value={s}>{ONSKE_STATUS_LABELS[s]}</option>
        ))}
      </select>
      <input
        aria-label={`Svar på «${onske.tittel}»`}
        value={svar}
        onChange={(e) => setSvar(e.target.value)}
        placeholder="Svar (valgfritt)"
        maxLength={4000}
        className="flex-1 min-w-40 px-2 py-1.5 border border-[var(--border)] rounded-md text-xs bg-[var(--card)]"
      />
      {endret && (
        <button
          type="button"
          onClick={() => onLagre(onske.status, svar.trim() || null)}
          className="px-2 py-1.5 border border-[var(--border)] rounded-md text-xs bg-[var(--card)] hover:bg-[var(--surface)]"
        >
          Lagre svar
        </button>
      )}
    </div>
  );
}

export default function OnskePanel({ onsker, erEier }: { onsker: OnskeKort[]; erEier: boolean }) {
  const router = useRouter();
  const [, startOvergang] = useTransition();
  const [tittel, setTittel] = useState("");
  const [beskrivelse, setBeskrivelse] = useState("");
  const [type, setType] = useState<OnskeType>("onske");
  const [laster, setLaster] = useState(false);
  const [feil, setFeil] = useState("");
  const [listeFeil, setListeFeil] = useState("");
  const [sendt, setSendt] = useState(false);

  async function sendInn(e: React.FormEvent) {
    e.preventDefault();
    if (!tittel.trim()) return setFeil("Skriv kort hva du ønsker.");
    setLaster(true);
    setFeil("");
    setSendt(false);
    try {
      const resultat = await opprettOnskeAction({ tittel, beskrivelse: beskrivelse.trim() || null, type });
      if (resultat.ok) {
        setTittel("");
        setBeskrivelse("");
        setType("onske");
        setSendt(true);
        router.refresh();
      } else {
        setFeil(resultat.feilmelding);
      }
    } catch {
      setFeil(UVENTET);
    } finally {
      setLaster(false);
    }
  }

  function kjor(handling: () => Promise<HandlingResultat>) {
    setListeFeil("");
    startOvergang(async () => {
      try {
        const resultat = await handling();
        if (resultat.ok) router.refresh();
        else setListeFeil(resultat.feilmelding);
      } catch {
        setListeFeil(UVENTET);
      }
    });
  }

  function slett(onske: OnskeKort) {
    if (!window.confirm(`Slette «${onske.tittel}»?`)) return;
    kjor(() => slettOnskeAction(onske.id));
  }

  const apne = onsker.filter((o) => erApent(o.status));
  const avsluttet = onsker.filter((o) => !erApent(o.status));

  // Vanlig funksjon, ikke en komponent: da beholder svarfeltet det som er skrevet når panelet tegnes på nytt.
  const rad = (onske: OnskeKort) => (
    <li key={onske.id} className="p-4 flex items-start gap-3">
      <button
        type="button"
        onClick={() => kjor(() => byttStemmeAction(onske.id))}
        aria-pressed={onske.harStemt}
        aria-label={onske.harStemt ? `Fjern støtten fra «${onske.tittel}»` : `Støtt «${onske.tittel}»`}
        title={onske.harStemt ? "Du støtter dette. Trykk for å trekke støtten." : "Støtt dette"}
        className={`shrink-0 w-12 py-1.5 rounded-lg border text-center transition-colors ${
          onske.harStemt
            ? "bg-[var(--primary)] border-[var(--primary-text)] text-white"
            : "border-[var(--border)] text-[var(--foreground)] hover:bg-[var(--surface)]"
        }`}
      >
        <span aria-hidden className="block text-xs leading-none">▲</span>
        <span className="block text-sm font-semibold tabular-nums">{onske.stemmer}</span>
      </button>
      <div className="flex-1 min-w-0 space-y-1.5">
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <h3 className="text-sm font-semibold text-[var(--foreground)] break-words">{onske.tittel}</h3>
          {onske.type === "feil" && (
            <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-red-100 text-red-700 dark:bg-red-400/15 dark:text-red-300">
              {ONSKE_TYPE_LABELS.feil}
            </span>
          )}
          <span className={`px-2 py-0.5 rounded-full text-xs font-semibold ${STATUS_FARGE[onske.status]}`}>{ONSKE_STATUS_LABELS[onske.status]}</span>
        </div>
        {onske.beskrivelse && <p className="text-sm text-[var(--foreground)] whitespace-pre-line break-words">{onske.beskrivelse}</p>}
        <p className="text-xs text-[var(--muted)]">
          {onske.forfatter?.navn ?? "Slettet bruker"} · {formaterDato(onske.opprettet)}
        </p>
        {onske.svar && !erEier && (
          <p className="text-sm bg-[var(--surface)] rounded-md px-3 py-2 text-[var(--foreground)] whitespace-pre-line">
            <span className="font-semibold">Svar: </span>
            {onske.svar}
          </p>
        )}
        {erEier && <Behandling onske={onske} onLagre={(status, svar) => kjor(() => settOnskeStatusAction(onske.id, status, svar))} />}
      </div>
      {(erEier || onske.erMitt) && (
        <button
          type="button"
          onClick={() => slett(onske)}
          aria-label={`Slett «${onske.tittel}»`}
          className="shrink-0 text-xs text-[var(--muted)] hover:text-red-600 dark:hover:text-red-400"
        >
          Slett
        </button>
      )}
    </li>
  );

  return (
    <div className="space-y-8">
      <form onSubmit={sendInn} className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-5 space-y-4">
        <div>
          <label className={labelKlasse} htmlFor="onske-tittel">Hva ønsker du deg?</label>
          <input id="onske-tittel" value={tittel} onChange={(e) => setTittel(e.target.value)} maxLength={200} className={inputKlasse} placeholder="F.eks. Eksport av timelisten til Excel" />
        </div>
        <div>
          <label className={labelKlasse} htmlFor="onske-beskrivelse">Mer om det (valgfritt)</label>
          <textarea id="onske-beskrivelse" rows={3} value={beskrivelse} onChange={(e) => setBeskrivelse(e.target.value)} maxLength={4000} className={inputKlasse} placeholder="Hva skal det brukes til, eller hva skjedde da det gikk galt?" />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <fieldset className="flex items-center gap-2">
            <legend className="sr-only">Type</legend>
            {ONSKE_TYPER.map((t) => (
              <label
                key={t}
                className={`px-3 py-1.5 rounded-full border text-sm cursor-pointer select-none ${
                  type === t ? "bg-[var(--primary)] border-[var(--primary-text)] text-white" : "border-[var(--border)] text-[var(--foreground)] hover:bg-[var(--surface)]"
                }`}
              >
                <input type="radio" name="onske-type" className="sr-only" checked={type === t} onChange={() => setType(t)} />
                {t === "onske" ? "Ønske" : "Noe virker ikke"}
              </label>
            ))}
          </fieldset>
          <button type="submit" disabled={laster} className="ml-auto px-4 py-2 bg-[var(--primary)] text-white rounded-md text-sm font-semibold hover:bg-[var(--primary-light)] transition-colors disabled:opacity-50">
            {laster ? "Sender..." : "Send inn"}
          </button>
        </div>
        {feil && <p role="alert" className="text-red-600 dark:text-red-400 text-sm">{feil}</p>}
        {sendt && <p role="status" className="text-green-700 dark:text-green-400 text-sm">Takk! Ønsket er sendt inn.</p>}
      </form>

      {listeFeil && <p role="alert" className="text-red-600 dark:text-red-400 text-sm">{listeFeil}</p>}

      <section aria-label="Åpne ønsker">
        <h2 className="font-semibold text-[var(--foreground)] mb-3">
          Åpne ønsker <span className="font-normal text-[var(--muted)] tabular-nums">{apne.length}</span>
        </h2>
        {apne.length === 0 ? (
          <p className="bg-[var(--card)] rounded-xl border border-[var(--border)] px-5 py-4 text-sm text-[var(--muted)]">
            {onsker.length === 0 ? "Ingen ønsker ennå." : "Ingen åpne ønsker akkurat nå."}
          </p>
        ) : (
          <ul className="bg-[var(--card)] rounded-xl border border-[var(--border)] divide-y divide-[var(--border)]">
            {apne.map(rad)}
          </ul>
        )}
      </section>

      {avsluttet.length > 0 && (
        <section aria-label="Ferdig og avsluttet">
          <h2 className="font-semibold text-[var(--foreground)] mb-3">
            Ferdig og avsluttet <span className="font-normal text-[var(--muted)] tabular-nums">{avsluttet.length}</span>
          </h2>
          <ul className="bg-[var(--card)] rounded-xl border border-[var(--border)] divide-y divide-[var(--border)] opacity-80">
            {avsluttet.map(rad)}
          </ul>
        </section>
      )}
    </div>
  );
}
