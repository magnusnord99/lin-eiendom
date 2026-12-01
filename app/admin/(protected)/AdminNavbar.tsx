"use client";

import Link from "next/link";
import { signOut } from "next-auth/react";
import { usePathname } from "next/navigation";

export default function AdminNavbar({ brukerNavn }: { brukerNavn: string }) {
  const pathname = usePathname();

  return (
    <header className="bg-[var(--primary)] text-white">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-14">
          <div className="flex items-center gap-6">
            <Link href="/admin" className="font-semibold text-sm">
              Yappuccino Admin
            </Link>
            <nav className="flex items-center gap-1">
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
                href="/admin/oppgaver"
                className={`px-3 py-1.5 rounded text-sm transition-colors ${
                  pathname.startsWith("/admin/oppgaver") ? "bg-white/20" : "hover:bg-white/10"
                }`}
              >
                Oppgaver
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
                href="/admin/henvendelser"
                className={`px-3 py-1.5 rounded text-sm transition-colors ${
                  pathname.startsWith("/admin/henvendelser") ? "bg-white/20" : "hover:bg-white/10"
                }`}
              >
                Henvendelser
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
          <div className="flex items-center gap-4">
            <Link href="/" target="_blank" className="text-white/70 text-sm hover:text-white">
              Se nettside ↗
            </Link>
            <span className="text-white/90 text-sm">{brukerNavn}</span>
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
