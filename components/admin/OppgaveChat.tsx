"use client";

import { useEffect, useState } from "react";
import { apneOppgavetradAction } from "@/app/admin/(protected)/chat/actions";
import type { ApnetSamtale } from "@/lib/chat";
import ChatPanel from "./ChatPanel";

type Tilstand = { oppgaveId: number } & (({ ok: true; brukerId: number } & ApnetSamtale) | { ok: false; feilmelding: string });

// Tråden på én oppgave, til bruk inne i oppgaveskjemaet. Hentes når oppgaven åpnes.
export default function OppgaveChat({ oppgaveId }: { oppgaveId: number }) {
  const [tilstand, setTilstand] = useState<Tilstand | null>(null);

  useEffect(() => {
    let avbrutt = false;
    apneOppgavetradAction(oppgaveId)
      .catch(() => ({ ok: false as const, feilmelding: "Kunne ikke hente meldingene." }))
      .then((svar) => {
        if (!avbrutt) setTilstand({ oppgaveId, ...svar });
      });
    return () => {
      avbrutt = true;
    };
  }, [oppgaveId]);

  // Svar som gjelder en annen oppgave enn den som vises nå, er utdatert.
  const gjeldende = tilstand?.oppgaveId === oppgaveId ? tilstand : null;

  return (
    <section aria-label="Chat om oppgaven" className="border border-[var(--border)] rounded-lg overflow-hidden">
      <h3 className="px-4 py-2 text-sm font-medium text-[var(--foreground)] border-b border-[var(--border)] bg-[var(--surface)]">Chat om oppgaven</h3>
      {!gjeldende ? (
        <p className="px-4 py-6 text-sm text-[var(--muted)]">Henter meldinger…</p>
      ) : !gjeldende.ok ? (
        <p role="alert" className="px-4 py-6 text-sm text-red-600 dark:text-red-400">{gjeldende.feilmelding}</p>
      ) : (
        <ChatPanel
          key={gjeldende.samtaleId}
          samtaleId={gjeldende.samtaleId}
          brukerId={gjeldende.brukerId}
          start={gjeldende.meldinger}
          harEldre={gjeldende.harEldre}
          tomTekst="Ingen meldinger om denne oppgaven ennå."
          hoyde={gjeldende.meldinger.length === 0 ? "h-44" : "h-80"}
        />
      )}
    </section>
  );
}
