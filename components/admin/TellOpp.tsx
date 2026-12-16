"use client";

import { useEffect, useRef, useState } from "react";
import { formatHeleKr, formatKr } from "@/lib/penger";

const FORMAT = {
  antall: (v: number) => new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 0 }).format(v),
  heleKr: formatHeleKr,
  kr: formatKr,
  timer: (v: number) => `${new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 1 }).format(v)} t`,
} as const;

const VARIGHET = 900;

// Teller opp til verdien når den kommer på skjermen. Serveren skriver ut det ferdige
// tallet, så det riktige står der uten JavaScript og for dem som har bedt om mindre
// bevegelse. Underveis vises hele tall; sluttverdien formateres nøyaktig som før.
export default function TellOpp({ verdi, format = "antall" }: { verdi: number; format?: keyof typeof FORMAT }) {
  // null betyr «vis verdien som den er»; et tall er et steg på veien dit.
  const [underveis, settUnderveis] = useState<number | null>(null);
  const sistVist = useRef(0);

  useEffect(() => {
    const fra = sistVist.current;
    if (fra === verdi) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      sistVist.current = verdi;
      return;
    }
    const start = performance.now();
    let ramme = requestAnimationFrame(function steg(naa) {
      const t = Math.min(1, (naa - start) / VARIGHET);
      const naaverdi = t === 1 ? verdi : Math.round(fra + (verdi - fra) * (1 - Math.pow(1 - t, 3)));
      sistVist.current = naaverdi;
      settUnderveis(t === 1 ? null : naaverdi);
      if (t < 1) ramme = requestAnimationFrame(steg);
    });
    return () => cancelAnimationFrame(ramme);
  }, [verdi]);

  return <span className="tabular-nums">{FORMAT[format](underveis ?? verdi)}</span>;
}
