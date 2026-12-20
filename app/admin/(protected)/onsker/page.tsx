import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { hentOnsker } from "@/lib/onske";
import OnskePanel from "./OnskePanel";

export const dynamic = "force-dynamic";

export default async function OnskerPage() {
  const session = await getServerSession(authOptions);
  const onsker = await hentOnsker(prisma, Number(session?.user?.id));

  return (
    <div className="max-w-3xl mx-auto">
      <h1 className="text-2xl font-bold text-[var(--foreground)] mb-2">Ønsker</h1>
      <p className="text-sm text-[var(--muted)] mb-8">
        Savner du noe i appen, eller er det noe som ikke virker? Send det inn her. Støtt det andre har foreslått, så ser vi hva som bør gjøres først.
      </p>
      <OnskePanel
        erEier={session?.user?.role === "eier"}
        onsker={onsker.map((o) => ({ ...o, opprettet: o.opprettet.toISOString() }))}
      />
    </div>
  );
}
