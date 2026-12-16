"use client";

import { Fragment, useEffect, useLayoutEffect, useRef, useState } from "react";
import { SendHorizontal } from "lucide-react";
import { sendMeldingAction } from "@/app/admin/(protected)/chat/actions";
import { MAKS_MELDINGSLENGDE, type MeldingVisning } from "@/lib/chat";
import { CHAT_LEST } from "./chatHendelser";

// Hvor ofte et åpent chatvindu ser etter nye meldinger.
const OPPDATERING_MS = 4000;

const klokke = new Intl.DateTimeFormat("nb-NO", { timeZone: "Europe/Oslo", hour: "2-digit", minute: "2-digit" });
const dagNokkel = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Oslo" });
const dagTekst = new Intl.DateTimeFormat("nb-NO", { timeZone: "Europe/Oslo", weekday: "long", day: "numeric", month: "long", year: "numeric" });

function flett(gamle: MeldingVisning[], nye: MeldingVisning[]): MeldingVisning[] {
  const alle = new Map(gamle.map((m) => [m.id, m]));
  for (const m of nye) alle.set(m.id, m);
  return [...alle.values()].sort((a, b) => a.id - b.id);
}

const LENKE = /(https?:\/\/[^\s<]+[^\s<.,:;!?)\]}'"])/g;

// Gjør nettadresser i teksten klikkbare.
function MedLenker({ tekst, egen }: { tekst: string; egen: boolean }) {
  return (
    <>
      {tekst.split(LENKE).map((del, i) =>
        i % 2 === 1 ? (
          <a key={i} href={del} target="_blank" rel="noopener noreferrer" className={`underline break-all ${egen ? "" : "text-[var(--primary-text)]"}`}>
            {del}
          </a>
        ) : (
          <Fragment key={i}>{del}</Fragment>
        )
      )}
    </>
  );
}

