import { prisma } from "@/lib/prisma";
import { epostDomener } from "@/lib/innboks/adresse";
import { erMappe, hentListe, hentPostkasser, sikreFelleskasse, TRADER_PER_SIDE, type Mappe } from "@/lib/innboks/postkasse";
import type { ListeTrad } from "./Meldingsliste";
import { kortTid } from "./felles";

// Det postkassemenyen og listen trenger, felles for alle sidene i e-posten.
export async function hentPostvisning(
  brukerId: number,
  valg: { postkasse?: string | number | null; mappe?: string | null; sok?: string | null; antall?: string | null }
) {
  await sikreFelleskasse(prisma);
  const postkasser = await hentPostkasser(prisma, brukerId);
  const domene = epostDomener()[0];
  const postkasse = postkasser.find((p) => String(p.id) === String(valg.postkasse)) ?? postkasser[0];
  const mappe: Mappe = erMappe(valg.mappe) ? valg.mappe : "innboks";
  const antall = Math.min(1000, Math.max(TRADER_PER_SIDE, parseInt(valg.antall ?? "", 10) || TRADER_PER_SIDE));

  const { trader, totalt, sok } = await hentListe(prisma, brukerId, { postkasseId: postkasse.id, mappe, sok: valg.sok, antall });
  const naa = new Date();
  const liste: ListeTrad[] = trader.map((t) => ({
    id: t.id,
    emne: t.emne,
    sisteFra: t.sisteFra,
    utdrag: t.utdrag,
    ulest: t.ulest,
    antall: t.antall,
    harVedlegg: t.harVedlegg,
    tid: kortTid(t.sistAktivitet, naa),
    mappe: erMappe(t.mappe) ? t.mappe : "innboks",
  }));

  const sokParam = sok ? `&sok=${encodeURIComponent(sok)}` : "";
  // Åpnes en e-post fra listen, skal listen ved siden av vise det samme som før.
  const deler = [...(sok ? [`sok=${encodeURIComponent(sok)}`] : []), ...(antall > TRADER_PER_SIDE ? [`antall=${antall}`] : [])];
  const tillegg = deler.length > 0 ? `?${deler.join("&")}` : "";
  const flere = totalt > trader.length ? `/admin/epost?postkasse=${postkasse.id}&mappe=${mappe}${sokParam}&antall=${antall + TRADER_PER_SIDE}` : null;

  return {
    postkasser,
    domene,
    postkasse: { id: postkasse.id, navn: postkasse.navn, adresse: `${postkasse.adresse}@${domene}` },
    ulest: postkasse.ulest,
    mappe,
    sok,
    liste,
    totalt,
    flere,
    tillegg,
  };
}
