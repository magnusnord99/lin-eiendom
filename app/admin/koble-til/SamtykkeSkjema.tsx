"use client";

import { useState } from "react";
import { svarPaaSamtykkeAction } from "./actions";

export default function SamtykkeSkjema({ params }: { params: Record<string, string | undefined> }) {
  const [laster, setLaster] = useState(false);
  const [feil, setFeil] = useState("");

  async function svar(tillat: boolean) {
    setLaster(true);
    setFeil("");
    try {
      await svarPaaSamtykkeAction(params, tillat);
    } catch (err) {
      // redirect() avbryter handlingen med en egen feiltype som må slippes videre.
      if (err && typeof err === "object" && "digest" in err && String((err as { digest: unknown }).digest).startsWith("NEXT_REDIRECT")) throw err;
      setFeil("Noe gikk galt. Start tilkoblingen på nytt fra Claude.");
      setLaster(false);
    }
  }

  return (
    <div>
      <div className="flex gap-3">
        <button type="button" disabled={laster} onClick={() => svar(false)} className="flex-1 py-2.5 border border-[var(--border)] rounded-md text-sm font-semibold text-[var(--foreground)] hover:bg-[var(--surface)] disabled:opacity-50">
          Avslå
        </button>
        <button type="button" disabled={laster} onClick={() => svar(true)} className="flex-1 py-2.5 bg-[var(--primary)] text-white rounded-md text-sm font-semibold hover:bg-[var(--primary-light)] disabled:opacity-50">
          {laster ? "Kobler til..." : "Tillat"}
        </button>
      </div>
      {feil && <p className="text-red-600 dark:text-red-400 text-sm mt-3">{feil}</p>}
    </div>
  );
}
