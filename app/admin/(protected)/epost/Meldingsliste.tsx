"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Archive, ChevronLeft, ChevronRight, Inbox, Mail, MailOpen, Paperclip, Search, Trash2, X } from "lucide-react";
import { MAPPENAVN, type Mappe } from "@/lib/innboks/postkasse";
import { flyttTradAction, settUlestAction, type Resultat } from "./actions";
import { Bunnlinje, NyEpostKnapp, Topplinje } from "./Verktoy";

export type ListeTrad = {
  id: number;
  emne: string;
  sisteFra: string;
  utdrag: string;
  ulest: boolean;
  antall: number;
  harVedlegg: boolean;
  tid: string;
  mappe: Mappe;
};

type Sveip = { handling: () => Promise<Resultat>; tekst: string; farge: string; Ikon: typeof Archive; fjerner: boolean };

// Hva et sveip mot venstre gjør i hver mappe. Mot høyre merkes samtalen som lest eller ulest.
function venstresveip(t: ListeTrad): Sveip {
  if (t.mappe === "innboks") return { handling: () => flyttTradAction(t.id, "arkiv"), tekst: "Arkiver", farge: "#8E6BD9", Ikon: Archive, fjerner: true };
  if (t.mappe === "papirkurv" || t.mappe === "spam") return { handling: () => flyttTradAction(t.id, "innboks"), tekst: "Innboks", farge: "#3B82F6", Ikon: Inbox, fjerner: true };
  return { handling: () => flyttTradAction(t.id, "papirkurv"), tekst: "Papirkurv", farge: "#E5484D", Ikon: Trash2, fjerner: true };
}

const TERSKEL = 72;

