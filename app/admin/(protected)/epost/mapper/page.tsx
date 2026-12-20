import { redirect } from "next/navigation";
import Meldingsliste from "../Meldingsliste";
import Postkassemeny from "../Postkassemeny";
import Postvisning, { IngenValgt } from "../Postvisning";
import { hentPostvisning } from "../data";
import { innloggetBrukerId } from "../felles";

export const dynamic = "force-dynamic";

// Oversikten over postkasser og mapper. På telefon en egen skjerm, som i Mail.
export default async function MapperPage({ searchParams }: { searchParams: Promise<{ postkasse?: string }> }) {
  const brukerId = await innloggetBrukerId();
  if (brukerId == null) redirect("/admin/innlogging");

  const v = await hentPostvisning(brukerId, { postkasse: (await searchParams).postkasse });
  return (
    <Postvisning
      rute="mapper"
      meny={<Postkassemeny postkasser={v.postkasser} domene={v.domene} valgtPostkasse={v.postkasse.id} valgtMappe="innboks" />}
      liste={
        <Meldingsliste postkasse={v.postkasse} mappe={v.mappe} sok="" trader={v.liste} totalt={v.totalt} flere={v.flere} valgtTradId={null} ulest={v.ulest} />
      }
      leser={<IngenValgt />}
    />
  );
}
