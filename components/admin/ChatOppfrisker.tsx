"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

// Hvor ofte samtalelisten ser etter endringer.
const OPPDATERING_MS = 10_000;

// Holder samtalelisten fersk: når antall uleste endrer seg, hentes siden på nytt
// fra tjeneren. Et åpent chatvindu beholder det brukeren holder på å skrive.
export default function ChatOppfrisker({ ulest }: { ulest: number }) {
  const router = useRouter();

  useEffect(() => {
    let avbrutt = false;
    async function sjekk() {
      if (document.visibilityState !== "visible") return;
      try {
        const svar = await fetch("/api/chat/ulest", { cache: "no-store" });
        if (!svar.ok || avbrutt) return;
        const data: { ulest: number } = await svar.json();
        if (data.ulest !== ulest) router.refresh();
      } catch {
        // Neste runde prøver igjen.
      }
    }
    const timer = setInterval(sjekk, OPPDATERING_MS);
    return () => {
      avbrutt = true;
      clearInterval(timer);
    };
  }, [ulest, router]);

  return null;
}