function Rad({
  t,
  valgt,
  tillegg,
  onHandling,
}: {
  t: ListeTrad;
  valgt: boolean;
  tillegg: string;
  onHandling: (t: ListeTrad, sveip: Sveip) => void;
}) {
  const [dx, setDx] = useState(0);
  const [slipper, setSlipper] = useState(false);
  const start = useRef<{ x: number; y: number; retning: "x" | "y" | null; bredde: number } | null>(null);
  const flyttet = useRef(false);

  const venstre = venstresveip(t);
  const hoyre: Sveip = {
    handling: () => settUlestAction(t.id, !t.ulest),
    tekst: t.ulest ? "Lest" : "Ulest",
    farge: "#3B82F6",
    Ikon: t.ulest ? MailOpen : Mail,
    fjerner: false,
  };

  function ned(e: React.PointerEvent) {
    if (e.pointerType === "mouse") return;
    start.current = { x: e.clientX, y: e.clientY, retning: null, bredde: (e.currentTarget as HTMLElement).offsetWidth };
    flyttet.current = false;
    setSlipper(false);
  }
  function flytt(e: React.PointerEvent) {
    const s = start.current;
    if (!s) return;
    const x = e.clientX - s.x;
    const y = e.clientY - s.y;
    if (s.retning == null) {
      if (Math.abs(x) > 10 && Math.abs(x) > Math.abs(y) * 1.2) {
        s.retning = "x";
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      } else if (Math.abs(y) > 10) {
        s.retning = "y";
      }
    }
    if (s.retning === "x") {
      flyttet.current = true;
      // Litt motstand forbi halve bredden.
      const grense = s.bredde * 0.6;
      setDx(Math.abs(x) > grense ? Math.sign(x) * (grense + (Math.abs(x) - grense) * 0.3) : x);
    }
  }
  function opp() {
    const s = start.current;
    start.current = null;
    if (!s || s.retning !== "x") return;
    setSlipper(true);
    if (dx <= -TERSKEL) {
      if (venstre.fjerner) setDx(-s.bredde);
      onHandling(t, venstre);
      if (!venstre.fjerner) setDx(0);
    } else if (dx >= TERSKEL) {
      setDx(0);
      onHandling(t, hoyre);
    } else {
      setDx(0);
    }
  }

  const bakgrunn = dx < 0 ? venstre : dx > 0 ? hoyre : null;
  const naadd = Math.abs(dx) >= TERSKEL;

  return (
    <li className="relative overflow-hidden bg-[var(--card)]">
      {bakgrunn && (
        <div
          aria-hidden="true"
          className={`absolute inset-0 flex items-center ${dx < 0 ? "justify-end pr-6" : "justify-start pl-6"} text-white text-sm font-semibold`}
          style={{ background: bakgrunn.farge, opacity: naadd ? 1 : 0.75 }}
        >
          <span className="flex flex-col items-center gap-0.5">
            <bakgrunn.Ikon className="w-5 h-5" />
            {bakgrunn.tekst}
          </span>
        </div>
      )}
      <Link
        href={`/admin/epost/${t.id}${tillegg}`}
        draggable={false}
        onPointerDown={ned}
        onPointerMove={flytt}
        onPointerUp={opp}
        onPointerCancel={opp}
        onClick={(e) => {
          if (flyttet.current) {
            e.preventDefault();
            flyttet.current = false;
          }
        }}
        aria-current={valgt ? "page" : undefined}
        style={{ transform: dx ? `translateX(${dx}px)` : undefined, transition: slipper ? "transform 220ms ease-out" : undefined, touchAction: "pan-y" }}
        className={`group relative flex pl-7 pr-3 md:pl-6 select-none [-webkit-touch-callout:none] ${
          valgt ? "md:bg-[var(--accent)] md:text-white" : "bg-[var(--card)] active:bg-[var(--surface)] md:hover:bg-[var(--surface)]"
        }`}
      >
        {t.ulest && (
          <span
            className={`absolute left-2.5 md:left-2 top-[1.15rem] w-2.5 h-2.5 rounded-full ${valgt ? "bg-[var(--accent)] md:bg-white" : "bg-[var(--accent)]"}`}
            aria-label="Ulest"
          />
        )}
        <div className={`flex-1 min-w-0 py-2.5 border-b ${valgt ? "border-[var(--border)] md:border-transparent" : "border-[var(--border)]"}`}>
          <div className="flex items-baseline gap-2">
            <span className={`flex-1 min-w-0 truncate text-[1.0625rem] md:text-[0.95rem] ${t.ulest ? "font-bold" : "font-semibold"}`}>
              {t.sisteFra}
              {t.antall > 1 && <span className={`ml-1.5 text-xs font-normal ${valgt ? "md:text-white/80" : "text-[var(--muted)]"}`}>{t.antall}</span>}
            </span>
            <span className={`flex items-center gap-1 shrink-0 text-sm md:text-xs whitespace-nowrap ${valgt ? "text-[var(--muted)] md:text-white/85" : "text-[var(--muted)]"}`}>
              {t.harVedlegg && <Paperclip className="w-3.5 h-3.5" aria-label="Har vedlegg" />}
              {t.tid}
              <ChevronRight className="w-4 h-4 opacity-50 md:hidden" aria-hidden="true" />
            </span>
          </div>
          <p className={`truncate text-[0.95rem] md:text-sm ${t.ulest ? "font-semibold" : ""}`}>{t.emne}</p>
          <p className={`text-[0.95rem] md:text-sm leading-snug line-clamp-2 break-words ${valgt ? "text-[var(--muted)] md:text-white/85" : "text-[var(--muted)]"}`}>
            {t.utdrag || "Ingen forhåndsvisning"}
          </p>
        </div>
      </Link>
    </li>
  );
}

