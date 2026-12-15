"use client";

import Link from "next/link";
import { signOut } from "next-auth/react";
import { usePathname } from "next/navigation";
import TemaKnapp from "@/components/TemaKnapp";

export default function AdminNavbar({ brukerNavn, ulestEpost = 0 }: { brukerNavn: string; ulestEpost?: number }) {
  const pathname = usePathname();

  return (
    <header className="bg-[var(--primary)] text-white">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between gap-4 h-14">
          <div className="flex items-center gap-6 min-w-0 flex-1">
            <Link href="/admin" className="font-semibold text-sm whitespace-nowrap hidden sm:block">
              Yappuccino Admin
            </Link>
            <nav className="flex items-center gap-1 overflow-x-auto whitespace-nowrap [scrollbar-width:none]">
              <Link
                href="/admin/timer"
                className={`px-3 py-1.5 rounded text-sm font-semibold whitespace-nowrap transition-colors ${
                  pathname.startsWith("/admin/timer") ? "bg-white text-[var(--primary)]" : "bg-white/15 hover:bg-white/25"
                }`}
              >
                + Før timer
              </Link>
              <Link
                href="/admin"
                className={`px-3 py-1.5 rounded text-sm transition-colors ${
                  pathname === "/admin" ? "bg-white/20" : "hover:bg-white/10"
                }`}
              >
                Dashboard
              </Link>
              <Link
                href="/admin/boliger"
                className={`px-3 py-1.5 rounded text-sm transition-colors ${
                  pathname.startsWith("/admin/boliger") ? "bg-white/20" : "hover:bg-white/10"
                }`}
              >
                Boliger
              </Link>
              <Link
                href="/admin/kandidater"
                className={`px-3 py-1.5 rounded text-sm transition-colors ${
                  pathname.startsWith("/admin/kandidater") ? "bg-white/20" : "hover:bg-white/10"
                }`}
              >
                Kandidater
              </Link>
              <Link
                href="/admin/oppgaver"
                className={`px-3 py-1.5 rounded text-sm transition-colors ${
                  pathname.startsWith("/admin/oppgaver") ? "bg-white/20" : "hover:bg-white/10"
                }`}
              >
                Oppgaver
              </Link>
              <Link
                href="/admin/okonomi"
                className={`px-3 py-1.5 rounded text-sm transition-colors ${
                  pathname.startsWith("/admin/okonomi") ? "bg-white/20" : "hover:bg-white/10"
                }`}
              >
                Økonomi
              </Link>
              <Link
                href="/admin/kalender"
                className={`px-3 py-1.5 rounded text-sm transition-colors ${
                  pathname.startsWith("/admin/kalender") ? "bg-white/20" : "hover:bg-white/10"
                }`}
              >
                Kalender
              </Link>
              <Link
                href="/admin/epost"
                className={`px-3 py-1.5 rounded text-sm transition-colors ${
                  pathname.startsWith("/admin/epost") ? "bg-white/20" : "hover:bg-white/10"
                }`}
              >
                E-post
                {ulestEpost > 0 && (
                  <span className="ml-1.5 px-1.5 py-0.5 rounded-full bg-white text-[var(--primary)] text-xs font-semibold">
                    {ulestEpost}
                  </span>
                )}
              </Link>
              <Link
                href="/admin/henvendelser"
                className={`px-3 py-1.5 rounded text-sm transition-colors ${
                  pathname.startsWith("/admin/henvendelser") ? "bg-white/20" : "hover:bg-white/10"
                }`}
              >
                Henvendelser
              </Link>
              <Link
                href="/admin/onsker"
                className={`px-3 py-1.5 rounded text-sm transition-colors ${
                  pathname.startsWith("/admin/onsker") ? "bg-white/20" : "hover:bg-white/10"
                }`}
              >
                Ønsker
              </Link>
              <Link
                href="/admin/brukere"
                className={`px-3 py-1.5 rounded text-sm transition-colors ${
                  pathname.startsWith("/admin/brukere") ? "bg-white/20" : "hover:bg-white/10"
                }`}
              >
                Brukere
              </Link>
              <Link
                href="/admin/claude"
                className={`px-3 py-1.5 rounded text-sm transition-colors ${
                  pathname.startsWith("/admin/claude") ? "bg-white/20" : "hover:bg-white/10"
                }`}
              >
                Claude
              </Link>
              <Link
                href="/admin/innstillinger"
                className={`px-3 py-1.5 rounded text-sm transition-colors ${
                  pathname.startsWith("/admin/innstillinger") ? "bg-white/20" : "hover:bg-white/10"
                }`}
              >
                Innstillinger
              </Link>
            </nav>
          </div>
          <div className="flex items-center gap-4 shrink-0">
            <TemaKnapp className="text-white/70 hover:text-white hover:bg-white/10" />
            <Link href="/" target="_blank" className="text-white/70 text-sm hover:text-white hidden lg:block">
              Se nettside ↗
            </Link>
            <span className="text-white/90 text-sm hidden md:block">{brukerNavn}</span>
            <button
              onClick={() => signOut({ callbackUrl: "/admin/innlogging" })}
              className="text-white/70 text-sm hover:text-white transition-colors"
            >
              Logg ut
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}
