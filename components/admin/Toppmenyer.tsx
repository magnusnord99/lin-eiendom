"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { Bell, CheckCheck, MessageCircle } from "lucide-react";
import type { SamtaleRad, Samtaleoversikt } from "@/lib/chat";
import type { VarselVisning } from "@/lib/varsler";
import { chatValgFraLenke, useChatDokk } from "./ChatDokk";
import { CHAT_LEST } from "./chatHendelser";

// Chatmenyen og varselbjella øverst i admin.

const ikonKnapp = "relative p-2 rounded-md transition-colors";
const ikonFarge = (aktiv: boolean) => (aktiv ? "bg-white/20 text-white" : "text-white/70 hover:text-white hover:bg-white/10");
// På telefon fyller listen bredden under menylinjen; på større skjermer henger den under knappen.
const panelKlasse =
  "fixed inset-x-2 top-14 sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96 z-50 bg-[var(--card)] text-[var(--foreground)] border border-[var(--border)] rounded-xl shadow-2xl overflow-hidden";

function Merke({ antall }: { antall: number }) {
  if (antall <= 0) return null;
  return (
    <span aria-hidden="true" className="absolute -top-0.5 -right-0.5 min-w-[1.1rem] h-[1.1rem] px-1 rounded-full bg-red-500 text-white text-[0.65rem] font-bold leading-[1.1rem] text-center">
      {antall > 99 ? "99+" : antall}
    </span>
  );
}

// Åpen/lukket for en nedtrekksliste: lukkes ved klikk utenfor, Escape og sidebytte.
function useNedtrekk() {
  const [apenPaa, setApenPaa] = useState<string | null>(null);
  const pathname = usePathname();
  const apen = apenPaa === pathname;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!apen) return;
    const ute = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setApenPaa(null);
    };
    const tast = (e: KeyboardEvent) => {
      if (e.key === "Escape") setApenPaa(null);
    };
    document.addEventListener("mousedown", ute);
    window.addEventListener("keydown", tast);
    return () => {
      document.removeEventListener("mousedown", ute);
      window.removeEventListener("keydown", tast);
    };
  }, [apen]);
  return { apen, ref, veksle: () => setApenPaa(apen ? null : pathname), lukk: () => setApenPaa(null) };
}

// Hvor ofte merkene ser etter nytt.
const OPPDATERING_MS = 30_000;

// Spør `hent` med jevne mellomrom mens fanen er synlig, og når `hendelse` sendes.
function useJevnlig(hent: () => void, hendelse?: string) {
  useEffect(() => {
    const kjor = () => {
      if (document.visibilityState === "visible") hent();
    };
    const timer = setInterval(kjor, OPPDATERING_MS);
    document.addEventListener("visibilitychange", kjor);
    if (hendelse) window.addEventListener(hendelse, kjor);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", kjor);
      if (hendelse) window.removeEventListener(hendelse, kjor);
    };
  }, [hent, hendelse]);
}

// Et tall fra tjeneren (ved navigering) er ferskere enn det som ble hentet før.
function useTall(start: number): [number, (n: number) => void] {
  const [hentet, setHentet] = useState<{ fra: number; verdi: number } | null>(null);
  const sett = useCallback((verdi: number) => setHentet({ fra: start, verdi }), [start]);
  return [hentet && hentet.fra === start ? hentet.verdi : start, sett];
}

