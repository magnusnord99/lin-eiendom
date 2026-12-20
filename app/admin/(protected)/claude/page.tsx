import { getServerSession } from "next-auth";
import { headers } from "next/headers";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { hentTilganger } from "@/lib/mcp/tilgang";
import { hentVisningsnavn } from "@/lib/profil";
import ClaudePanel from "./ClaudePanel";

export const dynamic = "force-dynamic";

export default async function ClaudePage() {
  const session = await getServerSession(authOptions);
  const brukerId = Number(session?.user?.id);
  const tilganger = await hentTilganger(prisma, brukerId);
  const navn = (await hentVisningsnavn(prisma, brukerId)) ?? session?.user?.name;

  const h = await headers();
  const basis = (process.env.NEXTAUTH_URL ?? `${h.get("x-forwarded-proto") ?? "http"}://${h.get("host")}`).replace(/\/+$/, "");

  return (
    <div>
      <h1 className="text-2xl font-bold text-[var(--foreground)] mb-2">Claude</h1>
      <p className="text-sm text-[var(--muted)] mb-8 max-w-2xl">
        Koble Claude til Yappuccino Admin, så kan du be Claude føre utgifter og timer, lage oppgaver, slå opp tall, og finne og vurdere boliger som kan være aktuelle å kjøpe. Tilkoblingen er personlig:
        Claude handler som deg, {navn}, og kan gjøre det du selv kan gjøre her. Brukeradministrasjon er ikke med. Filer kan lastes opp og leses fra Claude Code på maskinen din.
      </p>
      <ClaudePanel
        mcpUrl={`${basis}/api/mcp`}
        tilganger={tilganger.map((t) => ({
          id: t.id,
          type: t.type,
          navn: t.navn,
          sistBrukt: t.sistBrukt?.toISOString() ?? null,
          opprettet: t.opprettet.toISOString(),
        }))}
      />
    </div>
  );
}
