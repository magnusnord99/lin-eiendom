"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { signOut } from "next-auth/react";
import { usePathname } from "next/navigation";
import { ExternalLink, LogOut, Menu, Settings, UserRound, X } from "lucide-react";
import TemaKnapp from "@/components/TemaKnapp";
import { CHAT_LEST } from "@/components/admin/chatHendelser";
import { INNSTILLINGER_SIDER } from "@/components/admin/InnstillingerFaner";
import { medgaatt, useNaa } from "@/components/admin/useNaa";

const LENKER = [
  { href: "/admin/boliger", navn: "Boliger" },
  { href: "/admin/kandidater", navn: "Kandidater" },
  { href: "/admin/oppgaver", navn: "Oppgaver" },
  { href: "/admin/okonomi", navn: "Økonomi" },
  { href: "/admin/kalender", navn: "Kalender" },
  { href: "/admin/chat", navn: "Chat" },
  { href: "/admin/epost", navn: "E-post" },
  { href: "/admin/henvendelser", navn: "Henvendelser" },
] as const;

const mobilRad = "flex items-center gap-3 px-3 py-3 rounded-md text-base transition-colors";
const mobilFarge = (aktiv: boolean) => (aktiv ? "bg-white/20 font-semibold" : "hover:bg-white/10");

const ikonKlasse = "p-2 rounded-md transition-colors";
const ikonFarge = (aktiv: boolean) => (aktiv ? "bg-white/20 text-white" : "text-white/70 hover:text-white hover:bg-white/10");

// Hvor ofte merket ved «Chat» ser etter nye meldinger.
const CHAT_OPPDATERING_MS = 30_000;

// Starter på tallet fra tjeneren og holder seg oppdatert mens siden står åpen.
function useUlestChat(start: number): number {
  const [hentet, setHentet] = useState<{ fra: number; ulest: number } | null>(null);

  useEffect(() => {
    let avbrutt = false;
    async function hent() {
      if (document.visibilityState !== "visible") return;
      try {
        const svar = await fetch("/api/chat/ulest", { cache: "no-store" });
        if (!svar.ok || avbrutt) return;
        const data: { ulest: number } = await svar.json();
        setHentet({ fra: start, ulest: data.ulest });
      } catch {
        // Merket er ikke viktig nok til å vise feil. Neste runde prøver igjen.
      }
    }
    const timer = setInterval(hent, CHAT_OPPDATERING_MS);
    document.addEventListener("visibilitychange", hent);
    window.addEventListener(CHAT_LEST, hent);
    return () => {
      avbrutt = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", hent);
      window.removeEventListener(CHAT_LEST, hent);
    };
  }, [start]);

  // Et nytt tall fra tjeneren (ved navigering) er ferskere enn det som ble hentet før.
  return hentet && hentet.fra === start ? hentet.ulest : start;
}

// Knappen til timeføringen. Er brukeren klokket inn, viser den tiden som har gått.
function TimerKnapp({ aktiv, klokketInnSiden }: { aktiv: boolean; klokketInnSiden: string | null }) {
  const naa = useNaa();
  const sekunder = klokketInnSiden && naa != null ? naa - Math.floor(new Date(klokketInnSiden).getTime() / 1000) : null;
  return (
    <Link
      href="/admin/timer"
      className={`flex items-center gap-2 px-3 py-2 lg:py-1.5 rounded text-sm font-semibold whitespace-nowrap transition-colors ${
        aktiv ? "bg-white text-[var(--primary)]" : "bg-white/15 hover:bg-white/25"
      }`}
    >
      {klokketInnSiden ? (
        <>
          <span aria-hidden className="w-2 h-2 rounded-full bg-green-400 animate-pulse" />
          <span className="sr-only">Klokket inn, </span>
          <span className="tabular-nums">{sekunder == null ? "Klokket inn" : medgaatt(sekunder)}</span>
        </>
      ) : (
        "+ Før timer"
      )}
    </Link>
  );
}

