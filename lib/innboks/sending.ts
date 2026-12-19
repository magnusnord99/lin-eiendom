import type { PrismaClient } from "@/app/generated/prisma/client";
import { epostDomener, tolkAdresse } from "./adresse";
import { FELLES_ADRESSE } from "./mottak";
import { tilgangsfilter, POSTKASSE_FEIL } from "./postkasse";
import { lagUtdrag, normaliserMessageId } from "./tekst";
import { hentSignaturinfo, lagSignatur } from "../signatur";
import type { LestVedlegg } from "./egneVedlegg";
import { lagKropp } from "./lenker";

// Utgående e-post: starte en ny samtale fra en av postkassene brukeren har tilgang til.

export const MAKS_MOTTAKERE = 50;
export const MAKS_EMNE = 300;
export const MAKS_TEKST = 200_000;

export const MANGLER_MOTTAKER = "Skriv minst én mottaker.";
export const FOR_MANGE_MOTTAKERE = `En e-post kan ha høyst ${MAKS_MOTTAKERE} mottakere.`;
export const MANGLER_INNHOLD = "Skriv et emne eller en melding.";
export const FOR_LANGT_EMNE = `Emnet kan være på høyst ${MAKS_EMNE} tegn.`;
export const FOR_LANG_TEKST = "Meldingen er for lang.";
export const SENDING_IKKE_SATT_OPP = "E-posttjenesten er ikke satt opp.";

// Feil som kan vises til brukeren som de er.
export class Sendefeil extends Error {}

export type UtgaaendeEpost = {
  fra: string;
  til: string[];
  kopi: string[];
  emne: string;
  tekst: string;
  // Samme nøkkel gir samme e-post hos tjenesten, så et dobbeltklikk ikke sender to.
  idempotensNokkel: string;
  // In-Reply-To og References på svar, så mottakerens e-postprogram legger svaret i samme tråd.
  headers?: Record<string, string>;
  // HTML-versjon når meldingen har lenker.
  html?: string | null;
  vedlegg?: Array<{ filnavn: string; mimeType: string; innhold: Buffer }>;
};

export type Avsender = {
  send(epost: UtgaaendeEpost): Promise<{ id: string }>;
  // Message-ID-en tjenesten satte på e-posten, eller null om den ikke er klar ennå.
  hentMessageId(id: string): Promise<string | null>;
};

