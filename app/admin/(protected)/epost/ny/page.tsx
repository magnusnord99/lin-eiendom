import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { epostDomener } from "@/lib/innboks/adresse";
import { erMappe } from "@/lib/innboks/postkasse";
import { erSvartype, foreslaaMottakere, hentSvargrunnlag, lagSitat, lagVideresending, svarEmne, videresendEmne } from "@/lib/innboks/svar";
import { hentSignaturinfo } from "@/lib/signatur";
import { hentKontakter } from "@/lib/innboks/kontakter";
import Meldingsliste from "../Meldingsliste";
import Postkassemeny from "../Postkassemeny";
import Postvisning from "../Postvisning";
import { hentPostvisning } from "../data";
import { innloggetBrukerId } from "../felles";
import Skriv, { type Svargrunnlag } from "./Skriv";

export const dynamic = "force-dynamic";

export default async function NyEpostPage({
  searchParams,
}: {
  searchParams: Promise<{ postkasse?: string; svar?: string; type?: string }>;
}) {
  const brukerId = await innloggetBrukerId();
  if (brukerId == null) redirect("/admin/innlogging");

  const valg = await searchParams;
  const domene = epostDomener()[0];

  // Svar og videresending tar utgangspunkt i en e-post brukeren har tilgang til.
  const original = valg.svar && erSvartype(valg.type) ? await hentSvargrunnlag(prisma, brukerId, parseInt(valg.svar, 10)) : null;
  const type = original && erSvartype(valg.type) ? valg.type : null;

  const v = await hentPostvisning(brukerId, {
    postkasse: original?.postkasseId ?? valg.postkasse,
    mappe: original && erMappe(original.trad.mappe) ? original.trad.mappe : null,
  });
  const [signatur, kontakter] = await Promise.all([hentSignaturinfo(prisma, brukerId), hentKontakter(prisma, brukerId)]);

  let grunnlag: Svargrunnlag | null = null;
  let start = { til: "", kopi: "", emne: "", tekst: "" };
  if (original && type) {
    const mottakere = foreslaaMottakere(original, type);
    grunnlag = {
      epostId: original.id,
      type,
      original: type === "videresend" ? lagVideresending(original) : lagSitat(original),
      vedlegg: type === "videresend" ? original.vedlegg.map((x) => ({ id: x.id, filnavn: x.filnavn, storrelse: x.storrelse })) : [],
    };
    start = {
      til: mottakere.til.join(", "),
      kopi: mottakere.kopi.join(", "),
      emne: type === "videresend" ? videresendEmne(original.emne) : svarEmne(original.trad.emne || original.emne),
      tekst: "",
    };
  }

  const avbryt = original ? `/admin/epost/${original.tradId}` : `/admin/epost?postkasse=${v.postkasse.id}`;

  return (
    <Postvisning
      rute="les"
      meny={<Postkassemeny postkasser={v.postkasser} domene={domene} valgtPostkasse={v.postkasse.id} valgtMappe={v.mappe} />}
      liste={
        <Meldingsliste
          postkasse={v.postkasse}
          mappe={v.mappe}
          sok=""
          trader={v.liste}
          totalt={v.totalt}
          flere={v.flere}
          valgtTradId={original?.tradId ?? null}
          ulest={v.ulest}
        />
      }
      leser={
        <Skriv
          postkasser={v.postkasser.map((p) => ({ id: p.id, navn: p.navn, adresse: `${p.adresse}@${domene}` }))}
          valgtPostkasse={v.postkasse.id}
          signatur={signatur}
          grunnlag={grunnlag}
          start={start}
          avbryt={avbryt}
          kontakter={kontakter}
          brukerId={brukerId}
        />
      }
    />
  );
}