// Meldingene i én samtale, med felt for å skrive. Bytt samtale ved å gi ny `key`.
export default function ChatPanel({
  samtaleId,
  brukerId,
  start,
  harEldre: harEldreStart,
  tomTekst = "Ingen meldinger ennå. Skriv den første.",
  hoyde = "h-[60vh] min-h-[20rem]",
}: {
  samtaleId: number;
  brukerId: number;
  start: MeldingVisning[];
  harEldre: boolean;
  tomTekst?: string;
  hoyde?: string;
}) {
  const [meldinger, setMeldinger] = useState(start);
  const [harEldre, setHarEldre] = useState(harEldreStart);
  const [henterEldre, setHenterEldre] = useState(false);
  const [tekst, setTekst] = useState("");
  const [sender, setSender] = useState(false);
  const [feil, setFeil] = useState("");

  const listeRef = useRef<HTMLDivElement>(null);
  const vedBunnRef = useRef(true);
  // Høyden før eldre meldinger ble lagt inn øverst, så utsnittet kan stå stille.
  const hoydeForEldreRef = useRef<number | null>(null);
  const sisteIdRef = useRef(0);

  const sisteId = meldinger.at(-1)?.id ?? 0;
  const forsteId = meldinger[0]?.id ?? 0;

  useEffect(() => {
    sisteIdRef.current = sisteId;
  }, [sisteId]);

  // Følg med nederst når det kommer noe nytt, men ikke dra leseren ned fra eldre meldinger.
  useLayoutEffect(() => {
    const liste = listeRef.current;
    if (liste && vedBunnRef.current) liste.scrollTop = liste.scrollHeight;
  }, [sisteId]);

  useLayoutEffect(() => {
    const liste = listeRef.current;
    if (liste && hoydeForEldreRef.current != null) {
      liste.scrollTop += liste.scrollHeight - hoydeForEldreRef.current;
      hoydeForEldreRef.current = null;
    }
  }, [forsteId]);

  useEffect(() => {
    let avbrutt = false;
    let opptatt = false;
    // Siden har merket samtalen som lest på tjeneren.
    window.dispatchEvent(new Event(CHAT_LEST));

    async function hentNye() {
      if (opptatt || document.visibilityState !== "visible") return;
      opptatt = true;
      try {
        const svar = await fetch(`/api/chat/${samtaleId}?etter=${sisteIdRef.current}`, { cache: "no-store" });
        if (!svar.ok || avbrutt) return;
        const data: { meldinger: MeldingVisning[] } = await svar.json();
        if (data.meldinger.length > 0) {
          setMeldinger((forrige) => flett(forrige, data.meldinger));
          window.dispatchEvent(new Event(CHAT_LEST));
        }
      } catch {
        // Nettet kan falle ut. Neste runde prøver igjen.
      } finally {
        opptatt = false;
      }
    }

    const timer = setInterval(hentNye, OPPDATERING_MS);
    document.addEventListener("visibilitychange", hentNye);
    return () => {
      avbrutt = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", hentNye);
    };
  }, [samtaleId]);

  async function hentEldre() {
    if (henterEldre || forsteId === 0) return;
    setHenterEldre(true);
    try {
      const svar = await fetch(`/api/chat/${samtaleId}?for=${forsteId}`, { cache: "no-store" });
      if (!svar.ok) throw new Error();
      const data: { meldinger: MeldingVisning[]; harEldre: boolean } = await svar.json();
      hoydeForEldreRef.current = listeRef.current?.scrollHeight ?? null;
      setMeldinger((forrige) => flett(forrige, data.meldinger));
      setHarEldre(data.harEldre);
    } catch {
      setFeil("Kunne ikke hente eldre meldinger.");
    } finally {
      setHenterEldre(false);
    }
  }

  async function send() {
    const innhold = tekst.trim();
    if (!innhold || sender) return;
    setSender(true);
    setFeil("");
    try {
      const resultat = await sendMeldingAction(samtaleId, innhold);
      if (!resultat.ok) {
        setFeil(resultat.feilmelding);
        return;
      }
      vedBunnRef.current = true;
      setMeldinger((forrige) => flett(forrige, [resultat.melding]));
      setTekst("");
    } catch {
      setFeil("Meldingen ble ikke sendt. Prøv igjen.");
    } finally {
      setSender(false);
    }
  }

  return (
    <div className={`flex flex-col ${hoyde}`}>
      <div
        ref={listeRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          vedBunnRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
        }}
        className="flex-1 min-h-0 overflow-y-auto px-4 py-3 space-y-1"
        aria-live="polite"
        aria-label="Meldinger"
      >
        {harEldre && (
          <div className="text-center pb-2">
            <button type="button" onClick={() => void hentEldre()} disabled={henterEldre} className="text-sm text-[var(--primary-text)] hover:underline disabled:opacity-50">
              {henterEldre ? "Henter…" : "Vis eldre meldinger"}
            </button>
          </div>
        )}
        {meldinger.length === 0 && <p className="text-sm text-[var(--muted)] text-center py-10">{tomTekst}</p>}
        {meldinger.map((m, i) => {
          const forrige = meldinger[i - 1];
          const tid = new Date(m.opprettet);
          const dag = dagNokkel.format(tid);
          const nyDag = !forrige || dagNokkel.format(new Date(forrige.opprettet)) !== dag;
          const egen = m.avsender?.id === brukerId;
          // Meldinger tett etter hverandre fra samme person vises som én bolk.
          const sammeBolk =
            !nyDag && forrige?.avsender?.id === m.avsender?.id && tid.getTime() - new Date(forrige.opprettet).getTime() < 5 * 60_000;
          return (
            <Fragment key={m.id}>
              {nyDag && (
                <p className="text-center text-xs text-[var(--muted)] py-2 first-letter:uppercase">{dagTekst.format(tid)}</p>
              )}
              <div className={`flex flex-col ${egen ? "items-end" : "items-start"} ${sammeBolk ? "" : "pt-2"}`}>
                {!sammeBolk && (
                  <p className="text-xs text-[var(--muted)] mb-0.5 px-1">
                    {!egen && <span className="font-semibold text-[var(--foreground)]">{m.avsender?.navn ?? "Slettet bruker"} </span>}
                    <time dateTime={m.opprettet}>{klokke.format(tid)}</time>
                  </p>
                )}
                <p
                  title={klokke.format(tid)}
                  className={`max-w-[85%] sm:max-w-[70%] px-3 py-2 rounded-2xl text-sm whitespace-pre-wrap break-words ${
                    egen ? "bg-[var(--primary)] text-white rounded-br-md" : "bg-[var(--surface)] border border-[var(--border)] text-[var(--foreground)] rounded-bl-md"
                  }`}
                >
                  <MedLenker tekst={m.tekst} egen={egen} />
                </p>
              </div>
            </Fragment>
          );
        })}
      </div>

      {feil && <p role="alert" className="px-4 pb-1 text-sm text-red-600 dark:text-red-400">{feil}</p>}
      <div className="flex items-end gap-2 border-t border-[var(--border)] p-3">
        <textarea
          value={tekst}
          onChange={(e) => setTekst(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void send();
            }
          }}
          rows={Math.min(5, Math.max(1, tekst.split("\n").length))}
          maxLength={MAKS_MELDINGSLENGDE}
          aria-label="Skriv en melding"
          placeholder="Skriv en melding"
          className="flex-1 resize-none px-3 py-2 border border-[var(--border)] rounded-md text-sm bg-[var(--card)] text-[var(--foreground)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)] focus:border-transparent"
        />
        <button
          type="button"
          onClick={() => void send()}
          disabled={sender || !tekst.trim()}
          aria-label="Send"
          title="Send (Enter). Shift + Enter gir ny linje."
          className="p-2.5 bg-[var(--primary)] text-white rounded-md hover:bg-[var(--primary-light)] transition-colors disabled:opacity-50"
        >
          <SendHorizontal className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
