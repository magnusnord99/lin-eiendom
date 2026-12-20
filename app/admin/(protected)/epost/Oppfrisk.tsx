"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

// Ny e-post kommer inn i bakgrunnen. Listen hentes på nytt når man kommer tilbake
// til fanen, og hvert minutt mens den er synlig.
export default function Oppfrisk({ hvert = 60_000 }: { hvert?: number }) {
  const router = useRouter();
  useEffect(() => {
    const hent = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    const tid = window.setInterval(hent, hvert);
    document.addEventListener("visibilitychange", hent);
    return () => {
      window.clearInterval(tid);
      document.removeEventListener("visibilitychange", hent);
    };
  }, [router, hvert]);
  return null;
}
