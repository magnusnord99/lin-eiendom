import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { krevInnloggetSesjon } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { apneSamtale, hentSamtaleoversikt } from "@/lib/chat";
import EiendomFaner from "@/components/admin/EiendomFaner";
import ChatPanel from "@/components/admin/ChatPanel";
import { samtaleLenke } from "@/components/admin/SamtaleListe";

export const dynamic = "force-dynamic";

export default async function EiendomChatPage({ params }: { params: Promise<{ id: string }> }) {
  const sesjon = await krevInnloggetSesjon();
  const brukerId = Number(sesjon?.id);
  if (!sesjon || !Number.isInteger(brukerId)) redirect("/admin/innlogging");

  const { id } = await params;
  const eiendomId = parseInt(id, 10);
  if (!Number.isInteger(eiendomId)) notFound();
  const eiendom = await prisma.bolig.findUnique({ where: { id: eiendomId }, select: { id: true, tittel: true } });
  if (!eiendom) notFound();

  const apnet = await apneSamtale(prisma, brukerId, { type: "prosjekt", eiendomId });
  const { oppgaver } = await hentSamtaleoversikt(prisma, brukerId, { eiendomId });

  return (
    <div>
      <EiendomFaner eiendomId={eiendomId} tittel={eiendom.tittel} aktiv="chat">
        <Link href="/admin/chat" className="text-sm text-[var(--primary-text)] hover:underline">
          Alle samtaler →
        </Link>
      </EiendomFaner>

      <div className="grid lg:grid-cols-[minmax(0,1fr)_18rem] gap-6 items-start">
        <section className="bg-[var(--card)] rounded-xl border border-[var(--border)] overflow-hidden">
          <header className="px-4 py-3 border-b border-[var(--border)]">
            <h2 className="font-semibold text-[var(--foreground)]">Hovedtråd</h2>
            <p className="text-sm text-[var(--muted)]">Alt som gjelder hele prosjektet. Det som gjelder én oppgave, skrives på oppgaven.</p>
          </header>
          <ChatPanel
            samtaleId={apnet.samtaleId}
            brukerId={brukerId}
            start={apnet.meldinger}
            harEldre={apnet.harEldre}
            hoyde="h-[calc(100dvh-24rem)] min-h-[20rem]"
          />
        </section>

        <aside className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-4">
          <h2 className="font-semibold text-[var(--foreground)] mb-1">Oppgavetråder</h2>
          {oppgaver.length === 0 ? (
            <p className="text-sm text-[var(--muted)]">
              Ingen oppgaver har meldinger ennå. Åpne en oppgave under <Link href={`/admin/boliger/${eiendomId}/oppgaver`} className="text-[var(--primary-text)] hover:underline">Oppgaver</Link> for å starte en tråd.
            </p>
          ) : (
            <ul className="divide-y divide-[var(--border)]">
              {oppgaver.map((o) => (
                <li key={o.oppgaveId}>
                  <Link href={samtaleLenke("oppgave", o.oppgaveId)} className="flex items-center gap-2 py-2 text-sm hover:text-[var(--primary-text)]">
                    <span className={`min-w-0 flex-1 truncate ${o.ulest > 0 ? "font-semibold" : ""} ${o.ferdig ? "text-[var(--muted)]" : "text-[var(--foreground)]"}`}>
                      {o.tittel}
                    </span>
                    {o.ferdig && <span className="shrink-0 text-xs text-[var(--muted)]">Ferdig</span>}
                    {o.ulest > 0 && (
                      <span aria-label={`${o.ulest} uleste`} className="shrink-0 px-1.5 py-0.5 rounded-full bg-[var(--primary)] text-white text-xs font-semibold">
                        {o.ulest}
                      </span>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>
    </div>
  );
}
