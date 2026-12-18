"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Archive, ChevronDown, ChevronUp, Folder, Forward, Inbox, MailOpen, OctagonAlert, Reply, ReplyAll, Trash2, X,
} from "lucide-react";
import { MAPPENAVN, type Mappe } from "@/lib/innboks/postkasse";
import { flyttTradAction, settUlestAction, type Resultat } from "./actions";
import { Bunnlinje, NyEpostKnapp, Topplinje } from "./Verktoy";

type Props = {
  tradId: number;
  mappe: Mappe;
  postkasseId: number;
  // E-posten svarknappene gjelder: den siste i samtalen.
  svarPaa: number;
  svarAlle: boolean;
  tilbake: string;
  nyere: string | null;
  eldre: string | null;
};

// Arket som glir opp nederst på telefon, som handlingsmenyene i Mail.
function Ark({ tittel, onLukk, children }: { tittel: string; onLukk: () => void; children: React.ReactNode }) {
  useEffect(() => {
    const lukk = (e: KeyboardEvent) => e.key === "Escape" && onLukk();
    window.addEventListener("keydown", lukk);
    return () => window.removeEventListener("keydown", lukk);
  }, [onLukk]);
  return (
    <div className="md:hidden fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label={tittel}>
      <button type="button" aria-label="Lukk" onClick={onLukk} className="absolute inset-0 bg-black/40 ark-inn-bakgrunn" />
      <div className="absolute inset-x-2 bottom-2 pb-[env(safe-area-inset-bottom)] space-y-2 ark-inn">
        <div className="rounded-2xl bg-[var(--card)] overflow-hidden divide-y divide-[var(--border)]">
          <p className="px-4 py-2.5 text-center text-xs text-[var(--muted)]">{tittel}</p>
          {children}
        </div>
        <button type="button" onClick={onLukk} className="w-full rounded-2xl bg-[var(--card)] py-3.5 text-[1.0625rem] font-semibold text-[var(--accent)]">
          Avbryt
        </button>
      </div>
    </div>
  );
}

const arkvalg = "w-full flex items-center justify-between gap-3 px-5 py-3.5 text-[1.0625rem] text-[var(--foreground)] active:bg-[var(--surface)] disabled:opacity-50";

