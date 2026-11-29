"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { OPPGAVE_STATUSER, OPPGAVE_STATUS_LABELS, type OppgaveInput, type OppgaveStatus } from "@/lib/oppgave";
import { formatHeleKr, tolkBelop } from "@/lib/penger";
import { opprettOppgaveAction, oppdaterOppgaveAction, settOppgaveStatusAction, slettOppgaveAction } from "./actions";

type Oppgave = {
  id: number;
  tittel: string;
  beskrivelse: string | null;
  delprosjektId: number | null;
  delprosjektNavn: string | null;
  ansvarlige: { id: number; navn: string }[];
  estimerteTimer: number | null;
  estimertKostnad: number | null;
  frist: string | null;
  status: OppgaveStatus;
};

type Skjema = {
  tittel: string;
  beskrivelse: string;
  delprosjektId: string;
  ansvarligIder: number[];
  estimerteTimer: string;
  estimertKostnad: string;
  frist: string;
  status: OppgaveStatus;
};

const TOMT: Skjema = { tittel: "", beskrivelse: "", delprosjektId: "", ansvarligIder: [], estimerteTimer: "", estimertKostnad: "", frist: "", status: "apen" };
const ALLE = "alle";
const inputKlasse =
  "w-full px-3 py-2 border border-[var(--border)] rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)] focus:border-transparent bg-white";
const labelKlasse = "block text-sm font-medium text-[var(--foreground)] mb-1";
const timerFormat = new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 1 });

function formaterDato(iso: string): string {
  const [aar, maaned, dag] = iso.split("-");
  return `${dag}.${maaned}.${aar}`;
}

function tilInput(skjema: Skjema): OppgaveInput | string {
  const timer = skjema.estimerteTimer.trim() === "" ? null : tolkBelop(skjema.estimerteTimer);
  if (skjema.estimerteTimer.trim() !== "" && timer == null) return "Estimerte timer må være et tall.";
  const kostnad = skjema.estimertKostnad.trim() === "" ? null : tolkBelop(skjema.estimertKostnad);
  if (skjema.estimertKostnad.trim() !== "" && (kostnad == null || !Number.isInteger(kostnad))) {
    return "Estimert kostnad må være et helt kronebeløp.";
  }
  return {
    tittel: skjema.tittel,
    beskrivelse: skjema.beskrivelse.trim() || null,
    delprosjektId: skjema.delprosjektId ? Number(skjema.delprosjektId) : null,
    ansvarligIder: skjema.ansvarligIder,
    estimerteTimer: timer,
    estimertKostnad: kostnad,
    frist: skjema.frist || null,
    status: skjema.status,
  };
}

