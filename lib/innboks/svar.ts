import type { PrismaClient } from "@/app/generated/prisma/client";
import { epostDomener, lokalDel } from "./adresse";
import { tilgangsfilter, TRAD_FEIL } from "./postkasse";
import {
  avsendernavn, erUnikhetsbrudd, forberedUtgaaende, Sendefeil, MANGLER_INNHOLD,
  type Avsender,
} from "./sending";
import { htmlTilTekst, lagUtdrag, normaliserMessageId, tolkReferanser } from "./tekst";
import { hentSignaturinfo, lagSignatur } from "../signatur";
import type { LestVedlegg } from "./egneVedlegg";
import { lagKropp } from "./lenker";

// Svar, svar alle og videresending av en e-post brukeren har tilgang til.

export const SVARTYPER = ["svar", "svarAlle", "videresend"] as const;
export type Svartype = (typeof SVARTYPER)[number];

export function erSvartype(verdi: unknown): verdi is Svartype {
  return typeof verdi === "string" && (SVARTYPER as readonly string[]).includes(verdi);
}

// Vedlegg som videresendes, til sammen. Tjenesten tar inntil 40 MB per e-post.
export const MAKS_VIDERESENDT_VEDLEGG = 25_000_000;
export const VEDLEGG_FOR_STORE = "Vedleggene er for store til å videresendes (over 25 MB til sammen).";
export const VEDLEGG_MANGLER = "Et av vedleggene er ikke lagret og kan ikke videresendes. Hent det på nytt først.";

// Leser innholdet i et lagret vedlegg.
export type LesVedlegg = (blobPathname: string) => Promise<Buffer>;

const OSLO = "Europe/Oslo";
const datoTid = new Intl.DateTimeFormat("nb-NO", { timeZone: OSLO, dateStyle: "long", timeStyle: "short" });

type Original = {
  fraNavn: string | null;
  fraAdresse: string;
  til: string;
  kopi: string;
  svarTil: string | null;
  emne: string;
  tekst: string | null;
  html: string | null;
  tidspunkt: Date;
  retning: string;
};

