import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { tellMeldingerPerOppgave } from "@/lib/chat";
import { hentOppgaverForEiendom, tilOppgaveKort } from "@/lib/oppgave";
import EiendomFaner from "@/components/admin/EiendomFaner";
import OppgaveSammendrag from "@/components/admin/OppgaveSammendrag";
import OppgaveTavle from "@/components/admin/OppgaveTavle";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { ankerFraSok, hentKalenderGrunnlag } from "../../../kalender/kalenderData";

export const dynamic = "force-dynamic";

function forste(verdi: string | string[] | undefined): string | undefined {
  return Array.isArray(verdi) ? verdi[0] : verdi;
}

export default async function OppgaverPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { id } = await params;
  const sok = await searchParams;
  const eiendomId = parseInt(id);

  const eiendom = await prisma.bolig.findUnique({
    where: { id: eiendomId },
    select: { id: true, tittel: true, delprosjekter: { select: { id: true, navn: true }, orderBy: { id: "asc" } } },
  });
  if (!eiendom) notFound();

  const anker = ankerFraSok(sok.dato);
  const [session, grunnlag, oppgaver, brukere] = await Promise.all([
    getServerSession(authOptions),
    hentKalenderGrunnlag(prisma, anker),
    hentOppgaverForEiendom(prisma, eiendomId),
    prisma.adminUser.findMany({ select: { id: true, navn: true }, orderBy: { navn: "asc" } }),
  ]);

  const meldinger = await tellMeldingerPerOppgave(prisma, oppgaver.map((o) => o.id));

  // Frister er lagret som UTC-midnatt; "i dag" er Oslo-datoen på samme form.
  const iDagIso = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Oslo" }).format(new Date());

  return (
    <div>
      <EiendomFaner eiendomId={eiendomId} tittel={eiendom.tittel} aktiv="oppgaver">
        <Link href="/admin/oppgaver" className="text-sm text-[var(--primary-text)] hover:underline">
          Oppgaver for alle hus →
        </Link>
      </EiendomFaner>

      <OppgaveSammendrag oppgaver={oppgaver} iDag={new Date(`${iDagIso}T00:00:00.000Z`)} />

      <OppgaveTavle
        eiendommer={[eiendom]}
        laastEiendomId={eiendomId}
        brukere={brukere}
        oppgaver={oppgaver.map(tilOppgaveKort)}
        meldinger={meldinger}
        iDag={iDagIso}
        kalender={{
          ...grunnlag,
          sti: `/admin/boliger/${eiendomId}/oppgaver`,
          anker,
          visning: sok.kal === "uke" ? "uke" : "maned",
          modus: sok.modus === "planlegg" ? "planlegg" : "vanlig",
          boliger: [{ id: eiendom.id, tittel: eiendom.tittel }],
          naavaerendeBrukerId: session?.user?.id ? Number(session.user.id) : null,
        }}
        start={{ prosjekt: forste(sok.prosjekt), ansvarlig: forste(sok.ansvarlig), visning: forste(sok.visning), vis: forste(sok.vis), oppgave: forste(sok.oppgave) }}
      />
    </div>
  );
}
