import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { hentOppgaver, tilOppgaveKort } from "@/lib/oppgave";
import KalenderGrid from "./KalenderGrid";
import { ankerFraSok, dagensDatoOslo, hentKalenderGrunnlag } from "./kalenderData";
import { tilKalenderOppgaver } from "./kalenderOppgaver";

export const dynamic = "force-dynamic";

export default async function KalenderPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;

  // Ankerets måned er alltid det som hentes og vises.
  const anker = ankerFraSok(params.dato);
  // Bare «maned» og «uke» godtas; alt annet gir måned. Ukevisningen er et utsnitt av
  // de samme dagene, så valget endrer ikke hva som hentes.
  const initialVisning: "maned" | "uke" = params.visning === "uke" ? "uke" : "maned";
  const initialModus: "vanlig" | "planlegg" = params.modus === "planlegg" ? "planlegg" : "vanlig";

  const [session, grunnlag, oppgaveRader, boliger] = await Promise.all([
    getServerSession(authOptions),
    hentKalenderGrunnlag(prisma, anker),
    hentOppgaver(prisma),
    prisma.bolig.findMany({ orderBy: { tittel: "asc" }, select: { id: true, tittel: true } }),
  ]);

  const iDag = dagensDatoOslo();
  const { gridDatoer } = grunnlag;
  // Uferdige oppgaver med minst én dag i rutenettet tegnes; resten telles i planleggingen.
  const { oppgaver, andre } = tilKalenderOppgaver(oppgaveRader.map(tilOppgaveKort), iDag, gridDatoer[0], gridDatoer[gridDatoer.length - 1]);

  return (
    <div>
      <h1 className="text-2xl font-bold text-[var(--foreground)] mb-6">Kalender</h1>
      <KalenderGrid
        anker={anker}
        initialVisning={initialVisning}
        initialModus={initialModus}
        iDag={iDag}
        gridDatoer={gridDatoer}
        boliger={boliger}
        tilgjengelighet={grunnlag.tilgjengelighet}
        arbeidshendelser={grunnlag.arbeidshendelser}
        oppgaver={oppgaver}
        andrePlanOppgaver={andre}
        ledigTelling={grunnlag.ledigTelling}
        naavaerendeBrukerId={session?.user?.id ? Number(session.user.id) : null}
      />
    </div>
  );
}
