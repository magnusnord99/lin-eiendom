import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { hentBrukere } from "@/lib/invitasjon";
import BrukerPanel from "./BrukerPanel";

export const dynamic = "force-dynamic";

export default async function BrukerePage() {
  const session = await getServerSession(authOptions);
  const erEier = session?.user?.role === "eier";
  const brukere = await hentBrukere(prisma);

  return (
    <div>
      <h1 className="text-2xl font-bold text-[var(--foreground)] mb-2">Brukere</h1>
      <p className="text-sm text-[var(--muted)] mb-8 max-w-2xl">
        Inviter en person med navn og e-post. Hen får en engangslenke og velger passordet sitt selv.
      </p>
      <BrukerPanel
        erEier={erEier}
        innloggetBrukerId={Number(session?.user?.id)}
        epostAktiv={Boolean(process.env.RESEND_API_KEY)}
        brukere={brukere.map((b) => ({
          id: b.id,
          navn: b.navn,
          epost: b.epost,
          rolle: b.rolle,
          status: b.status,
          lenkeUtloper: b.lenkeUtloper?.toISOString() ?? null,
        }))}
      />
    </div>
  );
}
