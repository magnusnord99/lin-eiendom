"use client";

import Link from "next/link";
import { useState } from "react";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import TemaKnapp from "@/components/TemaKnapp";

const navLinks = [
  { href: "/boliger", label: "Boliger" },
  { href: "/selg-til-oss", label: "Selg til oss" },
  { href: "/om-oss", label: "Om oss" },
  { href: "/kontakt", label: "Kontakt" },
];

export default function Navbar() {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();

  return (
    <header className="bg-[var(--card)] border-b border-[var(--border)] sticky top-0 z-50 shadow-sm">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between h-16">
          {/* Logo */}
          <Link href="/" className="flex items-center gap-2.5">
            <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" width="36" height="36" aria-hidden="true">
              <rect width="40" height="40" rx="6" fill="#1B3A5C"/>
              <polygon points="6,6 16,6 23,22 23,34 17,34 17,22 9,22" fill="white"/>
              <polygon points="22,6 34,6 31,22 19,22" fill="#4A90D9"/>
            </svg>
            <span className="font-black text-xl tracking-tight uppercase leading-none">
              <span className="text-[var(--primary-text)]">YAPPU</span><span className="text-[var(--accent)]">CCINO</span>
            </span>
          </Link>

          {/* Desktop nav */}
          <nav className="hidden md:flex items-center gap-1">
            {navLinks.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                className={`px-4 py-2 rounded-md text-sm font-medium transition-colors ${
                  pathname === link.href
                    ? "bg-[var(--surface)] text-[var(--primary-text)]"
                    : "text-[var(--muted)] hover:text-[var(--primary-text)] hover:bg-[var(--surface)]"
                }`}
              >
                {link.label}
              </Link>
            ))}
          </nav>

          {/* CTA */}
          <div className="hidden md:flex items-center gap-2">
            <TemaKnapp className="text-[var(--muted)] hover:text-[var(--primary-text)] hover:bg-[var(--surface)]" />
            <Link
              href="/selg-til-oss"
              className="bg-[var(--primary)] text-white px-5 py-2 rounded-md text-sm font-medium hover:bg-[var(--primary-light)] transition-colors"
            >
              Selg til oss
            </Link>
          </div>

          {/* Hamburger */}
          <div className="md:hidden flex items-center gap-1">
            <TemaKnapp className="text-[var(--muted)] hover:text-[var(--primary-text)] hover:bg-[var(--surface)]" />
            <button
              className="p-2 rounded-md text-[var(--muted)] hover:bg-[var(--surface)]"
              onClick={() => setOpen(!open)}
              aria-label="Åpne meny"
            >
              {open ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Mobile menu */}
        {open && (
          <div className="md:hidden pb-4 border-t border-[var(--border)] mt-2 pt-4 space-y-1">
            {navLinks.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                onClick={() => setOpen(false)}
                className={`block px-4 py-2 rounded-md text-sm font-medium ${
                  pathname === link.href
                    ? "bg-[var(--surface)] text-[var(--primary-text)]"
                    : "text-[var(--muted)] hover:bg-[var(--surface)]"
                }`}
              >
                {link.label}
              </Link>
            ))}
            <Link
              href="/selg-til-oss"
              onClick={() => setOpen(false)}
              className="block mt-2 bg-[var(--primary)] text-white px-4 py-2 rounded-md text-sm font-medium text-center"
            >
              Selg til oss
            </Link>
          </div>
        )}
      </div>
    </header>
  );
}
