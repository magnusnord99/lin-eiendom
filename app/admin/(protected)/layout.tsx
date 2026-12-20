import type { Viewport } from "next";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { tellUlest } from "@/lib/innboks/postkasse";
import { tellUlesteMeldinger } from "@/lib/chat";
import { tellUlesteVarsler } from "@/lib/varsler";
import { hentVisningsnavn } from "@/lib/profil";
import { hentAktivStempling } from "@/lib/stempling";
import AdminNavbar from "./AdminNavbar";
import OnskeBoble from "@/components/admin/OnskeBoble";
import ChatDokk from "@/components/admin/ChatDokk";

// Samme blåfarge som menylinjen (lys og mørk --primary), så feltet rundt klokken
// øverst på telefonen går i ett med den.
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#1B3A5C" },
    { media: "(prefers-color-scheme: dark)", color: "#24507F" },
  ],
};

export default async function AdminProtectedLayout({ children }: { children: React.ReactNode }) {
  const session = await getServerSession(authOptions);

  if (!session?.user?.id) {
    redirect("/admin/innlogging");
  }

  // Merket i menyen skal aldri kunne ta ned resten av admin.
  const brukerId = parseInt(session.user.id, 10);
  const [ulestEpost, ulestChat, ulestVarsler, navn, stempling] = await Promise.all([
    tellUlest(prisma, brukerId).catch(() => 0),
    tellUlesteMeldinger(prisma, brukerId).catch(() => 0),
    tellUlesteVarsler(prisma, brukerId).catch(() => 0),
    // Navnet i sesjonen er fra innloggingen; databasen har det brukeren sist lagret.
    hentVisningsnavn(prisma, brukerId).catch(() => null),
    hentAktivStempling(prisma, brukerId).catch(() => null),
  ]);

  return (
    <div className="min-h-screen bg-[var(--surface)]">
      <ChatDokk>
      <AdminNavbar
        brukerNavn={navn ?? session.user?.name ?? "Ukjent bruker"}
        ulestEpost={ulestEpost}
        ulestChat={ulestChat}
        ulestVarsler={ulestVarsler}
        klokketInnSiden={stempling?.startet ?? null}
      />
      {/* Luft nederst så tilbakemeldingsboblen ikke dekker det siste på siden. */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-5 sm:pt-8 pb-24">
        {children}
      </div>
      <OnskeBoble />
      </ChatDokk>
    </div>
  );
}