const ADRESSE = /^[^\s@<>,;"]+@[^\s@<>,;"]+\.[^\s@<>,;".]+$/;

// «a@b.no, Kari <kari@c.no>; d@e.no» gir rene adresser uten duplikater.
// Kaster med en melding som peker på adressen som ikke lot seg tolke.
export function tolkMottakere(raa: string): string[] {
  const adresser: string[] = [];
  for (const del of raa.split(/[,;\n]+/)) {
    if (!del.trim()) continue;
    const { adresse } = tolkAdresse(del);
    if (!ADRESSE.test(adresse) || adresse.length > 254) throw new Sendefeil(`«${del.trim().slice(0, 80)}» er ikke en gyldig e-postadresse.`);
    if (!adresser.includes(adresse)) adresser.push(adresse);
  }
  return adresser;
}

// Navnet mottakeren ser. Felleskassen sender som selskapet.
export function avsendernavn(postkasse: { adresse: string; navn: string }): string {
  const navn = postkasse.adresse === FELLES_ADRESSE ? "Yappuccino AS" : postkasse.navn;
  return navn.replace(/["<>\\\r\n]/g, "").trim() || "Yappuccino AS";
}

export function erUnikhetsbrudd(err: unknown): boolean {
  return typeof err === "object" && err != null && (err as { code?: string }).code === "P2002";
}

// Felles sjekk av mottakere, emne og tekst for alt som sendes.
export function forberedUtgaaende(input: { til: string; kopi: string; emne: string; tekst: string }) {
  const til = tolkMottakere(input.til);
  const kopi = tolkMottakere(input.kopi).filter((a) => !til.includes(a));
  if (til.length === 0) throw new Sendefeil(MANGLER_MOTTAKER);
  if (til.length + kopi.length > MAKS_MOTTAKERE) throw new Sendefeil(FOR_MANGE_MOTTAKERE);

  const emne = input.emne.replace(/\s+/g, " ").trim();
  const melding = input.tekst.replace(/\r\n/g, "\n").trimEnd();
  if (emne.length > MAKS_EMNE) throw new Sendefeil(FOR_LANGT_EMNE);
  if (melding.length > MAKS_TEKST) throw new Sendefeil(FOR_LANG_TEKST);
  return { til, kopi, emne, melding };
}

export async function sendNyEpost(
  prisma: PrismaClient,
  brukerId: number,
  // medSignatur: legg avsenderens signatur under meldingen (standard).
  input: {
    postkasseId: number; til: string; kopi: string; emne: string; tekst: string; nokkel: string; medSignatur?: boolean;
    // Filer brukeren har lagt ved, allerede lest fra lagringen (se egneVedlegg).
    vedlegg?: LestVedlegg[];
  },
  avsender: Avsender,
  naa: Date = new Date()
): Promise<{ tradId: number }> {
  const { til, kopi, emne: emneInn, melding } = forberedUtgaaende(input);
  const vedlegg = input.vedlegg ?? [];
  if (!emneInn && !melding.trim() && vedlegg.length === 0) throw new Sendefeil(MANGLER_INNHOLD);
  const emne = emneInn || "(uten emne)";

  const postkasse = await prisma.postkasse.findFirst({ where: { id: input.postkasseId, ...tilgangsfilter(brukerId) } });
  if (!postkasse) throw new Sendefeil(POSTKASSE_FEIL);

  const fraAdresse = `${postkasse.adresse}@${epostDomener()[0]}`;
  const fraNavn = avsendernavn(postkasse);

  // Signaturen lages her av det som er lagret, så den alltid følger malen.
  const signaturinfo = input.medSignatur === false ? null : await hentSignaturinfo(prisma, brukerId);
  const { tekst, html, ren } = lagKropp(melding, [signaturinfo ? lagSignatur(signaturinfo, fraAdresse) : null]);

  const { id: resendId } = await avsender.send({
    fra: `${fraNavn} <${fraAdresse}>`,
    til,
    kopi,
    emne,
    tekst,
    idempotensNokkel: `ny-epost/${brukerId}/${input.nokkel}`.slice(0, 256),
    html,
    vedlegg: vedlegg.map(({ filnavn, mimeType, innhold }) => ({ filnavn, mimeType, innhold })),
  });

  // Uten Message-ID kan ikke et svar kobles til samtalen. Mangler den nå, hentes den
  // inn senere (fyllInnMessageIder) før neste e-post tas imot.
  let messageId: string | null = null;
  try {
    messageId = normaliserMessageId(await avsender.hentMessageId(resendId));
  } catch (err) {
    console.error("Kunne ikke hente Message-ID for sendt e-post", resendId, err);
  }

  const mottakere = til.join(", ");
  try {
    const trad = await prisma.epostTrad.create({
      data: {
        postkasseId: postkasse.id,
        emne,
        mappe: "sendt",
        ulest: false,
        sistAktivitet: naa,
        sisteFra: `Til: ${mottakere}`.slice(0, 200),
        // Utdraget i lista viser selve meldingen, ikke signaturen.
        utdrag: lagUtdrag(ren.trim() ? ren : tekst, null),
        antall: 1,
        harVedlegg: vedlegg.length > 0,
        eposter: {
          create: {
            postkasseId: postkasse.id,
            retning: "ut",
            resendId,
            messageId,
            fraAdresse,
            fraNavn,
            til: JSON.stringify(til),
            kopi: JSON.stringify(kopi),
            emne,
            tekst,
            html,
            tidspunkt: naa,
            vedlegg: {
              create: vedlegg.map((v) => ({ filnavn: v.filnavn, mimeType: v.mimeType, storrelse: v.storrelse, blobPathname: v.blobPathname })),
            },
          },
        },
      },
      select: { id: true },
    });
    return { tradId: trad.id };
  } catch (err) {
    // Samme sending to ganger (dobbeltklikk): e-posten er alt lagret.
    if (erUnikhetsbrudd(err)) {
      const finnes = await prisma.epost.findFirst({ where: { postkasseId: postkasse.id, resendId }, select: { tradId: true } });
      if (finnes) return { tradId: finnes.tradId };
    }
    // E-posten er sendt, men ble ikke lagret. Det må ikke se ut som om sendingen feilet.
    console.error("Sendt e-post ble ikke lagret", { resendId, postkasseId: postkasse.id, til, emne }, err);
    throw new Sendefeil("E-posten ble sendt, men kunne ikke lagres under Sendt. Ikke send den på nytt.");
  }
}

// Henter Message-ID for sendte e-poster som mangler den. Kjøres før mottak, så et svar
// finner samtalen det hører til.
export async function fyllInnMessageIder(
  prisma: PrismaClient,
  hentMessageId: Avsender["hentMessageId"],
  naa: Date = new Date()
): Promise<number> {
  const siden = new Date(naa.getTime() - 30 * 24 * 60 * 60 * 1000);
  const mangler = await prisma.epost.findMany({
    where: { retning: "ut", messageId: null, resendId: { not: null }, tidspunkt: { gte: siden } },
    orderBy: { tidspunkt: "desc" },
    take: 20,
    select: { id: true, resendId: true },
  });

  let fylt = 0;
  for (const epost of mangler) {
    try {
      const messageId = normaliserMessageId(await hentMessageId(epost.resendId!));
      if (!messageId) continue;
      await prisma.epost.update({ where: { id: epost.id }, data: { messageId } });
      fylt++;
    } catch (err) {
      console.error("Kunne ikke hente Message-ID for sendt e-post", epost.resendId, err);
    }
  }
  return fylt;
}
