"use client";

import { MessageSquare } from "lucide-react";
import { useChatDokk } from "./ChatDokk";

// Knappen i oppgaveskjemaet som åpner tråden på oppgaven i et chatvindu.
export default function OppgaveChat({ oppgaveId, antall = 0 }: { oppgaveId: number; antall?: number }) {
  const { apne } = useChatDokk();
  return (
    <button
      type="button"
      onClick={() => apne({ type: "oppgave", id: oppgaveId })}
      className="w-full flex items-center gap-3 px-4 py-3 border border-[var(--border)] rounded-lg text-left hover:bg-[var(--surface)] transition-colors"
    >
      <MessageSquare className="w-5 h-5 shrink-0 text-[var(--primary-text)]" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-[var(--foreground)]">Chat om oppgaven</span>
        <span className="block text-xs text-[var(--muted)]">
          {antall > 0 ? `${antall} ${antall === 1 ? "melding" : "meldinger"}. Åpnes i et chatvindu.` : "Ingen meldinger ennå. Åpnes i et chatvindu."}
        </span>
      </span>
    </button>
  );
}