export default function AdminNavbar({
  brukerNavn,
  ulestEpost = 0,
  ulestChat: ulestChatStart = 0,
  klokketInnSiden = null,
}: {
  brukerNavn: string;
  ulestEpost?: number;
  ulestChat?: number;
  // Tidspunktet brukeren klokket inn, når klokken går.
  klokketInnSiden?: string | null;
}) {
  const pathname = usePathname();
  const ulestChat = useUlestChat(ulestChatStart);
  const merker: Record<string, number> = { "/admin/epost": ulestEpost, "/admin/chat": ulestChat };
  const iInnstillinger = INNSTILLINGER_SIDER.some((side) => pathname.startsWith(side.href));
  const iProfil = pathname.startsWith("/admin/profil");
  // Mobilmenyen: lukkes når man går til en annen side og med Escape.
  const [apenPaa, setApenPaa] = useState<string | null>(null);
  const apen = apenPaa === pathname;
  useEffect(() => {
    if (!apen) return;
    const lukk = (e: KeyboardEvent) => {
      if (e.key === "Escape") setApenPaa(null);
    };
    window.addEventListener("keydown", lukk);
    return () => window.removeEventListener("keydown", lukk);
  }, [apen]);

  return (
    <header className="bg-[var(--primary)] text-white sticky top-0 z-30 lg:static">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between gap-3 h-14">
          <div className="flex items-center gap-3 lg:gap-4 min-w-0 flex-1">
            {/* Logoen er veien til dashbordet. */}
            <Link
              href="/admin"
              aria-label="Dashboard"
              title="Dashboard"
              aria-current={pathname === "/admin" ? "page" : undefined}
              className={`flex items-center gap-2 shrink-0 rounded-md p-1 -m-1 transition-colors ${pathname === "/admin" ? "bg-white/20" : "hover:bg-white/10"}`}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/logo" alt="" width={32} height={32} className="w-8 h-8 rounded-md object-contain" />
              <span className="font-semibold text-sm whitespace-nowrap hidden xl:block pr-1">Yappuccino</span>
            </Link>
            <TimerKnapp aktiv={pathname.startsWith("/admin/timer")} klokketInnSiden={klokketInnSiden} />
            <nav aria-label="Hovedmeny" className="hidden lg:flex items-center gap-1 overflow-x-auto whitespace-nowrap [scrollbar-width:none]">
              {LENKER.map((lenke) => (
                <Link
                  key={lenke.href}
                  href={lenke.href}
                  className={`px-3 py-1.5 rounded text-sm transition-colors ${
                    pathname.startsWith(lenke.href) ? "bg-white/20" : "hover:bg-white/10"
                  }`}
                >
                  {lenke.navn}
                  {merker[lenke.href] > 0 && (
                    <span className="ml-1.5 px-1.5 py-0.5 rounded-full bg-white text-[var(--primary)] text-xs font-semibold">
                      {merker[lenke.href]}
                    </span>
                  )}
                </Link>
              ))}
            </nav>
          </div>
          <button
            type="button"
            onClick={() => setApenPaa(apen ? null : pathname)}
            aria-expanded={apen}
            aria-controls="admin-mobilmeny"
            className="lg:hidden shrink-0 flex items-center gap-2 rounded-md pl-3 pr-2.5 py-2 text-sm font-medium hover:bg-white/10 transition-colors"
          >
            <span className="relative">
              Meny
              {!apen && ulestEpost + ulestChat > 0 && <span aria-hidden="true" className="absolute -top-1 -right-2 w-2 h-2 rounded-full bg-white" />}
            </span>
            {apen ? <X className="w-5 h-5" aria-hidden="true" /> : <Menu className="w-5 h-5" aria-hidden="true" />}
          </button>
          <div className="hidden lg:flex items-center gap-1 shrink-0">
            <Link href="/" target="_blank" aria-label="Se nettsiden" title="Se nettsiden" className={`${ikonKlasse} ${ikonFarge(false)}`}>
              <ExternalLink className="w-5 h-5" aria-hidden="true" />
            </Link>
            <TemaKnapp className={ikonFarge(false)} />
            <Link
              href="/admin/innstillinger"
              aria-label="Innstillinger"
              title="Innstillinger, brukere, ønsker og Claude"
              aria-current={iInnstillinger ? "page" : undefined}
              className={`${ikonKlasse} ${ikonFarge(iInnstillinger)}`}
            >
              <Settings className="w-5 h-5" aria-hidden="true" />
            </Link>
            <Link
              href="/admin/profil"
              aria-label={`Min profil, ${brukerNavn}`}
              title="Min profil"
              aria-current={iProfil ? "page" : undefined}
              className={`flex items-center gap-2 rounded-md px-2 py-1.5 text-sm transition-colors ${ikonFarge(iProfil)}`}
            >
              <UserRound className="w-5 h-5 shrink-0" aria-hidden="true" />
              <span className="hidden md:block max-w-[10rem] truncate text-white/90">{brukerNavn}</span>
            </Link>
            <button
              type="button"
              onClick={() => signOut({ callbackUrl: "/admin/innlogging" })}
              aria-label="Logg ut"
              title="Logg ut"
              className={`${ikonKlasse} ${ikonFarge(false)}`}
            >
              <LogOut className="w-5 h-5" aria-hidden="true" />
            </button>
          </div>
        </div>
        {apen && (
          <nav
            id="admin-mobilmeny"
            aria-label="Hovedmeny"
            className="lg:hidden border-t border-white/15 py-3 max-h-[calc(100dvh-3.5rem)] overflow-y-auto"
          >
            <ul className="grid grid-cols-2 gap-1">
              {LENKER.map((lenke) => {
                const aktiv = pathname.startsWith(lenke.href);
                return (
                  <li key={lenke.href}>
                    <Link href={lenke.href} aria-current={aktiv ? "page" : undefined} className={`${mobilRad} ${mobilFarge(aktiv)}`}>
                      {lenke.navn}
                      {merker[lenke.href] > 0 && (
                        <span className="px-1.5 py-0.5 rounded-full bg-white text-[var(--primary)] text-xs font-semibold">
                          {merker[lenke.href]}
                          <span className="sr-only"> uleste</span>
                        </span>
                      )}
                    </Link>
                  </li>
                );
              })}
            </ul>
            <ul className="mt-3 pt-3 border-t border-white/15 space-y-1">
              <li>
                <Link href="/admin/profil" aria-current={iProfil ? "page" : undefined} className={`${mobilRad} ${mobilFarge(iProfil)}`}>
                  <UserRound className="w-5 h-5 shrink-0" aria-hidden="true" />
                  <span className="min-w-0 truncate">Min profil, {brukerNavn}</span>
                </Link>
              </li>
              <li>
                <Link href="/admin/innstillinger" aria-current={iInnstillinger ? "page" : undefined} className={`${mobilRad} ${mobilFarge(iInnstillinger)}`}>
                  <Settings className="w-5 h-5 shrink-0" aria-hidden="true" />
                  Innstillinger
                </Link>
              </li>
              <li>
                <Link href="/" target="_blank" className={`${mobilRad} ${mobilFarge(false)}`}>
                  <ExternalLink className="w-5 h-5 shrink-0" aria-hidden="true" />
                  Se nettsiden
                </Link>
              </li>
              <li className="flex items-center justify-between gap-2">
                <button type="button" onClick={() => signOut({ callbackUrl: "/admin/innlogging" })} className={`${mobilRad} ${mobilFarge(false)} flex-1 text-left`}>
                  <LogOut className="w-5 h-5 shrink-0" aria-hidden="true" />
                  Logg ut
                </button>
                <TemaKnapp className="p-3 hover:bg-white/10" />
              </li>
            </ul>
          </nav>
        )}
      </div>
    </header>
  );
}
