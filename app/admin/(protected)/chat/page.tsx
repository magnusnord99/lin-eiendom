import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { krevInnloggetSesjon } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { apneSamtale, hentSamtaleTopp, hentSamtaleoversikt, tellUlesteMeldinger, tilSamtaleMal, CHAT_BRUKERFEIL } from "@/lib/chat";
import ChatPanel from "@/components/admin/ChatPanel";
import ChatOppfrisker from "@/components/admin/ChatOppfrisker";
import SamtaleListe, { type ValgtSamtale } from "@/components/admin/SamtaleListe";

export const dynamic = "force-dynamic";

type Sok = { [key: string]: string | string[] | undefined };

function tall(verdi: string | string[] | undefined): number | null {
  const tekst = Array.isArray(verdi) ? verdi[0] : verdi;
  const n = Number(tekst);
  return tekst && Number.isInteger(n) && n > 0 ? n : null;
}

function valgtFraSok(sok: Sok): ValgtSamtale {
  for (const type of ["prosjekt", "bruker", "oppgave"] as const) {
    const id = tall(sok[type]);
    if (id != null) return { type, id };
  }
  return null;
}

export default async function ChatPage({ searchParams }: { searchParams: Promise<Sok> }) {
  const sesjon = await krevInnloggetSesjon();
  const brukerId = Number(sesjon?.id);
  if (!sesjon || !Number.isInteger(brukerId)) redirect("/admin/innlogging");

  const valgt = valgtFraSok(await searchParams);
  const mal = valgt ? tilSamtaleMal(valgt) : null;
  const topp = valgt ? await hentSamtaleTopp(prisma, valgt) : null;
  if (valgt && !topp) notFound();
  const apnet = mal
    ? await apneSamtale(prisma, brukerId, mal).catch((err: unknown) => {
        if (err instanceof Error && CHAT_BRUKERFEIL.includes(err.message)) notFound();
        throw err;
      })
    : null;
  // Hentes etter at samtalen er merket som lest, så tallene i listen stemmer.
  const [oversikt, ulest] = await Promise.all([hentSamtaleoversikt(prisma, brukerId), tellUlesteMeldinger(prisma, brukerId)]);

  return (
    <div>
      <ChatOppfrisker ulest={ulest} />
      <h1 className={`text-2xl font-bold text-[var(--foreground)] mb-6 ${valgt ? "hidden md:block" : ""}`}>Chat</h1>
      <div className="grid md:grid-cols-[18rem_minmax(0,1fr)] gap-6 items-start">
        <aside className={`bg-[var(--card)] rounded-xl border border-[var(--border)] p-3 md:max-h-[calc(100vh-11rem)] md:overflow-y-auto ${valgt ? "hidden md:block" : ""}`}>
          <SamtaleListe oversikt={oversikt} valgt={valgt} />
        </aside>

        {apnet && topp ? (
          <section className="bg-[var(--card)] rounded-xl border border-[var(--border)] overflow-hidden">
            <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 border-b border-[var(--border)]">
              <div className="min-w-0">
                <Link href="/admin/chat" className="md:hidden text-sm text-[var(--muted)] hover:text-[var(--foreground)]">
                  ← Alle samtaler
                </Link>
                <h2 className="font-semibold text-[var(--foreground)] truncate">{topp.tittel}</h2>
                <p className="text-sm text-[var(--muted)] truncate">{topp.undertittel}</p>
              </div>
              {topp.lenke && (
                <Link href={topp.lenke.href} className="text-sm text-[var(--primary-text)] hover:underline whitespace-nowrap">
                  {topp.lenke.tekst} →
                </Link>
              )}
            </header>
            <ChatPanel
              key={apnet.samtaleId}
              samtaleId={apnet.samtaleId}
              brukerId={brukerId}
              start={apnet.meldinger}
              harEldre={apnet.harEldre}
              hoyde="h-[calc(100dvh-20rem)] min-h-[20rem]"
            />
          </section>
        ) : (
          <div className="hidden md:flex items-center justify-center bg-[var(--card)] rounded-xl border border-dashed border-[var(--border)] min-h-[20rem] p-6">
            <p className="text-sm text-[var(--muted)]">Velg en samtale til venstre.</p>
          </div>
        )}
      </div>
    </div>
  );
}
