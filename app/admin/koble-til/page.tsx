import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { validerAutorisasjon, OAuthFeil } from "@/lib/mcp/oauth";
import SamtykkeSkjema from "./SamtykkeSkjema";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false } };

function Ramme({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-[var(--surface)] flex items-center justify-center p-4">
      <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl shadow-sm w-full max-w-md p-8">
        <div className="w-12 h-12 bg-[var(--primary)] rounded-xl flex items-center justify-center mx-auto mb-6">
          <span className="text-white font-bold text-2xl">Y</span>
        </div>
        {children}
      </div>
    </div>
  );
}

// OAuth-autorisasjonsendepunktet: her godkjenner en innlogget bruker at en
// MCP-klient (Claude) får handle på hens vegne.
export default async function KobleTilPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const raa = await searchParams;
  const params: Record<string, string | undefined> = {};
  for (const [nokkel, verdi] of Object.entries(raa)) params[nokkel] = Array.isArray(verdi) ? verdi[0] : verdi;

  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    const tilbake = `/admin/koble-til?${new URLSearchParams(params as Record<string, string>).toString()}`;
    redirect(`/admin/innlogging?neste=${encodeURIComponent(tilbake)}`);
  }

  let foresporsel;
  try {
    foresporsel = await validerAutorisasjon(prisma, params);
  } catch (err) {
    return (
      <Ramme>
        <h1 className="text-lg font-bold text-[var(--foreground)] mb-2">Kan ikke koble til</h1>
        <p className="text-sm text-[var(--muted)]">{err instanceof OAuthFeil ? err.message : "Forespørselen er ugyldig."}</p>
      </Ramme>
    );
  }

  return (
    <Ramme>
      <h1 className="text-lg font-bold text-[var(--foreground)] mb-2 text-center">Gi {foresporsel.klientNavn} tilgang?</h1>
      <p className="text-sm text-[var(--foreground)] mb-4">
        <strong>{foresporsel.klientNavn}</strong> ber om å lese og endre data i Yappuccino Admin som deg, <strong>{session.user.name}</strong>. Det gjelder det
        du selv kan gjøre: eiendommer, budsjett, utgifter, timer, kapital, oppgaver, lister og kalender.
      </p>
      <p className="text-xs text-[var(--muted)] mb-6">
        Etter godkjenning sendes du til <span className="font-mono break-all">{new URL(foresporsel.redirectUri).origin}</span>. Godkjenn bare hvis du selv
        startet tilkoblingen. Du kan trekke tilgangen tilbake under «Claude» i admin.
      </p>
      <SamtykkeSkjema params={params} />
    </Ramme>
  );
}
