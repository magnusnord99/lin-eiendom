import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { tellMeldingerPerOppgave } from "@/lib/chat";
import { hentOppgaver, tilOppgaveKort } from "@/lib/oppgave";
import OppgaveSammendrag from "@/components/admin/OppgaveSammendrag";
import OppgaveTavle from "@/components/admin/OppgaveTavle";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { ankerFraSok, hentKalenderGrunnlag } from "../kalender/kalenderData";

export const dynamic = "force-dynamic";

function forste(verdi: string | string[] | undefined): string | undefined {
  return Array.isArray(verdi) ? verdi[0] : verdi;
}

// Alle oppgaver på tvers av hus, som tavle eller liste.
export default async function AlleOppgaverPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const sok = await searchParams;

  const anker = ankerFraSok(sok.dato);
  const [session, grunnlag, eiendommer, oppgaver, brukere] = await Promise.all([
    getServerSession(authOptions),
    hentKalenderGrunnlag(prisma, anker),
    prisma.bolig.findMany({
      select: { id: true, tittel: true, delprosjekter: { select: { id: true, navn: true }, orderBy: { id: "asc" } } },
      orderBy: { tittel: "asc" },
    }),
    hentOppgaver(prisma),
    prisma.adminUser.findMany({ select: { id: true, navn: true }, orderBy: { navn: "asc" } }),
  ]);

  const meldinger = await tellMeldingerPerOppgave(prisma, oppgaver.map((o) => o.id));

  // Frister er lagret som UTC-midnatt; "i dag" er Oslo-datoen på samme form.
  const iDagIso = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Oslo" }).format(new Date());

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-8">
        <h1 className="text-2xl font-bold text-[var(--foreground)]">Oppgaver</h1>
        <Link
          href="/admin/oppgaver/planlegg"
          className="bg-[var(--primary)] text-white px-4 py-2 rounded-md text-sm font-medium hover:bg-[var(--primary-light)] transition-colors"
        >
          Planlegg dag
        </Link>
      </div>
      <OppgaveSammendrag oppgaver={oppgaver} iDag={new Date(`${iDagIso}T00:00:00.000Z`)} />
      <OppgaveTavle
        eiendommer={eiendommer}
        brukere={brukere}
        oppgaver={oppgaver.map(tilOppgaveKort)}
        meldinger={meldinger}
        iDag={iDagIso}
        kalender={{
          ...grunnlag,
          sti: "/admin/oppgaver",
          anker,
          visning: sok.kal === "uke" ? "uke" : "maned",
          modus: sok.modus === "planlegg" ? "planlegg" : "vanlig",
          boliger: eiendommer.map((e) => ({ id: e.id, tittel: e.tittel })),
          naavaerendeBrukerId: session?.user?.id ? Number(session.user.id) : null,
        }}
        start={{
          hus: forste(sok.hus),
          prosjekt: forste(sok.prosjekt),
          ansvarlig: forste(sok.ansvarlig),
          visning: forste(sok.visning),
          vis: forste(sok.vis),
          oppgave: forste(sok.oppgave),
        }}
      />
    </div>
  );
}
