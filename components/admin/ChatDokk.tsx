"use client";

import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import { ExternalLink, Maximize2, Minus, X } from "lucide-react";
import { apneChatvinduAction, type ApnetChatvindu } from "@/app/admin/(protected)/chat/actions";
import type { ChatValg } from "@/lib/chat";
import ChatPanel from "./ChatPanel";

// Chatvinduer som legger seg nederst på skjermen, som i Messenger. De ligger over alle
// sidene i admin og står igjen når man går til en annen side eller laster siden på nytt.

type Vindu = ChatValg & { minimert: boolean };

type ChatDokkKontekst = { apne: (valg: ChatValg) => void };

const Kontekst = createContext<ChatDokkKontekst | null>(null);

const LAGRING = "chat-vinduer";
// Flere enn dette tar for mye av skjermen. Det eldste lukkes.
const MAKS_VINDUER = 3;
const TYPER: readonly ChatValg["type"][] = ["prosjekt", "bruker", "oppgave"];

const sammeSamtale = (a: ChatValg, b: ChatValg) => a.type === b.type && a.id === b.id;

// Leser /admin/chat?oppgave=12 og liknende. Null for andre lenker.
export function chatValgFraLenke(href: string): ChatValg | null {
  let url: URL;
  try {
    url = new URL(href, "http://x");
  } catch {
    return null;
  }
  if (url.pathname !== "/admin/chat") return null;
  for (const type of TYPER) {
    const id = Number(url.searchParams.get(type));
    if (Number.isInteger(id) && id > 0) return { type, id };
  }
  return null;
}

function lesLagrede(): Vindu[] {
  try {
    const data: unknown = JSON.parse(localStorage.getItem(LAGRING) ?? "[]");
    if (!Array.isArray(data)) return [];
    return data
      .filter((v): v is Vindu => v && TYPER.includes(v.type) && Number.isInteger(v.id) && v.id > 0)
      .map((v) => ({ type: v.type, id: v.id, minimert: v.minimert === true }))
      .slice(-MAKS_VINDUER);
  } catch {
    return [];
  }
}

// Åpner en samtale i et chatvindu. Utenfor admin (uten dokken) går den til chatsiden.
export function useChatDokk(): ChatDokkKontekst {
  return (
    useContext(Kontekst) ?? {
      apne: (valg) => {
        window.location.href = `/admin/chat?${valg.type}=${valg.id}`;
      },
    }
  );
}

export default function ChatDokk({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [vinduer, setVinduer] = useState<Vindu[]>([]);
  const [lastet, setLastet] = useState(false);

  // Vinduene huskes mellom sidene. Leses etter første tegning, så tjener og nettleser er enige.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage finnes bare i nettleseren
    setVinduer(lesLagrede());
    setLastet(true);
  }, []);

  useEffect(() => {
    if (!lastet) return;
    try {
      localStorage.setItem(LAGRING, JSON.stringify(vinduer));
    } catch {
      // Privat modus o.l. Vinduene blir bare ikke husket.
    }
  }, [vinduer, lastet]);

  const apne = useCallback((valg: ChatValg) => {
    setVinduer((forrige) => {
      const uten = forrige.filter((v) => !sammeSamtale(v, valg));
      return [...uten, { type: valg.type, id: valg.id, minimert: false }].slice(-MAKS_VINDUER);
    });
  }, []);

  const lukk = useCallback((valg: ChatValg) => setVinduer((forrige) => forrige.filter((v) => !sammeSamtale(v, valg))), []);
  const veksleMinimert = useCallback(
    (valg: ChatValg) => setVinduer((forrige) => forrige.map((v) => (sammeSamtale(v, valg) ? { ...v, minimert: !v.minimert } : v))),
    []
  );

  // Lenker til en samtale (/admin/chat?prosjekt=1) åpner et chatvindu i stedet for å
  // bytte side. På selve chatsiden, og med Ctrl/Cmd-klikk, virker de som vanlige lenker.
  useEffect(() => {
    if (pathname.startsWith("/admin/chat")) return;
    function klikk(e: MouseEvent) {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const lenke = (e.target as Element | null)?.closest?.("a[href]");
      if (!(lenke instanceof HTMLAnchorElement) || lenke.target === "_blank") return;
      if (lenke.origin !== window.location.origin) return;
      const valg = chatValgFraLenke(lenke.href);
      if (!valg) return;
      e.preventDefault();
      apne(valg);
    }
    document.addEventListener("click", klikk, true);
    return () => document.removeEventListener("click", klikk, true);
  }, [pathname, apne]);

  const kontekst = useMemo(() => ({ apne }), [apne]);
  // Chatsiden viser samtalen i full størrelse; der trengs ikke vinduene.
  const vis = !pathname.startsWith("/admin/chat");

  return (
    <Kontekst.Provider value={kontekst}>
      {children}
      {vis && vinduer.length > 0 && (
        <div
          aria-label="Chatvinduer"
          role="region"
          className="fixed z-50 bottom-0 inset-x-0 sm:inset-x-auto sm:right-20 flex flex-col sm:flex-row-reverse items-stretch sm:items-end gap-0 sm:gap-3 pointer-events-none print:hidden"
        >
          {vinduer
            .slice()
            .reverse()
            .map((v, i) => (
              <ChatVindu
                key={`${v.type}-${v.id}`}
                valg={v}
                minimert={v.minimert}
                // På telefon er det bare plass til det nyeste vinduet.
                skjulPaaMobil={i > 0}
                onLukk={() => lukk(v)}
                onVeksle={() => veksleMinimert(v)}
              />
            ))}
        </div>
      )}
    </Kontekst.Provider>
  );
}

