import { prisma } from "@/lib/prisma";
import { hentHandleliste } from "@/lib/handleliste";
import { ankerFraSok, dagensDatoOslo } from "../kalender/kalenderData";
import HandlelistePanel from "./HandlelistePanel";

export const dynamic = "force-dynamic";

// Felles handleliste per dag. Uten `?dato=` vises dagens liste, uten `?liste=` dagens første.
export default async function HandlelistePage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const iDag = dagensDatoOslo();
  const dato = ankerFraSok(params.dato);
  const liste = await hentHandleliste(prisma, dato, iDag);
  const listeId = Number(Array.isArray(params.liste) ? params.liste[0] : params.liste);
  const valgtListe = liste.lister.find((l) => l.id === listeId)?.id ?? liste.lister[0].id;

  return (
    <div className="max-w-2xl mx-auto">
      <h1 className="text-2xl font-bold text-[var(--foreground)] mb-4">Handleliste</h1>
      <HandlelistePanel key={dato} start={liste} iDag={iDag} startListe={valgtListe} />
    </div>
  );
}
