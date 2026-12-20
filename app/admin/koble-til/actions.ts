"use server";

import { redirect } from "next/navigation";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { validerAutorisasjon, lagAutorisasjonskode } from "@/lib/mcp/oauth";

// Brukeren har trykket «Tillat» eller «Avslå» på samtykkesiden. Parametrene
// valideres på nytt her; det som sto på siden stoles ikke på.
export async function svarPaaSamtykkeAction(params: Record<string, string | undefined>, tillat: boolean): Promise<void> {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) throw new Error("Ikke autorisert.");

  const foresporsel = await validerAutorisasjon(prisma, params);
  const mal = new URL(foresporsel.redirectUri);
  if (foresporsel.state) mal.searchParams.set("state", foresporsel.state);

  if (tillat) {
    mal.searchParams.set("code", await lagAutorisasjonskode(prisma, foresporsel, Number(session.user.id)));
  } else {
    mal.searchParams.set("error", "access_denied");
  }
  redirect(mal.toString());
}