function lesListe(json: string): string[] {
  try {
    const verdi: unknown = JSON.parse(json);
    return Array.isArray(verdi) ? verdi.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

const avsender = (o: Original) => (o.fraNavn ? `${o.fraNavn} <${o.fraAdresse}>` : o.fraAdresse);

// Teksten i originalen, også når den bare kom som HTML.
function originalTekst(o: Original): string {
  const tekst = o.tekst?.trim() ? o.tekst : o.html ? htmlTilTekst(o.html) : "";
  return tekst
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.replace(/[ \t]+$/g, ""))
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// «Re: Visning», men ikke «Re: Re: Visning».
export function svarEmne(emne: string): string {
  return /^\s*(re|sv|aw)\s*:/i.test(emne) ? emne.trim() : `Re: ${emne.trim()}`;
}

export function videresendEmne(emne: string): string {
  return /^\s*(fwd?|vs|wg)\s*:/i.test(emne) ? emne.trim() : `Fwd: ${emne.trim()}`;
}

// Originalen sitert under svaret, slik e-postprogrammer gjør.
export function lagSitat(o: Original): string {
  const linjer = originalTekst(o).split("\n").map((l) => (l === "" ? ">" : `> ${l}`));
  return `${datoTid.format(o.tidspunkt)} skrev ${avsender(o)}:\n${linjer.join("\n")}`;
}

export function lagVideresending(o: Original): string {
  const til = lesListe(o.til);
  const kopi = lesListe(o.kopi);
  return [
    "---------- Videresendt e-post ----------",
    `Fra: ${avsender(o)}`,
    `Dato: ${datoTid.format(o.tidspunkt)}`,
    `Emne: ${o.emne}`,
    ...(til.length > 0 ? [`Til: ${til.join(", ")}`] : []),
    ...(kopi.length > 0 ? [`Kopi: ${kopi.join(", ")}`] : []),
    "",
    originalTekst(o),
  ].join("\n");
}

// Hvem et svar skal gå til. Adressene våre (postkassene) tas aldri med, så ingen svarer seg selv.
export function foreslaaMottakere(o: Original, type: Svartype, domener: string[] = epostDomener()): { til: string[]; kopi: string[] } {
  if (type === "videresend") return { til: [], kopi: [] };
  const egen = (a: string) => lokalDel(a, domener) != null;
  // Svar på noe vi selv sendte, går til dem vi sendte det til.
  const hoved = o.retning === "ut" ? lesListe(o.til) : [o.svarTil?.trim() || o.fraAdresse];
  const til = [...new Set(hoved.map((a) => a.toLowerCase()))].filter((a) => !egen(a));
  if (type === "svar") return { til, kopi: [] };

  const andre = o.retning === "ut" ? [] : lesListe(o.til);
  const flereTil = [...new Set(andre.map((a) => a.toLowerCase()))].filter((a) => !egen(a) && !til.includes(a));
  const kopi = [...new Set(lesListe(o.kopi).map((a) => a.toLowerCase()))].filter((a) => !egen(a) && !til.includes(a) && !flereTil.includes(a));
  return { til: [...til, ...flereTil], kopi };
}

// E-posten det svares på, med samtalen og postkassen. Null om brukeren ikke har tilgang.
export async function hentSvargrunnlag(prisma: PrismaClient, brukerId: number, epostId: number) {
  if (!Number.isInteger(epostId) || epostId <= 0) return null;
  return prisma.epost.findFirst({
    where: { id: epostId, postkasse: tilgangsfilter(brukerId) },
    include: { trad: true, postkasse: true, vedlegg: { where: { innebygd: false }, orderBy: { id: "asc" } } },
  });
}

export async function sendSvar(
  prisma: PrismaClient,
  brukerId: number,
  input: {
    epostId: number;
    type: Svartype;
    til: string;
    kopi: string;
    emne: string;
    tekst: string;
    nokkel: string;
    medSignatur?: boolean;
    // Ta med originalen sitert under svaret (standard).
    medOriginal?: boolean;
    // Filer brukeren har lagt ved selv, allerede lest.
    vedlegg?: LestVedlegg[];
    // Videresendte vedlegg brukeren har tatt bort.
    utenVedlegg?: number[];
  },
  sender: Avsender,
  lesVedlegg: LesVedlegg,
  naa: Date = new Date()
): Promise<{ tradId: number }> {
  if (!erSvartype(input.type)) throw new Sendefeil("Ugyldig svartype.");
  const original = await hentSvargrunnlag(prisma, brukerId, input.epostId);
  if (!original) throw new Sendefeil(TRAD_FEIL);

  const { til, kopi, emne: emneInn, melding } = forberedUtgaaende(input);
  const videresend = input.type === "videresend";
  const egne = input.vedlegg ?? [];
  if (!melding.trim() && !videresend && input.medOriginal === false && egne.length === 0) throw new Sendefeil(MANGLER_INNHOLD);
  const emne = emneInn || (videresend ? videresendEmne(original.emne) : svarEmne(original.emne));

  const postkasse = original.postkasse;
  const fraAdresse = `${postkasse.adresse}@${epostDomener()[0]}`;
  const fraNavn = avsendernavn(postkasse);

  const signaturinfo = input.medSignatur === false ? null : await hentSignaturinfo(prisma, brukerId);
  const originalDel = videresend ? lagVideresending(original) : input.medOriginal === false ? "" : lagSitat(original);
  const { tekst, html, ren } = lagKropp(melding, [signaturinfo ? lagSignatur(signaturinfo, fraAdresse) : null, originalDel]);

  // Tråding: svaret peker på e-posten det svarer på og alt før den.
  const forrigeId = normaliserMessageId(original.messageId);
  const referanser = forrigeId ? [...tolkReferanser(original.referanser).filter((r) => r !== forrigeId), forrigeId] : [];
  const headers =
    !videresend && forrigeId
      ? { "In-Reply-To": `<${forrigeId}>`, References: referanser.map((r) => `<${r}>`).join(" ") }
      : undefined;

  // Vedleggene følger med når e-posten videresendes.
  const vedlegg: LestVedlegg[] = [];
  const egneStorrelse = egne.reduce((sum, v) => sum + v.storrelse, 0);
  if (videresend) {
    const utenVedlegg = new Set(input.utenVedlegg ?? []);
    const medfolgende = original.vedlegg.filter((v) => !utenVedlegg.has(v.id));
    if (medfolgende.reduce((sum, v) => sum + v.storrelse, 0) + egneStorrelse > MAKS_VIDERESENDT_VEDLEGG) throw new Sendefeil(VEDLEGG_FOR_STORE);
    for (const v of medfolgende) {
      if (!v.blobPathname) throw new Sendefeil(VEDLEGG_MANGLER);
      const innhold = await lesVedlegg(v.blobPathname);
      vedlegg.push({ filnavn: v.filnavn, mimeType: v.mimeType, innhold, blobPathname: v.blobPathname, storrelse: innhold.length });
    }
  }
  vedlegg.push(...egne);
  if (vedlegg.reduce((sum, v) => sum + v.storrelse, 0) > MAKS_VIDERESENDT_VEDLEGG) throw new Sendefeil(VEDLEGG_FOR_STORE);

  const { id: resendId } = await sender.send({
    fra: `${fraNavn} <${fraAdresse}>`,
    til,
    kopi,
    emne,
    tekst,
    idempotensNokkel: `${input.type}/${brukerId}/${input.epostId}/${input.nokkel}`.slice(0, 256),
    headers,
    html,
    vedlegg: vedlegg.map(({ filnavn, mimeType, innhold }) => ({ filnavn, mimeType, innhold })),
  });

  let messageId: string | null = null;
  try {
    messageId = normaliserMessageId(await sender.hentMessageId(resendId));
  } catch (err) {
    console.error("Kunne ikke hente Message-ID for sendt e-post", resendId, err);
  }

  const epostData = {
    postkasseId: postkasse.id,
    retning: "ut",
    resendId,
    messageId,
    inReplyTo: videresend ? null : forrigeId,
    referanser: !videresend && referanser.length > 0 ? referanser.join(" ") : null,
    fraAdresse,
    fraNavn,
    til: JSON.stringify(til),
    kopi: JSON.stringify(kopi),
    emne,
    tekst,
    html,
    tidspunkt: naa,
    vedlegg: {
      // Kopien i Sendt peker på de samme filene som originalen.
      create: vedlegg.map((v) => ({ filnavn: v.filnavn, mimeType: v.mimeType, storrelse: v.storrelse, blobPathname: v.blobPathname })),
    },
  };
  const utdrag = lagUtdrag(ren.trim() ? ren : tekst, null);

  try {
    if (videresend) {
      const trad = await prisma.epostTrad.create({
        data: {
          postkasseId: postkasse.id,
          emne,
          mappe: "sendt",
          ulest: false,
          sistAktivitet: naa,
          sisteFra: `Til: ${til.join(", ")}`.slice(0, 200),
          utdrag,
          antall: 1,
          harVedlegg: vedlegg.length > 0,
          eposter: { create: epostData },
        },
        select: { id: true },
      });
      return { tradId: trad.id };
    }

    // Svaret legges i samme samtale, som blir stående i mappen den er i.
    await prisma.$transaction([
      prisma.epost.create({ data: { ...epostData, tradId: original.tradId } }),
      prisma.epostTrad.update({
        where: { id: original.tradId },
        data: { sistAktivitet: naa, utdrag, antall: { increment: 1 }, ulest: false, ...(vedlegg.length > 0 ? { harVedlegg: true } : {}) },
      }),
    ]);
    return { tradId: original.tradId };
  } catch (err) {
    if (erUnikhetsbrudd(err)) {
      const finnes = await prisma.epost.findFirst({ where: { postkasseId: postkasse.id, resendId }, select: { tradId: true } });
      if (finnes) return { tradId: finnes.tradId };
    }
    console.error("Sendt svar ble ikke lagret", { resendId, postkasseId: postkasse.id, til, emne }, err);
    throw new Sendefeil("E-posten ble sendt, men kunne ikke lagres under Sendt. Ikke send den på nytt.");
  }
}