export default function Lesehandlinger({ tradId, mappe, postkasseId, svarPaa, svarAlle, tilbake, nyere, eldre }: Props) {
  const router = useRouter();
  const [laster, setLaster] = useState(false);
  const [feil, setFeil] = useState("");
  const [ark, setArk] = useState<"flytt" | "svar" | null>(null);

  // Etter at samtalen er flyttet, går vi videre til neste, som i Mail.
  const videre = eldre ?? nyere ?? tilbake;

  async function kjor(handling: () => Promise<Resultat>, gaaVidere = true) {
    setArk(null);
    setLaster(true);
    setFeil("");
    try {
      const resultat = await handling();
      if (!resultat.ok) throw new Error(resultat.feilmelding);
      router.push(gaaVidere ? videre : tilbake);
      router.refresh();
    } catch (err) {
      setFeil(err instanceof Error && err.message ? err.message : "Noe gikk galt. Prøv igjen.");
      setLaster(false);
    }
  }

  const flytt = (til: Mappe) => kjor(() => flyttTradAction(tradId, til));
  const mappevalg = (["innboks", "arkiv", "spam", "papirkurv"] as const).filter((m) => m !== mappe);
  const MAPPEIKON = { innboks: Inbox, arkiv: Archive, spam: OctagonAlert, papirkurv: Trash2 } as const;

  const ikonknapp =
    "inline-flex items-center justify-center w-9 h-9 rounded-md text-[var(--muted)] hover:text-[var(--foreground)] hover:bg-[var(--surface)] disabled:opacity-40 disabled:pointer-events-none";
  const svarlenke = (type: string) => `/admin/epost/ny?svar=${svarPaa}&type=${type}`;

  return (
    <>
      {/* Telefon: tilbake og piler øverst. */}
      <Topplinje tilbake={tilbake} tilbakeTekst={MAPPENAVN[mappe]}>
        {nyere ? (
          <Link href={nyere} aria-label="Nyere e-post" className="p-2 text-[var(--accent)]"><ChevronUp className="w-6 h-6" /></Link>
        ) : (
          <span className="p-2 text-[var(--muted)] opacity-40"><ChevronUp className="w-6 h-6" aria-hidden="true" /></span>
        )}
        {eldre ? (
          <Link href={eldre} aria-label="Eldre e-post" className="p-2 text-[var(--accent)]"><ChevronDown className="w-6 h-6" /></Link>
        ) : (
          <span className="p-2 text-[var(--muted)] opacity-40"><ChevronDown className="w-6 h-6" aria-hidden="true" /></span>
        )}
      </Topplinje>

      {/* Større skjermer: verktøylinje øverst i lesevisningen. */}
      <div className="hidden md:flex sticky top-0 z-10 items-center gap-1 px-3 h-12 border-b border-[var(--border)] bg-[var(--card)]/95 backdrop-blur">
        {mappe === "innboks" ? (
          <button type="button" disabled={laster} onClick={() => flytt("arkiv")} className={ikonknapp} title="Arkiver" aria-label="Arkiver"><Archive className="w-[1.15rem] h-[1.15rem]" /></button>
        ) : (
          <button type="button" disabled={laster} onClick={() => flytt("innboks")} className={ikonknapp} title={mappe === "spam" ? "Ikke spam" : "Flytt til innboks"} aria-label={mappe === "spam" ? "Ikke spam" : "Flytt til innboks"}><Inbox className="w-[1.15rem] h-[1.15rem]" /></button>
        )}
        {mappe !== "papirkurv" && (
          <button type="button" disabled={laster} onClick={() => flytt("papirkurv")} className={ikonknapp} title="Papirkurv" aria-label="Flytt til papirkurv"><Trash2 className="w-[1.15rem] h-[1.15rem]" /></button>
        )}
        {mappe !== "spam" && (
          <button type="button" disabled={laster} onClick={() => flytt("spam")} className={ikonknapp} title="Spam" aria-label="Flytt til spam"><OctagonAlert className="w-[1.15rem] h-[1.15rem]" /></button>
        )}
        <button type="button" disabled={laster} onClick={() => kjor(() => settUlestAction(tradId, true), false)} className={ikonknapp} title="Merk som ulest" aria-label="Merk som ulest"><MailOpen className="w-[1.15rem] h-[1.15rem]" /></button>
        <span className="w-px h-5 bg-[var(--border)] mx-1.5" aria-hidden="true" />
        <Link href={svarlenke("svar")} className={ikonknapp} title="Svar" aria-label="Svar"><Reply className="w-[1.15rem] h-[1.15rem]" /></Link>
        {svarAlle && <Link href={svarlenke("svarAlle")} className={ikonknapp} title="Svar alle" aria-label="Svar alle"><ReplyAll className="w-[1.15rem] h-[1.15rem]" /></Link>}
        <Link href={svarlenke("videresend")} className={ikonknapp} title="Videresend" aria-label="Videresend"><Forward className="w-[1.15rem] h-[1.15rem]" /></Link>
        <span className="flex-1" />
        {nyere ? <Link href={nyere} className={ikonknapp} title="Nyere" aria-label="Nyere e-post"><ChevronUp className="w-5 h-5" /></Link> : <span className={`${ikonknapp} opacity-30`} aria-hidden="true"><ChevronUp className="w-5 h-5" /></span>}
        {eldre ? <Link href={eldre} className={ikonknapp} title="Eldre" aria-label="Eldre e-post"><ChevronDown className="w-5 h-5" /></Link> : <span className={`${ikonknapp} opacity-30`} aria-hidden="true"><ChevronDown className="w-5 h-5" /></span>}
        <Link href={tilbake} className={`${ikonknapp} lg:hidden`} title="Lukk" aria-label="Lukk"><X className="w-5 h-5" /></Link>
      </div>

      {feil && (
        <p role="alert" className="mx-4 md:mx-6 mt-3 px-3 py-2 rounded-lg text-sm bg-red-50 text-red-700 dark:bg-red-400/10 dark:text-red-300">
          {feil}
        </p>
      )}

      {/* Telefon: verktøylinje nederst. */}
      <Bunnlinje>
        <button
          type="button"
          disabled={laster}
          onClick={() => flytt(mappe === "papirkurv" ? "innboks" : "papirkurv")}
          aria-label={mappe === "papirkurv" ? "Flytt til innboks" : "Flytt til papirkurv"}
          className="w-11 h-11 inline-flex items-center justify-center text-[var(--accent)] disabled:opacity-40"
        >
          {mappe === "papirkurv" ? <Inbox className="w-[1.4rem] h-[1.4rem]" /> : <Trash2 className="w-[1.4rem] h-[1.4rem]" />}
        </button>
        <button type="button" disabled={laster} onClick={() => setArk("flytt")} aria-label="Flytt" className="w-11 h-11 inline-flex items-center justify-center text-[var(--accent)] disabled:opacity-40">
          <Folder className="w-[1.4rem] h-[1.4rem]" />
        </button>
        <button type="button" disabled={laster} onClick={() => setArk("svar")} aria-label="Svar og mer" className="w-11 h-11 inline-flex items-center justify-center text-[var(--accent)] disabled:opacity-40">
          <Reply className="w-[1.4rem] h-[1.4rem]" />
        </button>
        <NyEpostKnapp postkasseId={postkasseId} />
      </Bunnlinje>

      {ark === "flytt" && (
        <Ark tittel="Flytt samtalen til" onLukk={() => setArk(null)}>
          {mappevalg.map((m) => {
            const Ikon = MAPPEIKON[m];
            return (
              <button key={m} type="button" disabled={laster} onClick={() => flytt(m)} className={arkvalg}>
                {MAPPENAVN[m]}
                <Ikon className="w-5 h-5 text-[var(--accent)]" aria-hidden="true" />
              </button>
            );
          })}
        </Ark>
      )}
      {ark === "svar" && (
        <Ark tittel="Svar på e-posten" onLukk={() => setArk(null)}>
          <Link href={svarlenke("svar")} className={arkvalg} onClick={() => setArk(null)}>Svar <Reply className="w-5 h-5 text-[var(--accent)]" aria-hidden="true" /></Link>
          {svarAlle && <Link href={svarlenke("svarAlle")} className={arkvalg} onClick={() => setArk(null)}>Svar alle <ReplyAll className="w-5 h-5 text-[var(--accent)]" aria-hidden="true" /></Link>}
          <Link href={svarlenke("videresend")} className={arkvalg} onClick={() => setArk(null)}>Videresend <Forward className="w-5 h-5 text-[var(--accent)]" aria-hidden="true" /></Link>
          <button type="button" disabled={laster} onClick={() => kjor(() => settUlestAction(tradId, true), false)} className={arkvalg}>
            Merk som ulest <MailOpen className="w-5 h-5 text-[var(--accent)]" aria-hidden="true" />
          </button>
          {mappe === "innboks" && (
            <button type="button" disabled={laster} onClick={() => flytt("arkiv")} className={arkvalg}>
              Arkiver <Archive className="w-5 h-5 text-[var(--accent)]" aria-hidden="true" />
            </button>
          )}
        </Ark>
      )}
    </>
  );
}
