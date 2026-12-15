"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Archive, Inbox, MailOpen, OctagonAlert, Trash2 } from "lucide-react";
import type { Mappe } from "@/lib/innboks/postkasse";
import { flyttTradAction, settUlestAction, type Resultat } from "./actions";

export default function TradHandlinger({ tradId, mappe, tilbake }: { tradId: number; mappe: Mappe; tilbake: string }) {
  const router = useRouter();
  const [laster, setLaster] = useState(false);
  const [feil, setFeil] = useState("");

  // Alle handlingene her tar samtalen ut av visningen, så vi går tilbake til listen.
  async function kjor(handling: () => Promise<Resultat>) {
    setLaster(true);
    setFeil("");
    try {
      const resultat = await handling();
      if (resultat.ok) {
        router.push(tilbake);
        router.refresh();
      } else {
        setFeil(resultat.feilmelding);
        setLaster(false);
      }
    } catch {
      setFeil("Noe gikk galt. Prøv igjen.");
      setLaster(false);
    }
  }

  const knapp =
    "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[var(--border)] text-sm text-[var(--foreground)] hover:bg-[var(--surface)] transition-colors disabled:opacity-50";

  return (
    <div>
      <div className="flex flex-wrap gap-2">
        {mappe !== "innboks" && (
          <button type="button" disabled={laster} className={knapp} onClick={() => kjor(() => flyttTradAction(tradId, "innboks"))}>
            <Inbox className="w-4 h-4" aria-hidden="true" /> {mappe === "spam" ? "Ikke spam" : "Flytt til innboks"}
          </button>
        )}
        {mappe === "innboks" && (
          <button type="button" disabled={laster} className={knapp} onClick={() => kjor(() => flyttTradAction(tradId, "arkiv"))}>
            <Archive className="w-4 h-4" aria-hidden="true" /> Arkiver
          </button>
        )}
        {mappe !== "spam" && (
          <button type="button" disabled={laster} className={knapp} onClick={() => kjor(() => flyttTradAction(tradId, "spam"))}>
            <OctagonAlert className="w-4 h-4" aria-hidden="true" /> Spam
          </button>
        )}
        {mappe !== "papirkurv" && (
          <button type="button" disabled={laster} className={knapp} onClick={() => kjor(() => flyttTradAction(tradId, "papirkurv"))}>
            <Trash2 className="w-4 h-4" aria-hidden="true" /> Papirkurv
          </button>
        )}
        <button type="button" disabled={laster} className={knapp} onClick={() => kjor(() => settUlestAction(tradId, true))}>
          <MailOpen className="w-4 h-4" aria-hidden="true" /> Merk som ulest
        </button>
      </div>
      {feil && <p className="text-red-600 dark:text-red-400 text-sm mt-2">{feil}</p>}
    </div>
  );
}
