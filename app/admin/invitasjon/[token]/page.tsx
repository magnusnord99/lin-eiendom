import Link from "next/link";
import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { hentInvitasjon, INVITASJON_UGYLDIG } from "@/lib/invitasjon";
import VelgPassordSkjema from "./VelgPassordSkjema";

export const dynamic = "force-dynamic";

// Lenken er en nøkkel: hold den ute av søkemotorer og Referer-hoder.
export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function InvitasjonPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invitasjon = await hentInvitasjon(prisma, token);

  return (
    <div className="min-h-screen bg-[var(--surface)] flex items-center justify-center p-4">
      <div className="bg-[var(--card)] border border-[var(--border)] rounded-xl shadow-sm w-full max-w-sm p-8">
        <div className="text-center mb-8">
          <div className="w-12 h-12 bg-[var(--primary)] rounded-xl flex items-center justify-center mx-auto mb-4">
            <span className="text-white font-bold text-2xl">Y</span>
          </div>
          <h1 className="text-xl font-bold text-[var(--foreground)]">Yappuccino AS Admin</h1>
        </div>
        {invitasjon ? (
          <>
            <p className="text-sm text-[var(--foreground)] mb-6">
              Hei {invitasjon.navn}! {invitasjon.erNyBruker ? "Velg et passord for å opprette brukeren din." : "Velg et nytt passord."} Du logger
              inn med <strong>{invitasjon.epost}</strong>.
            </p>
            <VelgPassordSkjema token={token} epost={invitasjon.epost} />
          </>
        ) : (
          <>
            <p className="text-sm text-[var(--foreground)] mb-6">{INVITASJON_UGYLDIG}</p>
            <Link href="/admin/innlogging" className="text-sm text-[var(--primary-text)] hover:underline">
              Gå til innlogging
            </Link>
          </>
        )}
      </div>
    </div>
  );
}
