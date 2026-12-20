"use client";

import { useSyncExternalStore } from "react";

function abonner(varsle: () => void): () => void {
  const id = setInterval(varsle, 1000);
  return () => clearInterval(id);
}

// Klokken akkurat nå i hele sekunder, oppdatert hvert sekund. Null på tjeneren og
// under første opptegning, så det som vises der ikke avhenger av klokken.
export function useNaa(): number | null {
  return useSyncExternalStore(abonner, () => Math.floor(Date.now() / 1000), () => null);
}

// Medgått tid som t:mm, eller t:mm:ss med sekunder.
export function medgaatt(sekunder: number, medSekunder = false): string {
  const s = Math.max(0, Math.floor(sekunder));
  const to = (n: number) => String(n).padStart(2, "0");
  const tm = `${Math.floor(s / 3600)}:${to(Math.floor((s % 3600) / 60))}`;
  return medSekunder ? `${tm}:${to(s % 60)}` : tm;
}