const tidFormat = new Intl.DateTimeFormat("nb-NO", { timeZone: "Europe/Oslo", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

function naarTekst(iso: string): string {
  const sekunder = (Date.now() - new Date(iso).getTime()) / 1000;
  if (sekunder < 60) return "nå";
  if (sekunder < 3600) return `${Math.floor(sekunder / 60)} min siden`;
  if (sekunder < 86_400) return `${Math.floor(sekunder / 3600)} t siden`;
  return tidFormat.format(new Date(iso));
}

// ---- Chat ----

type ChatRad = SamtaleRad & { valg: { type: "prosjekt" | "bruker" | "oppgave"; id: number }; ferdig?: boolean };

function chatRader(o: Samtaleoversikt): { tittel: string; rader: ChatRad[] }[] {
  return [
    { tittel: "Direktemeldinger", rader: o.direkte.map((d) => ({ ...d, valg: { type: "bruker" as const, id: d.brukerId } })) },
    { tittel: "Prosjekter", rader: o.prosjekter.map((p) => ({ ...p, valg: { type: "prosjekt" as const, id: p.eiendomId } })) },
    {
      tittel: "Oppgaver",
      // Ferdige oppgaver uten noe nytt er bare støy her. De finnes på chatsiden.
      rader: o.oppgaver.filter((t) => !t.ferdig || t.ulest > 0).map((t) => ({ ...t, valg: { type: "oppgave" as const, id: t.oppgaveId } })),
    },
  ];
}

export function ChatMeny({ ulest: start }: { ulest: number }) {
  const { apne } = useChatDokk();
  const pathname = usePathname();
  const { apen, ref, veksle, lukk } = useNedtrekk();
  const [ulest, settUlest] = useTall(start);
  const [oversikt, setOversikt] = useState<Samtaleoversikt | null>(null);
  const [feil, setFeil] = useState(false);

  const hentUlest = useCallback(async () => {
    try {
      const svar = await fetch("/api/chat/ulest", { cache: "no-store" });
      if (svar.ok) settUlest(((await svar.json()) as { ulest: number }).ulest);
    } catch {
      // Neste runde prøver igjen.
    }
  }, [settUlest]);
  useJevnlig(hentUlest, CHAT_LEST);

  useEffect(() => {
    if (!apen) return;
    let avbrutt = false;
    fetch("/api/chat/oversikt", { cache: "no-store" })
      .then((svar) => (svar.ok ? (svar.json() as Promise<Samtaleoversikt>) : Promise.reject()))
      .then((data) => {
        if (avbrutt) return;
        setOversikt(data);
        setFeil(false);
      })
      .catch(() => {
        if (!avbrutt) setFeil(true);
      });
    return () => {
      avbrutt = true;
    };
  }, [apen]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={veksle}
        aria-expanded={apen}
        aria-haspopup="true"
        aria-label={ulest > 0 ? `Chat, ${ulest} uleste` : "Chat"}
        title="Chat"
        className={`${ikonKnapp} ${ikonFarge(apen || pathname.startsWith("/admin/chat"))}`}
      >
        <MessageCircle className="w-5 h-5" aria-hidden="true" />
        <Merke antall={ulest} />
      </button>
      {apen && (
        <div className={panelKlasse}>
          <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border)]">
            <h2 className="font-semibold">Chat</h2>
            <Link href="/admin/chat" onClick={lukk} className="text-sm text-[var(--primary-text)] hover:underline">
              Åpne chatsiden
            </Link>
          </div>
          <div className="max-h-[min(32rem,70dvh)] overflow-y-auto p-2 space-y-3">
            {!oversikt ? (
              <p className="px-2 py-6 text-sm text-center text-[var(--muted)]">{feil ? "Kunne ikke hente samtalene." : "Henter…"}</p>
            ) : (
              chatRader(oversikt).map(
                (gruppe) =>
                  gruppe.rader.length > 0 && (
                    <section key={gruppe.tittel}>
                      <h3 className="px-2 pb-1 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">{gruppe.tittel}</h3>
                      <ul>
                        {gruppe.rader.map((rad) => (
                          <li key={`${rad.valg.type}-${rad.valg.id}`}>
                            <button
                              type="button"
                              onClick={() => {
                                apne(rad.valg);
                                lukk();
                              }}
                              className="w-full flex items-center gap-2 px-2 py-2 rounded-md text-left text-sm hover:bg-[var(--surface)] transition-colors"
                            >
                              <span className="min-w-0 flex-1">
                                <span className={`block truncate ${rad.ulest > 0 ? "font-semibold" : ""}`}>{rad.tittel}</span>
                                {rad.undertittel && rad.undertittel !== rad.tittel && (
                                  <span className="block truncate text-xs text-[var(--muted)]">{rad.undertittel}</span>
                                )}
                              </span>
                              {rad.sistAktivitet && <span className="shrink-0 text-xs text-[var(--muted)]">{naarTekst(rad.sistAktivitet)}</span>}
                              {rad.ulest > 0 && (
                                <span className="shrink-0 px-1.5 py-0.5 rounded-full bg-[var(--primary)] text-white text-xs font-semibold">
                                  {rad.ulest}
                                  <span className="sr-only"> uleste</span>
                                </span>
                              )}
                            </button>
                          </li>
                        ))}
                      </ul>
                    </section>
                  )
              )
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ---- Varsler ----

export function VarselBjelle({ ulest: start }: { ulest: number }) {
  const router = useRouter();
  const { apne } = useChatDokk();
  const { apen, ref, veksle, lukk } = useNedtrekk();
  const [ulest, settUlest] = useTall(start);
  const [varsler, setVarsler] = useState<VarselVisning[] | null>(null);
  const [feil, setFeil] = useState(false);

  const hent = useCallback(
    async (medListe: boolean) => {
      try {
        const svar = await fetch(`/api/varsler${medListe ? "?liste=1" : ""}`, { cache: "no-store" });
        if (!svar.ok) throw new Error();
        const data: { ulest: number; varsler?: VarselVisning[] } = await svar.json();
        settUlest(data.ulest);
        if (data.varsler) setVarsler(data.varsler);
        setFeil(false);
      } catch {
        if (medListe) setFeil(true);
      }
    },
    [settUlest]
  );
  const hentTall = useCallback(() => void hent(apen), [hent, apen]);
  useJevnlig(hentTall);

  useEffect(() => {
    if (apen) void hent(true);
  }, [apen, hent]);

  async function merkLest(id?: number) {
    setVarsler((liste) => liste?.map((v) => (id == null || v.id === id ? { ...v, lest: true } : v)) ?? null);
    try {
      const svar = await fetch("/api/varsler", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(id != null ? { id } : {}),
      });
      if (svar.ok) settUlest(((await svar.json()) as { ulest: number }).ulest);
    } catch {
      // Står som ulest til neste runde.
    }
  }

  function velg(v: VarselVisning) {
    if (!v.lest) void merkLest(v.id);
    lukk();
    if (!v.lenke) return;
    const chat = chatValgFraLenke(v.lenke);
    if (chat) apne(chat);
    else router.push(v.lenke);
  }

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={veksle}
        aria-expanded={apen}
        aria-haspopup="true"
        aria-label={ulest > 0 ? `Varsler, ${ulest} nye` : "Varsler"}
        title="Varsler"
        className={`${ikonKnapp} ${ikonFarge(apen)}`}
      >
        <Bell className="w-5 h-5" aria-hidden="true" />
        <Merke antall={ulest} />
      </button>
      {apen && (
        <div className={panelKlasse}>
          <div className="flex items-center justify-between px-4 py-3 border-b border-[var(--border)]">
            <h2 className="font-semibold">Varsler</h2>
            {ulest > 0 && (
              <button type="button" onClick={() => void merkLest()} className="flex items-center gap-1 text-sm text-[var(--primary-text)] hover:underline">
                <CheckCheck className="w-4 h-4" aria-hidden="true" />
                Merk alle som lest
              </button>
            )}
          </div>
          <div className="max-h-[min(32rem,70dvh)] overflow-y-auto">
            {!varsler ? (
              <p className="px-4 py-6 text-sm text-center text-[var(--muted)]">{feil ? "Kunne ikke hente varslene." : "Henter…"}</p>
            ) : varsler.length === 0 ? (
              <p className="px-4 py-10 text-sm text-center text-[var(--muted)]">Ingen varsler ennå.</p>
            ) : (
              <ul className="divide-y divide-[var(--border)]">
                {varsler.map((v) => (
                  <li key={v.id}>
                    <button
                      type="button"
                      onClick={() => velg(v)}
                      className={`w-full flex gap-3 px-4 py-3 text-left hover:bg-[var(--surface)] transition-colors ${v.lest ? "" : "bg-[var(--primary)]/5"}`}
                    >
                      <span aria-hidden="true" className={`mt-1.5 w-2 h-2 shrink-0 rounded-full ${v.lest ? "bg-transparent" : "bg-[var(--primary)]"}`} />
                      <span className="min-w-0 flex-1">
                        <span className={`block text-sm ${v.lest ? "" : "font-semibold"}`}>{v.tittel}</span>
                        {v.tekst && <span className="block text-sm text-[var(--muted)] line-clamp-2 break-words">{v.tekst}</span>}
                        <span className="block text-xs text-[var(--muted)] mt-0.5">
                          {naarTekst(v.opprettet)}
                          {!v.lest && <span className="sr-only">, ulest</span>}
                        </span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