export default function OppgavePanel({
  eiendomId,
  iDag,
  delprosjekter,
  brukere,
  oppgaver,
}: {
  eiendomId: number;
  iDag: string;
  delprosjekter: { id: number; navn: string }[];
  brukere: { id: number; navn: string }[];
  oppgaver: Oppgave[];
}) {
  const router = useRouter();
  const [skjema, setSkjema] = useState<Skjema>(TOMT);
  const [redigerId, setRedigerId] = useState<number | null>(null);
  const [laster, setLaster] = useState(false);
  const [feil, setFeil] = useState("");
  const [listeFeil, setListeFeil] = useState("");
  const [filterAnsvarlig, setFilterAnsvarlig] = useState(ALLE);
  const [visFerdige, setVisFerdige] = useState(false);

  function startRedigering(oppgave: Oppgave) {
    setRedigerId(oppgave.id);
    setSkjema({
      tittel: oppgave.tittel,
      beskrivelse: oppgave.beskrivelse ?? "",
      delprosjektId: oppgave.delprosjektId != null ? String(oppgave.delprosjektId) : "",
      ansvarligIder: oppgave.ansvarlige.map((a) => a.id),
      estimerteTimer: oppgave.estimerteTimer != null ? String(oppgave.estimerteTimer).replace(".", ",") : "",
      estimertKostnad: oppgave.estimertKostnad != null ? String(oppgave.estimertKostnad) : "",
      frist: oppgave.frist ?? "",
      status: oppgave.status,
    });
    setFeil("");
    document.getElementById("oppgave-skjema")?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function avbryt() {
    setRedigerId(null);
    setSkjema(TOMT);
    setFeil("");
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const input = tilInput(skjema);
    if (typeof input === "string") return setFeil(input);

    setLaster(true);
    setFeil("");
    try {
      const resultat =
        redigerId != null ? await oppdaterOppgaveAction(eiendomId, redigerId, input) : await opprettOppgaveAction(eiendomId, input);
      if (resultat.ok) {
        setRedigerId(null);
        // Behold delprosjekt og ansvarlige: oppgaver legges ofte inn flere på rad.
        setSkjema(redigerId != null ? TOMT : { ...TOMT, delprosjektId: skjema.delprosjektId, ansvarligIder: skjema.ansvarligIder });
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

  async function kjorPaaListe(handling: () => Promise<{ ok: true } | { ok: false; feilmelding: string }>) {
    setListeFeil("");
    try {
      const resultat = await handling();
      if (resultat.ok) router.refresh();
      else setListeFeil(resultat.feilmelding);
    } catch {
      setListeFeil("Noe gikk galt. Prøv igjen.");
    }
  }

  function veksleAnsvarlig(id: number) {
    setSkjema((s) => ({
      ...s,
      ansvarligIder: s.ansvarligIder.includes(id) ? s.ansvarligIder.filter((x) => x !== id) : [...s.ansvarligIder, id],
    }));
  }

  const filtrert = oppgaver.filter((o) => {
    if (filterAnsvarlig === ALLE) return true;
    if (filterAnsvarlig === "") return o.ansvarlige.length === 0;
    return o.ansvarlige.some((a) => String(a.id) === filterAnsvarlig);
  });
  const aapne = filtrert.filter((o) => o.status !== "ferdig");
  const ferdige = filtrert.filter((o) => o.status === "ferdig");

  function Rad({ oppgave }: { oppgave: Oppgave }) {
    const ferdig = oppgave.status === "ferdig";
    const forfalt = !ferdig && oppgave.frist != null && oppgave.frist < iDag;
    return (
      <li className={`py-3 flex items-start gap-3 ${redigerId === oppgave.id ? "bg-[var(--surface)] -mx-3 px-3 rounded-md" : ""}`}>
        <input
          type="checkbox"
          aria-label={`Marker «${oppgave.tittel}» som ${ferdig ? "ikke ferdig" : "ferdig"}`}
          checked={ferdig}
          onChange={(e) => kjorPaaListe(() => settOppgaveStatusAction(eiendomId, oppgave.id, e.target.checked ? "ferdig" : "apen"))}
          className="w-5 h-5 mt-0.5 shrink-0"
        />
        <div className="flex-1 min-w-0">
          <p className={`text-sm font-medium ${ferdig ? "text-[var(--muted)] line-through" : "text-[var(--foreground)]"}`}>
            {oppgave.tittel}
            {oppgave.status === "pagar" && (
              <span className="ml-2 text-xs font-medium px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 no-underline">Pågår</span>
            )}
          </p>
          {oppgave.beskrivelse && <p className="text-sm text-[var(--muted)] whitespace-pre-line">{oppgave.beskrivelse}</p>}
          <p className="text-xs text-[var(--muted)] mt-1 flex flex-wrap gap-x-3 gap-y-1">
            <span className={forfalt ? "text-red-600 font-semibold" : ""}>
              {oppgave.frist ? `${forfalt ? "Forfalt" : "Frist"} ${formaterDato(oppgave.frist)}` : "Ingen frist"}
            </span>
            <span>{oppgave.ansvarlige.length > 0 ? oppgave.ansvarlige.map((a) => a.navn).join(", ") : "Ingen ansvarlig"}</span>
            {oppgave.delprosjektNavn && <span>{oppgave.delprosjektNavn}</span>}
            {oppgave.estimerteTimer != null && <span>{timerFormat.format(oppgave.estimerteTimer)} t</span>}
            {oppgave.estimertKostnad != null && <span>{formatHeleKr(oppgave.estimertKostnad)}</span>}
          </p>
        </div>
        <div className="shrink-0 whitespace-nowrap text-sm">
          <button type="button" onClick={() => startRedigering(oppgave)} className="text-[var(--primary)] hover:underline mr-3">
            Endre
          </button>
          <button
            type="button"
            onClick={() => {
              if (window.confirm(`Slette oppgaven «${oppgave.tittel}»?`)) void kjorPaaListe(() => slettOppgaveAction(eiendomId, oppgave.id));
            }}
            className="text-red-600 hover:text-red-700"
          >
            Slett
          </button>
        </div>
      </li>
    );
  }

  return (
    <div className="space-y-8">
      <form id="oppgave-skjema" onSubmit={handleSubmit} className={`bg-white rounded-xl border p-6 space-y-4 ${redigerId != null ? "border-[var(--primary)] ring-1 ring-[var(--primary)]" : "border-[var(--border)]"}`}>
        <h2 className="font-semibold text-[var(--foreground)]">{redigerId != null ? "Endre oppgave" : "Ny oppgave"}</h2>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="md:col-span-2">
            <label className={labelKlasse} htmlFor="oppgave-tittel">Hva mangler / skal gjøres? *</label>
            <input id="oppgave-tittel" required value={skjema.tittel} onChange={(e) => setSkjema({ ...skjema, tittel: e.target.value })} className={inputKlasse} placeholder="F.eks. Lister rundt vinduet i stua" />
          </div>
          <div>
            <label className={labelKlasse} htmlFor="oppgave-frist">Når skal det gjøres?</label>
            <input id="oppgave-frist" type="date" value={skjema.frist} onChange={(e) => setSkjema({ ...skjema, frist: e.target.value })} className={inputKlasse} />
          </div>
          <div>
            <label className={labelKlasse} htmlFor="oppgave-delprosjekt">Delprosjekt</label>
            <select id="oppgave-delprosjekt" value={skjema.delprosjektId} onChange={(e) => setSkjema({ ...skjema, delprosjektId: e.target.value })} className={inputKlasse}>
              <option value="">Ingen</option>
              {delprosjekter.map((d) => (
                <option key={d.id} value={d.id}>{d.navn}</option>
              ))}
            </select>
          </div>
          <fieldset className="md:col-span-2">
            <legend className={labelKlasse}>Ansvarlig (én eller flere)</legend>
            <div className="flex flex-wrap gap-2">
              {brukere.map((bruker) => {
                const valgt = skjema.ansvarligIder.includes(bruker.id);
                return (
                  <label
                    key={bruker.id}
                    className={`px-3 py-1.5 rounded-full border text-sm cursor-pointer select-none ${
                      valgt ? "bg-[var(--primary)] border-[var(--primary)] text-white" : "border-[var(--border)] text-[var(--foreground)] hover:bg-[var(--surface)]"
                    }`}
                  >
                    <input type="checkbox" className="sr-only" checked={valgt} onChange={() => veksleAnsvarlig(bruker.id)} />
                    {bruker.navn}
                  </label>
                );
              })}
            </div>
          </fieldset>
          <div>
            <label className={labelKlasse} htmlFor="oppgave-timer">Estimerte timer</label>
            <input id="oppgave-timer" inputMode="decimal" value={skjema.estimerteTimer} onChange={(e) => setSkjema({ ...skjema, estimerteTimer: e.target.value })} className={inputKlasse} placeholder="F.eks. 2,5" />
          </div>
          <div>
            <label className={labelKlasse} htmlFor="oppgave-kostnad">Estimert kostnad (kr)</label>
            <input id="oppgave-kostnad" inputMode="numeric" value={skjema.estimertKostnad} onChange={(e) => setSkjema({ ...skjema, estimertKostnad: e.target.value })} className={inputKlasse} placeholder="Materialer o.l." />
          </div>
          <div className="md:col-span-3">
            <label className={labelKlasse} htmlFor="oppgave-beskrivelse">Detaljer</label>
            <textarea id="oppgave-beskrivelse" rows={2} value={skjema.beskrivelse} onChange={(e) => setSkjema({ ...skjema, beskrivelse: e.target.value })} className={inputKlasse} placeholder="Valgfritt" />
          </div>
          <div>
            <label className={labelKlasse} htmlFor="oppgave-status">Status</label>
            <select id="oppgave-status" value={skjema.status} onChange={(e) => setSkjema({ ...skjema, status: e.target.value as OppgaveStatus })} className={inputKlasse}>
              {OPPGAVE_STATUSER.map((s) => (
                <option key={s} value={s}>{OPPGAVE_STATUS_LABELS[s]}</option>
              ))}
            </select>
          </div>
        </div>

        {feil && <p className="text-red-600 text-sm">{feil}</p>}

        <div>
          <button type="submit" disabled={laster} className="px-4 py-2 bg-[var(--primary)] text-white rounded-md text-sm font-semibold hover:bg-[var(--primary-light)] transition-colors disabled:opacity-50">
            {laster ? "Lagrer..." : redigerId != null ? "Lagre endringer" : "Legg til oppgave"}
          </button>
          {redigerId != null && (
            <button type="button" onClick={avbryt} className="ml-3 text-sm text-[var(--muted)] hover:text-[var(--foreground)]">Avbryt</button>
          )}
        </div>
      </form>

      <section className="bg-white rounded-xl border border-[var(--border)] p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
          <h2 className="font-semibold text-[var(--foreground)]">Gjenstår ({aapne.length})</h2>
          <select aria-label="Filtrer på ansvarlig" value={filterAnsvarlig} onChange={(e) => setFilterAnsvarlig(e.target.value)} className="px-3 py-2 border border-[var(--border)] rounded-md text-sm bg-white">
            <option value={ALLE}>Alle ansvarlige</option>
            {brukere.map((b) => (
              <option key={b.id} value={b.id}>{b.navn}</option>
            ))}
            <option value="">Uten ansvarlig</option>
          </select>
        </div>
        {listeFeil && <p className="text-red-600 text-sm mb-2">{listeFeil}</p>}
        {aapne.length === 0 ? (
          <p className="text-sm text-[var(--muted)] py-3">
            {oppgaver.length === 0 ? "Ingen oppgaver ennå. Legg inn det som mangler på huset i skjemaet over." : "Ingen gjenstående oppgaver her."}
          </p>
        ) : (
          <ul className="divide-y divide-[var(--border)]">
            {aapne.map((oppgave) => (
              <Rad key={oppgave.id} oppgave={oppgave} />
            ))}
          </ul>
        )}

        {ferdige.length > 0 && (
          <div className="mt-4 pt-4 border-t border-[var(--border)]">
            <button type="button" onClick={() => setVisFerdige(!visFerdige)} className="text-sm text-[var(--primary)] hover:underline">
              {visFerdige ? "Skjul ferdige" : `Vis ferdige (${ferdige.length})`}
            </button>
            {visFerdige && (
              <ul className="divide-y divide-[var(--border)] mt-2">
                {ferdige.map((oppgave) => (
                  <Rad key={oppgave.id} oppgave={oppgave} />
                ))}
              </ul>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