export default function Meldingsliste({
  postkasse,
  mappe,
  sok,
  trader,
  totalt,
  flere,
  valgtTradId,
  ulest,
  tillegg = "",
}: {
  postkasse: { id: number; navn: string; adresse: string };
  mappe: Mappe;
  sok: string;
  trader: ListeTrad[];
  totalt: number;
  // Lenken som viser flere samtaler, når det finnes flere.
  flere: string | null;
  valgtTradId: number | null;
  ulest: number;
  tillegg?: string;
}) {
  const router = useRouter();
  const [fjernet, setFjernet] = useState<Set<number>>(new Set());
  const [feil, setFeil] = useState("");
  const [sokeord, setSokeord] = useState(sok);
  useEffect(() => setSokeord(sok), [sok]);
  // Det som er skjult i påvente av svar fra serveren, tas tilbake når listen er oppdatert.
  useEffect(() => setFjernet(new Set()), [trader]);

  async function handling(t: ListeTrad, sveip: Sveip) {
    setFeil("");
    if (sveip.fjerner) setFjernet((f) => new Set(f).add(t.id));
    try {
      const svar = await sveip.handling();
      if (!svar.ok) throw new Error(svar.feilmelding);
    } catch (err) {
      setFjernet((f) => {
        const ny = new Set(f);
        ny.delete(t.id);
        return ny;
      });
      setFeil(err instanceof Error && err.message ? err.message : "Noe gikk galt. Prøv igjen.");
    }
    router.refresh();
  }

  const tittel = sok ? "Søk" : MAPPENAVN[mappe];
  const synlige = trader.filter((t) => !fjernet.has(t.id));
  const grunnlenke = `/admin/epost?postkasse=${postkasse.id}&mappe=${mappe}`;

  return (
    <div className="min-h-full" data-liste={`${postkasse.id}:${mappe}:${sok}`}>
      <Topplinje tilbake={`/admin/epost/mapper?postkasse=${postkasse.id}`} tilbakeTekst="Postkasser" />

      <div className="md:sticky md:top-0 md:z-10 bg-[var(--card)] md:bg-[var(--card)]/95 md:backdrop-blur px-4 md:px-4 pt-2 md:pt-3 pb-2 md:border-b md:border-[var(--border)]">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <Link href={`/admin/epost/mapper?postkasse=${postkasse.id}`} className="hidden md:inline-flex lg:hidden items-center -ml-1 mb-1 text-sm text-[var(--accent)]">
              <ChevronLeft className="w-4 h-4" aria-hidden="true" /> Postkasser
            </Link>
            <h1 className="text-[2rem] md:text-lg leading-tight font-bold text-[var(--foreground)] truncate">{tittel}</h1>
            <p className="text-sm md:text-xs text-[var(--muted)] truncate">
              {postkasse.navn} · {sok ? `${totalt} treff i alle mapper` : `${totalt} ${totalt === 1 ? "samtale" : "samtaler"}`}
            </p>
          </div>
          <NyEpostKnapp postkasseId={postkasse.id} className="hidden md:inline-flex -mr-2 -mt-1" />
        </div>
        <form action="/admin/epost" role="search" className="mt-3 md:mt-2 relative">
          <input type="hidden" name="postkasse" value={postkasse.id} />
          <input type="hidden" name="mappe" value={mappe} />
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--muted)] pointer-events-none" aria-hidden="true" />
          <input
            type="search"
            name="sok"
            value={sokeord}
            onChange={(e) => setSokeord(e.target.value)}
            placeholder="Søk"
            aria-label={`Søk i ${postkasse.navn}`}
            enterKeyHint="search"
            maxLength={100}
            className="w-full h-9 md:h-8 pl-8 pr-8 rounded-lg bg-[var(--surface)] md:bg-[var(--border)]/45 text-[1rem] md:text-sm text-[var(--foreground)] placeholder:text-[var(--muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)] [&::-webkit-search-cancel-button]:hidden"
          />
          {sok && (
            <Link href={grunnlenke} aria-label="Avslutt søk" className="absolute right-2 top-1/2 -translate-y-1/2 p-0.5 rounded-full bg-[var(--muted)]/40 text-[var(--card)]">
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </Link>
          )}
        </form>
      </div>

      {feil && (
        <p role="alert" className="mx-4 my-2 px-3 py-2 rounded-lg text-sm bg-red-50 text-red-700 dark:bg-red-400/10 dark:text-red-300">
          {feil}
        </p>
      )}

      {synlige.length === 0 ? (
        <p className="px-6 py-16 text-center text-[var(--muted)]">
          {sok ? `Ingen treff på «${sok}».` : mappe === "innboks" ? "Ingen e-post" : `Ingenting i ${MAPPENAVN[mappe].toLowerCase()}`}
        </p>
      ) : (
        <ul className="border-t border-[var(--border)] md:border-t-0">
          {synlige.map((t) => (
            <Rad key={t.id} t={t} valgt={t.id === valgtTradId} tillegg={tillegg} onHandling={handling} />
          ))}
        </ul>
      )}

      {flere && (
        <div className="px-4 py-4 text-center">
          <Link href={flere} scroll={false} className="text-sm font-semibold text-[var(--accent)] hover:underline">
            Vis flere ({totalt - trader.length} til)
          </Link>
        </div>
      )}

      <Bunnlinje>
        <span className="w-11" />
        <span className="text-xs text-[var(--muted)] text-center truncate">
          {sok ? `${totalt} treff` : ulest > 0 ? `${ulest} ${ulest === 1 ? "ulest" : "uleste"}` : "Ingen uleste"}
        </span>
        <NyEpostKnapp postkasseId={postkasse.id} />
      </Bunnlinje>
    </div>
  );
}
