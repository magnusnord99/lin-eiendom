"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { usePathname } from "next/navigation";

// Listen ved siden av e-posten tegnes på nytt når man åpner en annen e-post. Den
// skal bli stående der den var, og den valgte e-posten skal være synlig.
export default function Rullepane({ className, children }: { className: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const sti = usePathname();
  const sok = typeof window === "undefined" ? "" : window.location.search;
  // Hvilken liste som vises, står på listen selv (postkasse, mappe og søk).
  const nokkel = () => `epost-rull:${ref.current?.querySelector<HTMLElement>("[data-liste]")?.dataset.liste ?? ""}`;

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || el.scrollHeight <= el.clientHeight) return;
    const lagret = Number(sessionStorage.getItem(nokkel()) ?? "0");
    if (lagret > 0) el.scrollTop = lagret;
    const valgt = el.querySelector<HTMLElement>('[aria-current="page"]');
    if (valgt) {
      const boks = valgt.getBoundingClientRect();
      const ramme = el.getBoundingClientRect();
      if (boks.top < ramme.top + 80 || boks.bottom > ramme.bottom) valgt.scrollIntoView({ block: "center" });
    }
  }, [sti, sok]);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const lagre = () => sessionStorage.setItem(nokkel(), String(el.scrollTop));
    el.addEventListener("scroll", lagre, { passive: true });
    return () => el.removeEventListener("scroll", lagre);
  }, []);

  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}