type Tilstand = (ApnetChatvindu & { valg: ChatValg }) | { ok: false; feilmelding: string; valg: ChatValg };

function ChatVindu({
  valg,
  minimert,
  skjulPaaMobil,
  onLukk,
  onVeksle,
}: {
  valg: ChatValg;
  minimert: boolean;
  skjulPaaMobil: boolean;
  onLukk: () => void;
  onVeksle: () => void;
}) {
  const [tilstand, setTilstand] = useState<Tilstand | null>(null);
  // Hentes på nytt hver gang vinduet foldes ut, så meldingene er ferske.
  const [runde, setRunde] = useState(0);

  useEffect(() => {
    if (minimert) return;
    let avbrutt = false;
    apneChatvinduAction(valg)
      .catch(() => ({ ok: false as const, feilmelding: "Kunne ikke hente meldingene." }))
      .then((svar) => {
        if (!avbrutt) setTilstand({ ...svar, valg });
      });
    return () => {
      avbrutt = true;
    };
    // valg er fast for vinduet (key), så bare type og id trengs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valg.type, valg.id, minimert, runde]);

  const topp = tilstand?.ok ? tilstand.topp : null;
  const fullside = `/admin/chat?${valg.type}=${valg.id}`;
  const knapp = "p-1.5 rounded-md text-white/80 hover:text-white hover:bg-white/15 transition-colors";

  return (
    <section
      aria-label={topp ? `Chat: ${topp.tittel}` : "Chat"}
      className={`pointer-events-auto bg-[var(--card)] border border-[var(--border)] shadow-2xl overflow-hidden flex flex-col sm:rounded-t-xl sm:w-[22rem] ${
        minimert ? "sm:w-64" : ""
      } ${skjulPaaMobil ? "hidden sm:flex" : "rounded-t-xl"}`}
    >
      <header className="flex items-center gap-1 bg-[var(--primary)] text-white pl-3 pr-1 py-1.5">
        <button type="button" onClick={onVeksle} className="min-w-0 flex-1 text-left py-0.5" aria-expanded={!minimert} title={minimert ? "Vis" : "Minimer"}>
          <span className="block text-sm font-semibold truncate">{topp?.tittel ?? (tilstand && !tilstand.ok ? "Chat" : "Henter…")}</span>
          {topp && !minimert && <span className="block text-xs text-white/70 truncate">{topp.undertittel}</span>}
        </button>
        {topp?.lenke && !minimert && (
          <Link href={topp.lenke.href} className={knapp} aria-label={topp.lenke.tekst} title={topp.lenke.tekst}>
            <ExternalLink className="w-4 h-4" aria-hidden="true" />
          </Link>
        )}
        {!minimert && (
          <Link href={fullside} className={`${knapp} hidden sm:block`} aria-label="Åpne i full side" title="Åpne i full side">
            <Maximize2 className="w-4 h-4" aria-hidden="true" />
          </Link>
        )}
        <button type="button" onClick={onVeksle} className={knapp} aria-label={minimert ? "Vis" : "Minimer"} title={minimert ? "Vis" : "Minimer"}>
          <Minus className="w-4 h-4" aria-hidden="true" />
        </button>
        <button type="button" onClick={onLukk} className={knapp} aria-label="Lukk" title="Lukk">
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      </header>

      {!minimert &&
        (!tilstand ? (
          <p className="px-4 py-10 text-sm text-[var(--muted)] text-center">Henter meldinger…</p>
        ) : !tilstand.ok ? (
          <div className="px-4 py-8 text-sm text-center space-y-2">
            <p role="alert" className="text-red-600 dark:text-red-400">{tilstand.feilmelding}</p>
            <button type="button" onClick={() => setRunde((r) => r + 1)} className="text-[var(--primary-text)] hover:underline">
              Prøv igjen
            </button>
          </div>
        ) : (
          <ChatPanel
            key={tilstand.samtaleId}
            samtaleId={tilstand.samtaleId}
            brukerId={tilstand.brukerId}
            start={tilstand.meldinger}
            harEldre={tilstand.harEldre}
            tomTekst="Ingen meldinger ennå. Skriv den første."
            hoyde="h-[60dvh] sm:h-[24rem]"
          />
        ))}
    </section>
  );
}
