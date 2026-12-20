"use client";

import { useState } from "react";
import Link from "next/link";
import BoligLenke from "@/components/admin/BoligLenke";
import type { useRouter } from "next/navigation";
import {
  settTilgjengelighetAction,
  fjernTilgjengelighetAction,
  slettTilgjengelighetAction,
  opprettArbeidshendelseAction,
  slettArbeidshendelseAction,
} from "./actions";
import {
  formaterDatoNorsk,
  oppgaveFarge,
  type ArbeidshendelseRad,
  type KalenderOppgave,
  type TilgjengelighetRad,
  type TilgjengelighetStatus,
} from "./kalenderTyper";
import TilgjengelighetEtikett from "./TilgjengelighetEtikett";
import { formaterTimer, IKKE_TILDELT, type DagPlan } from "@/lib/kalenderplan";

const MAKS_GJENTAKELSER = 26;

interface DagDetaljerProps {
  dato: string;
  onLukk: () => void;
  boliger: { id: number; tittel: string }[];
  tilgjengelighetRader: TilgjengelighetRad[];
  arbeidshendelseRader: ArbeidshendelseRad[];
  oppgaveRader: KalenderOppgave[];
  // Gir hver oppgave en knapp for å sette på pause eller ta av pause.
  onByttPause?: (id: number) => void;
  naavaerendeBrukerId: number | null;
  // Bare i planleggingsmodus: timene som er planlagt denne dagen, per person.
  dagPlan?: DagPlan;
  navn?: Map<number, string>;
  router: ReturnType<typeof useRouter>;
}

