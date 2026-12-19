import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { epostDomener } from "@/lib/innboks/adresse";
import { foreslaaAdresse, harEgenPostkasse } from "@/lib/innboks/postkasse";
import EgenPostkasse from "./EgenPostkasse";
import Meldingsliste from "./Meldingsliste";
import Oppfrisk from "./Oppfrisk";
import Postkassemeny from "./Postkassemeny";
import Postvisning, { IngenValgt } from "./Postvisning";
import { hentPostvisning } from "./data";
import { innloggetBrukerId } from "./felles";

export const dynamic = "force-dynamic";

export default async function EpostPage({
  searchParams,
}: {
  searchParams: Promise<{ postkasse?: string; mappe?: string; sok?: string; antall?: string }>;
}) {
  const brukerId = await innloggetBrukerId();
  if (brukerId == null) redirect("/admin/innlogging");

  const valg = await searchParams;
  const v = await hentPostvisning(brukerId, valg);

  // Første gang en bruker åpner e-posten, velger de adressen til sin egen postkasse.
  let forslag: string | null = null;
  if (!(await harEgenPostkasse(prisma, brukerId))) {
    const bruker = await prisma.adminUser.findUnique({ where: { id: brukerId }, select: { navn: true } });
    forslag = foreslaaAdresse(bruker?.navn ?? "");
  }

  return (
    <>
      <Oppfrisk />
      {forslag != null && (
        <div className="mb-7 md:mb-6">
          <EgenPostkasse forslag={forslag} domene={epostDomener()[0]} />
        </div>
      )}
      <Postvisning
        rute="liste"
        meny={<Postkassemeny postkasser={v.postkasser} domene={v.domene} valgtPostkasse={v.postkasse.id} valgtMappe={v.sok ? null : v.mappe} />}
        liste={
          <Meldingsliste
            postkasse={v.postkasse}
            mappe={v.mappe}
            sok={v.sok}
            trader={v.liste}
            totalt={v.totalt}
            flere={v.flere}
            valgtTradId={null}
            ulest={v.ulest}
            tillegg={v.tillegg}
          />
        }
        leser={<IngenValgt tekst={v.liste.length === 0 ? "Ingen e-post" : "Ingen e-post er valgt"} />}
      />
    </>
  );
}
