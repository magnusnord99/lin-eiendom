"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import FaneRad from "./FaneRad";

// Alt som ligger bak tannhjulet i menyen.
export const INNSTILLINGER_SIDER = [
  { href: "/admin/innstillinger", navn: "Generelt" },
  { href: "/admin/brukere", navn: "Brukere" },
  { href: "/admin/onsker", navn: "Ønsker" },
  { href: "/admin/claude", navn: "Claude" },
] as const;

export default function InnstillingerFaner() {
  const pathname = usePathname();
  return (
    <FaneRad label="Innstillinger" className="flex gap-1 overflow-x-auto border-b border-[var(--border)] mb-8 [scrollbar-width:none]">
      {INNSTILLINGER_SIDER.map((side) => {
        const aktiv = pathname.startsWith(side.href);
        return (
          <Link
            key={side.href}
            href={side.href}
            aria-current={aktiv ? "page" : undefined}
            className={`px-4 py-2.5 text-sm font-medium whitespace-nowrap border-b-2 -mb-px transition-colors ${
              aktiv
                ? "border-[var(--primary-text)] text-[var(--foreground)]"
                : "border-transparent text-[var(--muted)] hover:text-[var(--foreground)]"
            }`}
          >
            {side.navn}
          </Link>
        );
      })}
    </FaneRad>
  );
}