export default function DagDetaljer({
  dato,
  onLukk,
  boliger,
  tilgjengelighetRader,
  arbeidshendelseRader,
  oppgaveRader,
  onByttPause,
  naavaerendeBrukerId,
  dagPlan,
  navn,
  router,
}: DagDetaljerProps) {
  // "fjern" er ikke en status som lagres: den fjerner egne markeringer i perioden.
  const [status, setStatus] = useState<TilgjengelighetStatus | "fjern">("ledig");
  const [tilOgMed, setTilOgMed] = useState(dato);
  const [fraKl, setFraKl] = useState("");
  const [tilKl, setTilKl] = useState("");
  const [gjentaUker, setGjentaUker] = useState("");
  const [tilgLaster, setTilgLaster] = useState(false);
  const [tilgFeil, setTilgFeil] = useState("");
  const [slettendeTilgId, setSlettendeTilgId] = useState<number | null>(null);

  const [eiendomId, setEiendomId] = useState(String(boliger[0]?.id ?? ""));
  const [tittel, setTittel] = useState("");
  const [beskrivelse, setBeskrivelse] = useState("");
  const [hendelseFraKl, setHendelseFraKl] = useState("");
  const [hendelseTilKl, setHendelseTilKl] = useState("");
  const [hendelseLaster, setHendelseLaster] = useState(false);
  const [hendelseFeil, setHendelseFeil] = useState("");
  const [slettendeHendelseId, setSlettendeHendelseId] = useState<number | null>(null);

  const inputKlasse =
    "w-full px-3 py-2 border border-[var(--border)] rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)] focus:border-transparent bg-[var(--card)]";
  const labelKlasse = "block text-sm font-medium text-[var(--foreground)] mb-1";

  async function handleSettTilgjengelighet(e: React.FormEvent) {
    e.preventDefault();
    setTilgLaster(true);
    setTilgFeil("");

    try {
      const flereDager = tilOgMed !== "" && tilOgMed !== dato;
      const resultat =
        status === "fjern"
          ? await fjernTilgjengelighetAction({ dato, tilOgMed: flereDager ? tilOgMed : undefined })
          : await settTilgjengelighetAction({
              dato,
              status,
              fraKl: fraKl || undefined,
              tilKl: tilKl || undefined,
              gjentaUkerAntall: !flereDager && gjentaUker ? Number(gjentaUker) : undefined,
              tilOgMed: flereDager ? tilOgMed : undefined,
            });

      if (!resultat.ok) {
        setTilgFeil(resultat.feilmelding);
        return;
      }

      setFraKl("");
      setTilKl("");
      setGjentaUker("");
      setTilOgMed(dato);
      router.refresh();
    } catch {
      setTilgFeil("Noe gikk galt. Prøv igjen.");
    } finally {
      setTilgLaster(false);
    }
  }

  async function handleSlettTilgjengelighet(id: number) {
    if (!window.confirm("Er du sikker på at du vil slette denne registreringen?")) {
      return;
    }

    setSlettendeTilgId(id);
    setTilgFeil("");

    try {
      const resultat = await slettTilgjengelighetAction(id);
      if (resultat.ok) {
        router.refresh();
      } else {
        setTilgFeil(resultat.feilmelding);
      }
    } catch {
      setTilgFeil("Noe gikk galt. Prøv igjen.");
    } finally {
      setSlettendeTilgId(null);
    }
  }

  async function handleOpprettHendelse(e: React.FormEvent) {
    e.preventDefault();
    setHendelseLaster(true);
    setHendelseFeil("");

    try {
      const resultat = await opprettArbeidshendelseAction({
        eiendomId: Number(eiendomId),
        tittel,
        beskrivelse: beskrivelse || undefined,
        dato,
        fraKl: hendelseFraKl || undefined,
        tilKl: hendelseTilKl || undefined,
      });

      if (!resultat.ok) {
        setHendelseFeil(resultat.feilmelding);
        return;
      }

      setTittel("");
      setBeskrivelse("");
      setHendelseFraKl("");
      setHendelseTilKl("");
      router.refresh();
    } catch {
      setHendelseFeil("Noe gikk galt. Prøv igjen.");
    } finally {
      setHendelseLaster(false);
    }
  }

  async function handleSlettHendelse(id: number) {
    if (!window.confirm("Er du sikker på at du vil slette denne arbeidshendelsen?")) {
      return;
    }

    setSlettendeHendelseId(id);
    setHendelseFeil("");

    try {
      const resultat = await slettArbeidshendelseAction(id);
      if (resultat.ok) {
        router.refresh();
      } else {
        setHendelseFeil(resultat.feilmelding);
      }
    } catch {
      setHendelseFeil("Noe gikk galt. Prøv igjen.");
    } finally {
      setSlettendeHendelseId(null);
    }
  }

  return (
    <div className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-6 space-y-6">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold text-[var(--foreground)]">{formaterDatoNorsk(dato)}</h2>
        <button type="button" onClick={onLukk} className="text-sm text-[var(--muted)] hover:text-[var(--foreground)]">
          Lukk ✕
        </button>
      </div>

      {oppgaveRader.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-[var(--foreground)]">Oppgaver</h3>
          <ul className="divide-y divide-[var(--border)]">
            {oppgaveRader.map((o) => (
              <li key={o.id} className="py-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                <span className={`text-xs px-2 py-0.5 rounded-full ${oppgaveFarge(o)}`}>
                  {o.forfalt ? "Over ferdigdato" : o.status === "pagar" ? "Pågår" : "Planlagt"}
                </span>
                <Link href={`/admin/boliger/${o.eiendomId}/oppgaver`} className="font-medium text-[var(--foreground)] hover:text-[var(--primary-text)]">
                  {o.tittel}
                </Link>
                <span className="text-[var(--muted)]">
                  <BoligLenke id={o.eiendomId} tittel={o.eiendomTittel} />
                  {o.delprosjektNavn ? ` · ${o.delprosjektNavn}` : ""}
                  {o.start ? ` · Start ${formaterDatoNorsk(o.start)}` : ""}
                  {o.frist ? ` · Ferdig ${formaterDatoNorsk(o.frist)}` : ""}
                  {o.ansvarlige.length > 0 ? ` · ${o.ansvarlige.map((a) => a.navn).join(", ")}` : ""}
                </span>
                {o.ekstern && (
                  <span className="text-xs px-2 py-0.5 rounded-full font-semibold bg-violet-100 text-violet-800 dark:bg-violet-400/15 dark:text-violet-300">
                    {o.firma ? `Ekstern: ${o.firma}` : "Ekstern"}
                  </span>
                )}
                {o.paPause && (
                  <span className="text-xs px-2 py-0.5 rounded-full font-semibold bg-amber-100 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300">
                    På pause
                  </span>
                )}
                {onByttPause && (
                  <button
                    type="button"
                    onClick={() => onByttPause(o.id)}
                    className="ml-auto px-3 py-1.5 border border-[var(--border)] rounded-md text-xs font-medium text-[var(--foreground)] hover:bg-[var(--surface)]"
                  >
                    {o.pauset ? "Ta av pause" : "Sett på pause"}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {dagPlan && dagPlan.personer.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-[var(--foreground)]">Planlagt denne dagen</h3>
          <ul className="divide-y divide-[var(--border)]">
            {dagPlan.personer.map((p) => (
              <li key={p.brukerId} className="py-2 text-sm flex flex-wrap gap-x-3 gap-y-1">
                <span className="font-medium text-[var(--foreground)]">
                  {p.brukerId === IKKE_TILDELT ? "Ikke tildelt" : (navn?.get(p.brukerId) ?? `Bruker ${p.brukerId}`)}
                </span>
                <span className={p.overbooket ? "text-red-700 dark:text-red-300 font-semibold" : "text-[var(--foreground)]"}>
                  {formaterTimer(p.planlagt)}
                  {p.brukerId === IKKE_TILDELT ? "" : p.kapasitet == null ? " (ukjent kapasitet)" : ` av ${formaterTimer(p.kapasitet)}`}
                </span>
                <span className="text-[var(--muted)]">{p.oppgaver.map((o) => `${o.tittel} ${formaterTimer(o.timer)}`).join(", ")}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid md:grid-cols-2 gap-8">
        <div className="space-y-4">
          <h3 className="text-sm font-semibold text-[var(--foreground)]">Tilgjengelighet</h3>

          {tilgjengelighetRader.length === 0 ? (
            <p className="text-sm text-[var(--muted)]">Ingen registreringer denne dagen.</p>
          ) : (
            <ul className="divide-y divide-[var(--border)]">
              {tilgjengelighetRader.map((rad) => (
                <li key={rad.id} className="py-2 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm min-w-0">
                    <TilgjengelighetEtikett rad={rad} />
                    {!(rad.fraKl && rad.tilKl) && <span className="text-[var(--muted)]">hele dagen</span>}
                  </div>
                  {rad.brukerId === naavaerendeBrukerId && (
                    <button
                      type="button"
                      onClick={() => handleSlettTilgjengelighet(rad.id)}
                      disabled={slettendeTilgId === rad.id}
                      className="text-xs text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 disabled:opacity-50"
                    >
                      {slettendeTilgId === rad.id ? "Sletter..." : "Slett"}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}

          <form onSubmit={handleSettTilgjengelighet} className="space-y-3 border-t border-[var(--border)] pt-4">
            <div className="flex items-center gap-4">
              <label className="flex items-center gap-1.5 text-sm">
                <input
                  type="radio"
                  name="status"
                  checked={status === "ledig"}
                  onChange={() => setStatus("ledig")}
                />
                Ledig
              </label>
              <label className="flex items-center gap-1.5 text-sm">
                <input
                  type="radio"
                  name="status"
                  checked={status === "ikke_ledig"}
                  onChange={() => setStatus("ikke_ledig")}
                />
                Ikke ledig
              </label>
              <label className="flex items-center gap-1.5 text-sm">
                <input type="radio" name="status" checked={status === "fjern"} onChange={() => setStatus("fjern")} />
                Fjern markering
              </label>
            </div>
            <div>
              <label className={labelKlasse} htmlFor="tilg-til-og-med">
                Til og med <span className="font-normal text-[var(--muted)]">(flere dager på rad)</span>
              </label>
              <input
                id="tilg-til-og-med"
                type="date"
                min={dato}
                value={tilOgMed}
                onChange={(e) => setTilOgMed(e.target.value)}
                className={inputKlasse}
              />
              <p className="text-xs text-[var(--muted)] mt-1">
                {tilOgMed && tilOgMed !== dato
                  ? `Gjelder ${formaterDatoNorsk(dato)}–${formaterDatoNorsk(tilOgMed)}.`
                  : "Gjelder bare denne dagen. Velg en senere dato for å føre en hel periode."}
              </p>
            </div>
            {status !== "fjern" && (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelKlasse}>Fra kl.</label>
                  <input type="time" value={fraKl} onChange={(e) => setFraKl(e.target.value)} className={inputKlasse} />
                </div>
                <div>
                  <label className={labelKlasse}>Til kl.</label>
                  <input type="time" value={tilKl} onChange={(e) => setTilKl(e.target.value)} className={inputKlasse} />
                </div>
              </div>
            )}
            {status !== "fjern" && (!tilOgMed || tilOgMed === dato) && (
              <div>
                <label className={labelKlasse}>Gjenta ukentlig i N uker</label>
                <input
                  type="number"
                  min="1"
                  max={MAKS_GJENTAKELSER}
                  value={gjentaUker}
                  onChange={(e) => setGjentaUker(e.target.value)}
                  className={inputKlasse}
                  placeholder="Valgfritt (maks 26)"
                />
              </div>
            )}
            {tilgFeil && <p className="text-red-600 dark:text-red-400 text-sm">{tilgFeil}</p>}
            <button
              type="submit"
              disabled={tilgLaster}
              className="px-4 py-2 bg-[var(--primary)] text-white rounded-md text-sm font-semibold hover:bg-[var(--primary-light)] transition-colors disabled:opacity-50"
            >
              {tilgLaster ? "Lagrer..." : status === "fjern" ? "Fjern" : "Registrer"}
            </button>
          </form>
        </div>

        <div className="space-y-4">
          <h3 className="text-sm font-semibold text-[var(--foreground)]">Arbeidshendelser</h3>

          {arbeidshendelseRader.length === 0 ? (
            <p className="text-sm text-[var(--muted)]">Ingen arbeidshendelser denne dagen.</p>
          ) : (
            <ul className="divide-y divide-[var(--border)]">
              {arbeidshendelseRader.map((rad) => (
                <li key={rad.id} className="py-2 flex items-start justify-between gap-2">
                  <div className="text-sm">
                    <p className="font-medium text-[var(--foreground)]">
                      {rad.tittel} – <BoligLenke id={rad.eiendomId} tittel={rad.eiendomTittel} />
                    </p>
                    <p className="text-[var(--muted)]">
                      {rad.fraKl && rad.tilKl ? `${rad.fraKl}–${rad.tilKl}` : "hele dagen"}
                      {rad.beskrivelse ? ` – ${rad.beskrivelse}` : ""}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleSlettHendelse(rad.id)}
                    disabled={slettendeHendelseId === rad.id}
                    className="text-xs text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 disabled:opacity-50 shrink-0"
                  >
                    {slettendeHendelseId === rad.id ? "Sletter..." : "Slett"}
                  </button>
                </li>
              ))}
            </ul>
          )}

          <form onSubmit={handleOpprettHendelse} className="space-y-3 border-t border-[var(--border)] pt-4">
            <div>
              <label className={labelKlasse}>Eiendom *</label>
              <select
                required
                value={eiendomId}
                onChange={(e) => setEiendomId(e.target.value)}
                className={inputKlasse}
              >
                {boliger.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.tittel}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelKlasse}>Tittel *</label>
              <input
                type="text"
                required
                value={tittel}
                onChange={(e) => setTittel(e.target.value)}
                className={inputKlasse}
              />
            </div>
            <div>
              <label className={labelKlasse}>Beskrivelse</label>
              <input
                type="text"
                value={beskrivelse}
                onChange={(e) => setBeskrivelse(e.target.value)}
                className={inputKlasse}
                placeholder="Valgfritt"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelKlasse}>Fra kl.</label>
                <input
                  type="time"
                  value={hendelseFraKl}
                  onChange={(e) => setHendelseFraKl(e.target.value)}
                  className={inputKlasse}
                />
              </div>
              <div>
                <label className={labelKlasse}>Til kl.</label>
                <input
                  type="time"
                  value={hendelseTilKl}
                  onChange={(e) => setHendelseTilKl(e.target.value)}
                  className={inputKlasse}
                />
              </div>
            </div>
            {hendelseFeil && <p className="text-red-600 dark:text-red-400 text-sm">{hendelseFeil}</p>}
            <button
              type="submit"
              disabled={hendelseLaster || boliger.length === 0}
              className="px-4 py-2 bg-[var(--primary)] text-white rounded-md text-sm font-semibold hover:bg-[var(--primary-light)] transition-colors disabled:opacity-50"
            >
              {hendelseLaster ? "Lagrer..." : "Registrer hendelse"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
