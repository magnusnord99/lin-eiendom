"use client";

import { useState } from "react";
import type { AktivStempling } from "@/lib/stempling";
import { medgaatt, useNaa } from "@/components/admin/useNaa";
import BoligLenke from "@/components/admin/BoligLenke";

const klokkeslett = new Intl.DateTimeFormat("nb-NO", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Oslo" });
const dagOgKlokke = new Intl.DateTimeFormat("nb-NO", { weekday: "long", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Oslo" });
const timerFormat = new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 2 });

// Etter så lenge er det trolig at man glemte å klokke ut.
const LENGE_SEKUNDER = 12 * 3600;

// Vises mens brukeren er klokket inn: tiden som går, og knappen for å klokke ut.
export default function Stempleklokke({
  aktiv,
  visHus,
  laster,
  onKlokkUt,
  onForkast,
}: {
  aktiv: AktivStempling;
  visHus: boolean;
  laster: boolean;
  onKlokkUt: (input: { antallTimer: number | null; beskrivelse: string }) => void;
  onForkast: () => void;
}) {
  const naa = useNaa();
  const [beskrivelse, setBeskrivelse] = useState("");
  const [timerTekst, setTimerTekst] = useState("");
  const [bekreftForkast, setBekreftForkast] = useState(false);

  const startet = new Date(aktiv.startet);
  const sekunder = naa == null ? null : naa - Math.floor(startet.getTime() / 1000);
  const lenge = sekunder != null && sekunder > LENGE_SEKUNDER;
  // Samme avrunding som tjeneren: nærmeste kvarter, minst ett.
  const fraKlokken = sekunder == null ? null : Math.max(1, Math.round(sekunder / 900)) / 4;
  const egneTimer = timerTekst.trim() === "" ? null : Number(timerTekst.replace(",", "."));
  const ugyldig = egneTimer != null && (!Number.isFinite(egneTimer) || egneTimer <= 0 || egneTimer > 24);
  const forLenge = egneTimer == null && fraKlokken != null && fraKlokken > 24;
  const felt = "px-3 py-2.5 border border-[var(--border)] rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)]";

  return (
    <section aria-label="Klokket inn" className="bg-[var(--card)] rounded-xl border-2 border-green-500/60 p-5 lg:p-6 space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-sm font-semibold text-green-700 dark:text-green-300">
            <span aria-hidden className="w-2.5 h-2.5 rounded-full bg-green-500 animate-pulse" />
            Klokket inn
          </p>
          <p className="text-lg font-semibold text-[var(--foreground)]">
            {aktiv.delprosjektNavn}
            {visHus && <> (<BoligLenke id={aktiv.eiendomId} tittel={aktiv.eiendomTittel} />)</>}
          </p>
          <p className="text-sm text-[var(--muted)]">Siden {lenge ? dagOgKlokke.format(startet) : `kl. ${klokkeslett.format(startet)}`}</p>
        </div>
        <p role="timer" aria-label="Medgått tid" className="text-4xl font-bold tabular-nums text-[var(--foreground)]">
          {sekunder == null ? "–:––:––" : medgaatt(sekunder, true)}
        </p>
      </div>

      {lenge && (
        <p role="status" className="text-sm rounded-lg px-3 py-2 bg-amber-50 dark:bg-amber-400/10 border border-amber-200 dark:border-amber-400/30 text-amber-900 dark:text-amber-200">
          Du har vært klokket inn lenge. Glemte du å klokke ut? Skriv inn timene du faktisk jobbet.
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_11rem]">
        <div>
          <label htmlFor="klokke-beskrivelse" className="block text-sm font-semibold text-[var(--foreground)] mb-1.5">
            Hva gjorde du? <span className="font-normal text-[var(--muted)]">(valgfritt)</span>
          </label>
          <input id="klokke-beskrivelse" value={beskrivelse} maxLength={500} onChange={(e) => setBeskrivelse(e.target.value)} placeholder="F.eks. flislegging" className={`${felt} w-full`} />
        </div>
        <div>
          <label htmlFor="klokke-timer" className="block text-sm font-semibold text-[var(--foreground)] mb-1.5">
            Juster timer <span className="font-normal text-[var(--muted)]">(valgfritt)</span>
          </label>
          <input
            id="klokke-timer"
            inputMode="decimal"
            value={timerTekst}
            onChange={(e) => setTimerTekst(e.target.value)}
            placeholder={fraKlokken == null || forLenge ? "Timer" : `${timerFormat.format(fraKlokken)} fra klokken`}
            aria-describedby="klokke-timer-hjelp"
            className={`${felt} w-full tabular-nums`}
          />
        </div>
        <p id="klokke-timer-hjelp" className="sm:col-span-2 text-xs text-[var(--muted)] -mt-1">
          Tiden rundes av til nærmeste kvarter. Skriv inn timer selv for å trekke fra pauser.
        </p>
      </div>

      {ugyldig && <p role="alert" className="text-sm text-red-600 dark:text-red-400">Antall timer må være mer enn 0 og høyst 24.</p>}

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={laster || ugyldig || forLenge}
          onClick={() => onKlokkUt({ antallTimer: egneTimer, beskrivelse })}
          className="flex-1 min-w-[12rem] px-4 py-3.5 bg-[var(--primary)] text-white rounded-lg text-base font-semibold hover:bg-[var(--primary-light)] transition-colors disabled:opacity-50"
        >
          {laster
            ? "Lagrer..."
            : egneTimer != null && !ugyldig
              ? `Klokk ut og før ${timerFormat.format(egneTimer)} t`
              : fraKlokken != null && !forLenge
                ? `Klokk ut og før ${timerFormat.format(fraKlokken)} t`
                : "Klokk ut"}
        </button>
        {bekreftForkast ? (
          <span className="flex items-center gap-3 text-sm">
            <button type="button" disabled={laster} onClick={onForkast} className="font-semibold text-red-600 dark:text-red-400 hover:underline disabled:opacity-50">
              Ja, forkast uten å føre timer
            </button>
            <button type="button" onClick={() => setBekreftForkast(false)} className="text-[var(--muted)] hover:underline">
              Behold
            </button>
          </span>
        ) : (
          <button type="button" disabled={laster} onClick={() => setBekreftForkast(true)} className="text-sm text-[var(--muted)] hover:text-[var(--foreground)] hover:underline disabled:opacity-50">
            Forkast
          </button>
        )}
      </div>
    </section>
  );
}
