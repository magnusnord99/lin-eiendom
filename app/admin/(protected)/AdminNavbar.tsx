"use client";

import Link from "next/link";
import { signOut } from "next-auth/react";
import { usePathname } from "next/navigation";
import { ExternalLink, LogOut, Settings, UserRound } from "lucide-react";
import TemaKnapp from "@/components/TemaKnapp";
import { INNSTILLINGER_SIDER } from "@/components/admin/InnstillingerFaner";

const LENKER = [
  { href: "/admin/boliger", navn: "Boliger" },
  { href: "/admin/kandidater", navn: "Kandidater" },
  { href: "/admin/oppgaver", navn: "Oppgaver" },
  { href: "/admin/okonomi", navn: "Økonomi" },
  { href: "/admin/kalender", navn: "Kalender" },
  { href: "/admin/epost", navn: "E-post" },
  { href: "/admin/henvendelser", navn: "Henvendelser" },
] as const;

const ikonKlasse = "p-2 rounded-md transition-colors";
const ikonFarge = (aktiv: boolean) => (aktiv ? "bg-white/20 text-white" : "text-white/70 hover:text-white hover:bg-white/10");

export default function AdminNavbar({ brukerNavn, ulestEpost = 0 }: { brukerNavn: string; ulestEpost?: number }) {
  const pathname = usePathname();
  const iInnstillinger = INNSTILLINGER_SIDER.some((side) => pathname.startsWith(side.href));
  const iProfil = pathname.startsWith("/admin/profil");

  return (
    <header className="bg-[var(--primary)] text-white">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between gap-3 h-14">
          <div className="flex items-center gap-4 min-w-0 flex-1">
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
            <nav aria-label="Hovedmeny" className="flex items-center gap-1 overflow-x-auto whitespace-nowrap [scrollbar-width:none]">
              <Link
                href="/admin/timer"
                className={`px-3 py-1.5 rounded text-sm font-semibold whitespace-nowrap transition-colors ${
                  pathname.startsWith("/admin/timer") ? "bg-white text-[var(--primary)]" : "bg-white/15 hover:bg-white/25"
                }`}
              >
                + Før timer
              </Link>
              {LENKER.map((lenke) => (
                <Link
                  key={lenke.href}
                  href={lenke.href}
                  className={`px-3 py-1.5 rounded text-sm transition-colors ${
                    pathname.startsWith(lenke.href) ? "bg-white/20" : "hover:bg-white/10"
                  }`}
                >
                  {lenke.navn}
                  {lenke.href === "/admin/epost" && ulestEpost > 0 && (
                    <span className="ml-1.5 px-1.5 py-0.5 rounded-full bg-white text-[var(--primary)] text-xs font-semibold">
                      {ulestEpost}
                    </span>
                  )}
                </Link>
              ))}
            </nav>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            <Link href="/" target="_blank" aria-label="Se nettsiden" title="Se nettsiden" className={`${ikonKlasse} ${ikonFarge(false)} hidden sm:block`}>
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
      </div>
    </header>
  );
}
