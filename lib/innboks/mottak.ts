import type { PrismaClient } from "@/app/generated/prisma/client";
import { epostDomener, lokalDel, tolkAdresse } from "./adresse";
import { lagUtdrag, normaliserMessageId, tolkReferanser } from "./tekst";

export const FELLES_ADRESSE = "post";

export type InnkommendeVedlegg = {
  id: string;
  filnavn: string;
  mimeType: string;
  storrelse: number;
  contentId: string | null;
  innebygd: boolean;
};

export type InnkommendeEpost = {
  resendId: string;
  fra: string;
  til: string[];
  kopi: string[];
  blindkopi: string[];
  // Adressene e-posten faktisk ble levert til, når tjenesten oppgir det.
  mottattFor: string[];
  svarTil: string | null;
  emne: string;
  tekst: string | null;
  html: string | null;
  messageId: string | null;
  inReplyTo: string | null;
  referanser: string | null;
  autentisering: unknown;
  tidspunkt: Date;
  vedlegg: InnkommendeVedlegg[];
};

// Lagrer ett vedlegg og returnerer hvor det ligger, eller null hvis det ikke gikk.
export type LagreVedlegg = (
  epost: Pick<InnkommendeEpost, "resendId">,
  vedlegg: Pick<InnkommendeVedlegg, "id" | "filnavn" | "mimeType" | "storrelse">
) => Promise<string | null>;

function erUnikhetsbrudd(err: unknown): boolean {
  return typeof err === "object" && err != null && (err as { code?: string }).code === "P2002";
}

// Postkassene en e-post skal legges i. Adresser uten egen postkasse havner i
// felleskassen, som opprettes ved behov.
async function finnPostkasser(prisma: PrismaClient, epost: InnkommendeEpost): Promise<number[]> {
  const domener = epostDomener();
  const adresser = epost.mottattFor.length > 0 ? epost.mottattFor : [...epost.til, ...epost.kopi, ...epost.blindkopi];
  const lokale = [...new Set(adresser.map((a) => lokalDel(a, domener)).filter((l): l is string => l != null))];

  const treff = lokale.length > 0 ? await prisma.postkasse.findMany({ where: { adresse: { in: lokale } } }) : [];
  const ider = new Set(treff.map((p) => p.id));

  const utenPostkasse = lokale.some((l) => !treff.some((p) => p.adresse === l));
  if (ider.size === 0 || utenPostkasse) {
    const felles = await prisma.postkasse.upsert({
      where: { adresse: FELLES_ADRESSE },
      update: {},
      create: { adresse: FELLES_ADRESSE, navn: "Felles" },
    });
    ider.add(felles.id);
  }
  return [...ider];
}

// Legger en innkommende e-post i riktige postkasser og tråder. Trygg å kjøre flere
// ganger for samme e-post: det som alt er lagret, hoppes over.
export async function mottaEpost(
  prisma: PrismaClient,
  epost: InnkommendeEpost,
  lagreVedlegg: LagreVedlegg
): Promise<{ lagret: number }> {
  const postkasseIder = await finnPostkasser(prisma, epost);

  const finnes = await prisma.epost.findMany({
    where: { resendId: epost.resendId, postkasseId: { in: postkasseIder } },
    select: { postkasseId: true },
  });
  const mangler = postkasseIder.filter((id) => !finnes.some((f) => f.postkasseId === id));
  if (mangler.length === 0) return { lagret: 0 };

  // Filene lagres én gang og deles av postkassene. Feiler lagringen, tas e-posten
  // likevel imot, og vedlegget kan hentes på nytt senere.
  const lagringssted = new Map<string, string | null>();
  for (const vedlegg of epost.vedlegg) {
    try {
      lagringssted.set(vedlegg.id, await lagreVedlegg(epost, vedlegg));
    } catch (err) {
      console.error("Kunne ikke lagre vedlegg", vedlegg.id, "for e-post", epost.resendId, err);
      lagringssted.set(vedlegg.id, null);
    }
  }

  const fra = tolkAdresse(epost.fra);
  const messageId = normaliserMessageId(epost.messageId);
  const inReplyTo = normaliserMessageId(epost.inReplyTo);
  const referanser = tolkReferanser(epost.referanser);
  const forgjengere = [...new Set([...(inReplyTo ? [inReplyTo] : []), ...referanser])];
  const utdrag = lagUtdrag(epost.tekst, epost.html);
  const harVedlegg = epost.vedlegg.some((v) => !v.innebygd);
  const emne = epost.emne?.trim() || "(uten emne)";

  let lagret = 0;
  for (const postkasseId of mangler) {
    try {
      await prisma.$transaction(async (tx) => {
        const forrige =
          forgjengere.length > 0
            ? await tx.epost.findFirst({
                where: { postkasseId, messageId: { in: forgjengere } },
                orderBy: { tidspunkt: "desc" },
                select: { trad: true },
              })
            : null;

        let tradId: number;
        if (forrige) {
          const trad = forrige.trad;
          const nyest = epost.tidspunkt >= trad.sistAktivitet;
          await tx.epostTrad.update({
            where: { id: trad.id },
            data: {
              // Et nytt svar henter tråden fram igjen, men aldri ut av spam.
              mappe: trad.mappe === "spam" ? "spam" : "innboks",
              ulest: true,
              antall: { increment: 1 },
              harVedlegg: trad.harVedlegg || harVedlegg,
              ...(nyest ? { sistAktivitet: epost.tidspunkt, sisteFra: fra.navn ?? fra.adresse, utdrag } : {}),
            },
          });
          tradId = trad.id;
        } else {
          const trad = await tx.epostTrad.create({
            data: {
              postkasseId,
              emne,
              sistAktivitet: epost.tidspunkt,
              sisteFra: fra.navn ?? fra.adresse,
              utdrag,
              antall: 1,
              harVedlegg,
            },
          });
          tradId = trad.id;
        }

        await tx.epost.create({
          data: {
            tradId,
            postkasseId,
            retning: "inn",
            resendId: epost.resendId,
            messageId,
            inReplyTo,
            referanser: referanser.length > 0 ? referanser.join(" ") : null,
            fraAdresse: fra.adresse,
            fraNavn: fra.navn,
            til: JSON.stringify(epost.til),
            kopi: JSON.stringify(epost.kopi),
            svarTil: epost.svarTil,
            emne,
            tekst: epost.tekst,
            html: epost.html,
            autentisering: epost.autentisering == null ? null : JSON.stringify(epost.autentisering),
            tidspunkt: epost.tidspunkt,
            vedlegg: {
              create: epost.vedlegg.map((v) => ({
                filnavn: v.filnavn,
                mimeType: v.mimeType,
                storrelse: v.storrelse,
                blobPathname: lagringssted.get(v.id) ?? null,
                resendVedleggId: v.id,
                contentId: v.contentId,
                innebygd: v.innebygd,
              })),
            },
          },
        });
      });
      lagret++;
    } catch (err) {
      // To samtidige leveranser av samme e-post: den andre har alt lagret den.
      if (!erUnikhetsbrudd(err)) throw err;
    }
  }

  return { lagret };
}
