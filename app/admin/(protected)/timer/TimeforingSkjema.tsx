"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { MinTimeforing, TimeforingGrunnlag } from "@/lib/timeregistrering";
import { slettTimeregistreringAction } from "@/app/admin/(protected)/boliger/[id]/delprosjekter/actions";
import type { AktivStempling } from "@/lib/stempling";
import { avbrytStemplingAction, forTimerAction, klokkInnAction, klokkUtAction } from "./actions";
import Stempleklokke from "./Stempleklokke";
import BoligLenke from "@/components/admin/BoligLenke";
import TimeforingRediger from "@/components/admin/TimeforingRediger";

// Timeføring med få trykk: hus og prosjekt er forhåndsvalgt fra forrige føring,
// timer velges med knapper, og dagen er i dag med mindre noe annet velges. Den som
// jobber akkurat nå kan i stedet klokke inn, og får timene ført når de klokker ut.

const HURTIGVALG = [1, 2, 3, 4, 5, 6, 7, 8];
const UVENTET = "Noe gikk galt. Prøv igjen.";
const timerFormat = new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 2 });
const ukedag = new Intl.DateTimeFormat("nb-NO", { weekday: "short", timeZone: "UTC" });
const klokkeslett = new Intl.DateTimeFormat("nb-NO", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Oslo" });

function dagFor(iso: string, antall: number): string {
  return new Date(new Date(`${iso}T00:00:00.000Z`).getTime() - antall * 86_400_000).toISOString().slice(0, 10);
}

function dagNavn(iso: string, iDag: string): string {
  if (iso === iDag) return "i dag";
  if (iso === dagFor(iDag, 1)) return "i går";
  const [aar, maaned, dag] = iso.split("-");
  const kort = `${ukedag.format(new Date(`${iso}T00:00:00.000Z`)).replace(".", "")} ${Number(dag)}.${Number(maaned)}.`;
  return aar === iDag.slice(0, 4) ? kort : `${kort}${aar}`;
}

const stor = (tekst: string) => tekst.charAt(0).toUpperCase() + tekst.slice(1);

function valgKlasse(valgt: boolean): string {
  return `px-4 py-2.5 rounded-lg border text-sm font-medium transition-colors ${
    valgt
      ? "bg-[var(--primary)] border-[var(--primary-text)] text-white"
      : "bg-[var(--card)] border-[var(--border)] text-[var(--foreground)] hover:border-[var(--primary-text)]"
  }`;
}

export default function TimeforingSkjema({
  grunnlag,
  iDag,
  startHus,
  aktiv = null,
}: {
  grunnlag: TimeforingGrunnlag;
  iDag: string;
  startHus?: string;
  // Satt når brukeren er klokket inn akkurat nå.
  aktiv?: AktivStempling | null;
}) {
  const router = useRouter();
  const { eiendommer, mine } = grunnlag;
  const sist: MinTimeforing | null = mine[0] ?? null;

  const [eiendomId, setEiendomId] = useState<number>(
    () => eiendommer.find((e) => String(e.id) === startHus)?.id ?? eiendommer.find((e) => e.id === sist?.eiendomId)?.id ?? eiendommer[0].id
  );
  const eiendom = eiendommer.find((e) => e.id === eiendomId) ?? eiendommer[0];
  const [delprosjektId, setDelprosjektId] = useState<number | null>(
    () => eiendom.delprosjekter.find((d) => d.id === sist?.delprosjektId)?.id ?? (eiendom.delprosjekter.length === 1 ? eiendom.delprosjekter[0].id : null)
  );
  const delprosjekt = eiendom.delprosjekter.find((d) => d.id === delprosjektId) ?? null;
  const [timer, setTimer] = useState<number | null>(null);
  const [dato, setDato] = useState(iDag);
  const [visDatofelt, setVisDatofelt] = useState(false);
  const [beskrivelse, setBeskrivelse] = useState("");
  const [laster, setLaster] = useState(false);
  const [feil, setFeil] = useState("");
  const [kvittering, setKvittering] = useState<{ id: number; tekst: string } | null>(null);
  const [slettendeId, setSlettendeId] = useState<number | null>(null);
  const [redigererId, setRedigererId] = useState<number | null>(null);

  const dager = [0, 1, 2, 3, 4, 5, 6].map((antall) => dagFor(iDag, antall));

  function velgEiendom(id: number) {
    setEiendomId(id);
    const ny = eiendommer.find((e) => e.id === id);
    setDelprosjektId(ny?.delprosjekter.length === 1 ? ny.delprosjekter[0].id : null);
  }

  function juster(endring: number) {
    setTimer((naa) => Math.min(24, Math.max(0.5, (naa ?? 0) + endring)));
  }

  async function forTimer(maal: { delprosjektId: number; navn: string; hus: string }, antallTimer: number, dag: string, tekst: string) {
    setLaster(true);
    setFeil("");
    setKvittering(null);
    try {
      const resultat = await forTimerAction({ delprosjektId: maal.delprosjektId, dato: dag, antallTimer, beskrivelse: tekst });
      if (resultat.ok) {
        setKvittering({ id: resultat.id, tekst: `Ført ${timerFormat.format(antallTimer)} t på ${maal.navn} (${maal.hus}), ${dagNavn(dag, iDag)}.` });
        setTimer(null);
        setBeskrivelse("");
        setDato(iDag);
        setVisDatofelt(false);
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

  async function klokkInn() {
    if (!delprosjekt) return setFeil("Velg et prosjekt.");
    setLaster(true);
    setFeil("");
    setKvittering(null);
    try {
      const resultat = await klokkInnAction(delprosjekt.id);
      if (!resultat.ok) setFeil(resultat.feilmelding);
      router.refresh();
    } catch {
      setFeil(UVENTET);
    } finally {
      setLaster(false);
    }
  }

  async function klokkUt(input: { antallTimer: number | null; beskrivelse: string }) {
    if (!aktiv) return;
    setLaster(true);
    setFeil("");
    try {
      const resultat = await klokkUtAction(input);
      if (resultat.ok) {
        const { id, antallTimer, dato: dag } = resultat.data;
        setKvittering({ id, tekst: `Klokket ut. Ført ${timerFormat.format(antallTimer)} t på ${aktiv.delprosjektNavn} (${aktiv.eiendomTittel}), ${dagNavn(dag, iDag)}.` });
      } else {
        setFeil(resultat.feilmelding);
      }
      router.refresh();
    } catch {
      setFeil(UVENTET);
    } finally {
      setLaster(false);
    }
  }

  async function forkast() {
    setLaster(true);
    setFeil("");
    try {
      const resultat = await avbrytStemplingAction();
      if (!resultat.ok) setFeil(resultat.feilmelding);
      router.refresh();
    } catch {
      setFeil(UVENTET);
    } finally {
      setLaster(false);
    }
  }

  async function slett(id: number) {
    setSlettendeId(id);
    setFeil("");
    try {
      const resultat = await slettTimeregistreringAction(id);
      if (resultat.ok) {
        if (kvittering?.id === id) setKvittering(null);
        router.refresh();
      } else {
        setFeil(resultat.feilmelding);
      }
    } catch {
      setFeil(UVENTET);
    } finally {
      setSlettendeId(null);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!delprosjekt) return setFeil("Velg et prosjekt.");
    if (timer == null) return setFeil("Velg antall timer.");
    void forTimer({ delprosjektId: delprosjekt.id, navn: delprosjekt.navn, hus: eiendom.tittel }, timer, dato, beskrivelse);
  }

  const klar = delprosjekt != null && timer != null;
  const overskrift = "block text-sm font-semibold text-[var(--foreground)] mb-2";

  return (
    <div className="space-y-6">
      {kvittering && (
        <div role="status" className="flex items-center justify-between gap-3 bg-green-50 dark:bg-green-400/10 border border-green-200 dark:border-green-400/30 text-green-900 dark:text-green-200 rounded-xl px-4 py-3 text-sm">
          <span>✓ {kvittering.tekst}</span>
          <button type="button" onClick={() => void slett(kvittering.id)} disabled={slettendeId === kvittering.id} className="font-semibold underline shrink-0 disabled:opacity-50">
            Angre
          </button>
        </div>
      )}

      {aktiv && (
        <>
          <Stempleklokke aktiv={aktiv} visHus={eiendommer.length > 1} laster={laster} onKlokkUt={(input) => void klokkUt(input)} onForkast={() => void forkast()} />
          {feil && <p role="alert" className="text-red-600 dark:text-red-400 text-sm">{feil}</p>}
          <h2 className="text-sm font-semibold text-[var(--muted)] pt-2">Eller før timer etterpå</h2>
        </>
      )}

      {!aktiv && (
        <section aria-label="Klokk inn" className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-5 lg:px-6 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 className="text-base font-semibold text-[var(--foreground)]">Jobber du nå?</h2>
            <p className="text-sm text-[var(--muted)]">Klokk inn når du starter og ut når du er ferdig, så føres timene av seg selv.</p>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row lg:shrink-0">
            <select
              aria-label="Prosjekt å klokke inn på"
              value={delprosjektId ?? ""}
              onChange={(e) => {
                const id = Number(e.target.value);
                const hus = eiendommer.find((h) => h.delprosjekter.some((d) => d.id === id));
                if (!hus) return;
                setEiendomId(hus.id);
                setDelprosjektId(id);
              }}
              className="px-3 py-3 border border-[var(--border)] rounded-lg text-sm bg-[var(--card)] text-[var(--foreground)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)] sm:max-w-[16rem]"
            >
              {delprosjektId == null && <option value="">Velg prosjekt</option>}
              {eiendommer.length > 1
                ? eiendommer.map((h) => (
                    <optgroup key={h.id} label={h.tittel}>
                      {h.delprosjekter.map((d) => (
                        <option key={d.id} value={d.id}>{d.navn}</option>
                      ))}
                    </optgroup>
                  ))
                : eiendom.delprosjekter.map((d) => (
                    <option key={d.id} value={d.id}>{d.navn}</option>
                  ))}
            </select>
            <button
              type="button"
              disabled={laster || delprosjekt == null}
              onClick={() => void klokkInn()}
              className="px-6 py-3 bg-[var(--primary)] text-white rounded-lg text-base font-semibold whitespace-nowrap hover:bg-[var(--primary-light)] transition-colors disabled:opacity-50"
            >
              Klokk inn nå
            </button>
          </div>
        </section>
      )}
      {!aktiv && <h2 className="text-sm font-semibold text-[var(--muted)] pt-2">Eller før timer etterpå</h2>}

      {/* Mobil: én kolonne (snarvei, skjema, siste føringer). PC: skjemaet til venstre og resten i en sidekolonne. */}
      <div className="flex flex-col gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
      <form
        onSubmit={handleSubmit}
        className="order-2 lg:order-1 bg-[var(--card)] rounded-xl border border-[var(--border)] p-5 lg:p-6 space-y-6 lg:space-y-0 lg:grid lg:grid-cols-2 lg:gap-x-8 lg:gap-y-6"
      >
        {eiendommer.length > 1 && (
          <fieldset className="lg:col-span-2">
            <legend className={overskrift}>Hus</legend>
            <div className="flex flex-wrap gap-2">
              {eiendommer.map((e) => (
                <button key={e.id} type="button" aria-pressed={e.id === eiendom.id} onClick={() => velgEiendom(e.id)} className={valgKlasse(e.id === eiendom.id)}>
                  {e.tittel}
                </button>
              ))}
            </div>
          </fieldset>
        )}

        <fieldset>
          <legend className={overskrift}>Prosjekt{eiendommer.length === 1 ? ` på ${eiendom.tittel}` : ""}</legend>
          <div className="flex flex-wrap gap-2">
            {eiendom.delprosjekter.map((d) => (
              <button key={d.id} type="button" aria-pressed={d.id === delprosjektId} onClick={() => setDelprosjektId(d.id)} className={valgKlasse(d.id === delprosjektId)}>
                {d.navn}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset>
          <legend className={overskrift}>Timer</legend>
          <div className="grid grid-cols-4 gap-2">
            {HURTIGVALG.map((antall) => (
              <button key={antall} type="button" aria-pressed={timer === antall} onClick={() => setTimer(antall)} className={`${valgKlasse(timer === antall)} tabular-nums text-base`}>
                {antall}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-3 mt-3">
            <button type="button" onClick={() => juster(-0.5)} aria-label="En halv time mindre" className={`${valgKlasse(false)} w-12`}>
              −
            </button>
            <input
              aria-label="Antall timer"
              inputMode="decimal"
              value={timer == null ? "" : String(timer).replace(".", ",")}
              onChange={(e) => {
                const tall = Number(e.target.value.replace(",", "."));
                setTimer(e.target.value.trim() === "" || !Number.isFinite(tall) ? null : tall);
              }}
              placeholder="Annet"
              className="w-24 px-3 py-2.5 border border-[var(--border)] rounded-lg text-center text-base tabular-nums focus:outline-none focus:ring-2 focus:ring-[var(--primary)]"
            />
            <button type="button" onClick={() => juster(0.5)} aria-label="En halv time mer" className={`${valgKlasse(false)} w-12`}>
              +
            </button>
            <span className="text-sm text-[var(--muted)]">halve timer</span>
          </div>
        </fieldset>

        <fieldset>
          <legend className={overskrift}>Dag</legend>
          <div className="flex flex-wrap gap-2">
            {dager.map((dag) => (
              <button
                key={dag}
                type="button"
                aria-pressed={dato === dag && !visDatofelt}
                onClick={() => {
                  setDato(dag);
                  setVisDatofelt(false);
                }}
                className={valgKlasse(dato === dag && !visDatofelt)}
              >
                {stor(dagNavn(dag, iDag))}
              </button>
            ))}
            <button type="button" aria-pressed={visDatofelt} onClick={() => setVisDatofelt(true)} className={valgKlasse(visDatofelt)}>
              Annen dato
            </button>
          </div>
          {visDatofelt && (
            <input
              type="date"
              aria-label="Dato"
              required
              value={dato}
              onChange={(e) => setDato(e.target.value)}
              className="mt-3 px-3 py-2.5 border border-[var(--border)] rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)]"
            />
          )}
        </fieldset>

        <div>
          <label htmlFor="timer-beskrivelse" className={overskrift}>
            Hva gjorde du? <span className="font-normal text-[var(--muted)]">(valgfritt)</span>
          </label>
          <input
            id="timer-beskrivelse"
            value={beskrivelse}
            maxLength={500}
            onChange={(e) => setBeskrivelse(e.target.value)}
            placeholder="F.eks. flislegging"
            className="w-full px-3 py-2.5 border border-[var(--border)] rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)]"
          />
        </div>

        {feil && !aktiv && <p role="alert" className="lg:col-span-2 text-red-600 dark:text-red-400 text-sm">{feil}</p>}

        <button
          type="submit"
          disabled={laster || !klar}
          className="lg:col-span-2 w-full px-4 py-3.5 bg-[var(--primary)] text-white rounded-lg text-base font-semibold hover:bg-[var(--primary-light)] transition-colors disabled:opacity-50"
        >
          {laster
            ? "Lagrer..."
            : klar
              ? `Før ${timerFormat.format(timer)} t på ${delprosjekt.navn}, ${dagNavn(dato, iDag)}`
              : delprosjekt == null
                ? "Velg prosjekt"
                : "Velg antall timer"}
        </button>
      </form>

      <aside className="contents lg:block lg:order-2 lg:space-y-6 lg:sticky lg:top-6">
      {sist && (
        <button
          type="button"
          disabled={laster}
          onClick={() =>
            void forTimer({ delprosjektId: sist.delprosjektId, navn: sist.delprosjektNavn, hus: sist.eiendomTittel }, sist.antallTimer, iDag, sist.beskrivelse ?? "")
          }
          className="order-1 w-full text-left bg-[var(--card)] rounded-xl border border-[var(--border)] px-4 py-3 hover:border-[var(--primary-text)] transition-colors disabled:opacity-50"
        >
          <span className="block text-xs text-[var(--muted)]">Samme som sist, i dag</span>
          <span className="block text-sm font-semibold text-[var(--foreground)]">
            {timerFormat.format(sist.antallTimer)} t på {sist.delprosjektNavn}
            {eiendommer.length > 1 ? ` (${sist.eiendomTittel})` : ""}
            {sist.beskrivelse ? ` – ${sist.beskrivelse}` : ""}
          </span>
        </button>
      )}

      <section className="order-3 bg-[var(--card)] rounded-xl border border-[var(--border)] p-5">
        <div className="flex items-baseline justify-between gap-3 mb-2">
          <h2 className="font-semibold text-[var(--foreground)]">Dine siste føringer</h2>
          <p className="text-sm text-[var(--muted)] tabular-nums">Denne uken: {timerFormat.format(grunnlag.timerDenneUken)} t</p>
        </div>
        {mine.length === 0 ? (
          <p className="text-sm text-[var(--muted)]">Du har ikke ført timer ennå.</p>
        ) : (
          <ul className="divide-y divide-[var(--border)]">
            {mine.map((rad) => (
              <li key={rad.id} className="py-2.5 flex items-center justify-between gap-3">
                {redigererId === rad.id ? (
                  <TimeforingRediger
                    rad={rad}
                    prosjekter={eiendommer.find((e) => e.id === rad.eiendomId)?.delprosjekter}
                    onFerdig={() => setRedigererId(null)}
                  />
                ) : (
                <>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-[var(--foreground)]">
                    <span className="tabular-nums">{timerFormat.format(rad.antallTimer)} t</span> · {rad.delprosjektNavn}
                    {eiendommer.length > 1 && <> (<BoligLenke id={rad.eiendomId} tittel={rad.eiendomTittel} />)</>}
                  </p>
                  <p className="text-xs text-[var(--muted)] truncate">
                    {stor(dagNavn(rad.dato, iDag))}
                    {rad.klokketInn && rad.klokketUt ? `, ${klokkeslett.format(new Date(rad.klokketInn))}–${klokkeslett.format(new Date(rad.klokketUt))}` : ""}
                    {rad.beskrivelse ? ` – ${rad.beskrivelse}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <button type="button" onClick={() => setRedigererId(rad.id)} className="text-sm text-[var(--primary-text)] hover:underline">
                    Endre
                  </button>
                  <button type="button" onClick={() => void slett(rad.id)} disabled={slettendeId === rad.id} className="text-sm text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 disabled:opacity-50">
                  {slettendeId === rad.id ? "Sletter..." : "Slett"}
                </button>
                </div>
                </>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
      </aside>
      </div>
    </div>
  );
}
