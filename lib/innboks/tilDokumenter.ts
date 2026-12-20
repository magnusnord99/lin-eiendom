import type { PrismaClient } from "@/app/generated/prisma/client";
import {
  BILDE_KATEGORI, FILTYPE_FEIL, MAPPE_FEIL, TEKST_FOR_LANG,
  erGyldigDokumentKategori, filtypeFor, lagringsnavn, lagringsprefiks, normaliserMappe, tolkBildemerking,
} from "../dokument";

export { gjettKategori } from "../dokument";
import { hentVedlegg } from "./postkasse";

// Vedlegg fra en e-post lagres i boligens dokumenter (eller som bildedokumentasjon).
// Filen kopieres, så dokumentet lever videre selv om e-posten slettes, og omvendt.

export const VEDLEGG_IKKE_FUNNET = "Fant ikke vedlegget.";
export const BOLIG_IKKE_FUNNET = "Fant ikke boligen.";
export const BARE_BILDER = "Bare bilder kan lagres som bildedokumentasjon.";
export const KJENTE_LAGREFEIL = [VEDLEGG_IKKE_FUNNET, BOLIG_IKKE_FUNNET, BARE_BILDER, FILTYPE_FEIL, MAPPE_FEIL, TEKST_FOR_LANG, "Ugyldig tema.", "Ugyldig kategori."];

// Feil som nevner filen den gjelder.
export class Lagrefeil extends Error {}

// Kopierer filen i lagringen og gir tilbake størrelsen.
export type KopierFil = (fra: string, til: string, mimeType: string) => Promise<number>;
// Henter et vedlegg som ikke ble lagret ved mottak. True når det gikk.
export type HentPaaNytt = (vedleggId: number) => Promise<boolean>;

export type LagreInput = {
  vedleggIder: number[];
  eiendomId: number;
  // «dokument» havner under Dokumenter, «bilde» under Bilder (dokumentasjon per rom).
  som: "dokument" | "bilde";
  kategori?: unknown;
  mappe?: unknown;
  rom?: unknown;
  temaer?: unknown;
  beskrivelse?: unknown;
};

// Boligen e-posten trolig handler om: den som er nevnt i emnet eller teksten
// (tittel som «KJV12» eller gateadressen), ellers null.
export function foreslaaBolig(boliger: Array<{ id: number; tittel: string; adresse: string }>, tekst: string): number | null {
  const norm = (s: string) => s.toLowerCase().normalize("NFC").replace(/\s+/g, " ").trim();
  const t = norm(tekst);
  const kompakt = t.replace(/\s/g, "");
  let beste: { id: number; lengde: number } | null = null;
  for (const b of boliger) {
    for (const navn of [b.tittel, b.adresse]) {
      const n = norm(navn);
      if (n.length < 3) continue;
      const treff = t.includes(n) || (n.replace(/\s/g, "").length >= 4 && kompakt.includes(n.replace(/\s/g, "")));
      if (treff && (!beste || n.length > beste.lengde)) beste = { id: b.id, lengde: n.length };
    }
  }
  return beste?.id ?? null;
}

export async function lagreVedleggIDokumenter(
  prisma: PrismaClient,
  brukerId: number,
  input: LagreInput,
  kopier: KopierFil,
  hentPaaNytt: HentPaaNytt | null,
  tilfeldig: () => string = () => Math.random().toString(36).slice(2, 10)
): Promise<Array<{ vedleggId: number; dokumentId: number }>> {
  const ider = [...new Set(input.vedleggIder)].filter((id) => Number.isInteger(id) && id > 0);
  if (ider.length === 0 || ider.length > 50) throw new Error(VEDLEGG_IKKE_FUNNET);
  if (!Number.isInteger(input.eiendomId) || input.eiendomId <= 0) throw new Error(BOLIG_IKKE_FUNNET);
  if (!(await prisma.bolig.findUnique({ where: { id: input.eiendomId }, select: { id: true } }))) throw new Error(BOLIG_IKKE_FUNNET);

  const erBilde = input.som === "bilde";
  if (!erBilde && !erGyldigDokumentKategori(input.kategori)) throw new Error("Ugyldig kategori.");
  const mappe = erBilde ? null : normaliserMappe(input.mappe);
  const merking = erBilde ? tolkBildemerking({ rom: input.rom, temaer: input.temaer, beskrivelse: input.beskrivelse }) : null;

  // Sjekk alle før noe kopieres, så det ikke blir halvveis.
  const vedlegg = [];
  for (const id of ider) {
    const v = await hentVedlegg(prisma, brukerId, id);
    if (!v || v.innebygd) throw new Error(VEDLEGG_IKKE_FUNNET);
    const mimeType = filtypeFor(v.filnavn);
    if (mimeType == null) throw new Lagrefeil(`«${v.filnavn}» har en filtype som ikke kan lagres i dokumenter.`);
    if (erBilde && !mimeType.startsWith("image/")) throw new Lagrefeil(`«${v.filnavn}» er ikke et bilde. ${BARE_BILDER}`);
    vedlegg.push({ ...v, mimeType });
  }

  const resultat: Array<{ vedleggId: number; dokumentId: number }> = [];
  for (const v of vedlegg) {
    // Et dobbeltklikk lagrer ikke samme vedlegg to ganger i samme bolig.
    const finnes = await prisma.dokument.findFirst({
      where: { epostVedleggId: v.id, eiendomId: input.eiendomId, kategori: erBilde ? BILDE_KATEGORI : { not: BILDE_KATEGORI } },
      select: { id: true },
    });
    if (finnes) {
      resultat.push({ vedleggId: v.id, dokumentId: finnes.id });
      continue;
    }

    let kilde = v.blobPathname;
    if (!kilde && hentPaaNytt && (await hentPaaNytt(v.id))) {
      kilde = (await prisma.epostVedlegg.findUnique({ where: { id: v.id }, select: { blobPathname: true } }))?.blobPathname ?? null;
    }
    if (!kilde) throw new Lagrefeil(`«${v.filnavn}» er ikke lagret og kunne ikke hentes på nytt.`);

    const mal = `${lagringsprefiks(input.eiendomId)}${Date.now()}-${tilfeldig()}-${lagringsnavn(v.filnavn)}`;
    const storrelse = await kopier(kilde, mal, v.mimeType);
    const dokument = await prisma.dokument.create({
      data: {
        eiendomId: input.eiendomId,
        kategori: erBilde ? BILDE_KATEGORI : (input.kategori as string),
        navn: v.filnavn.slice(0, 255),
        blobPathname: mal,
        mimeType: v.mimeType,
        storrelse,
        mappe,
        ...(merking ?? {}),
        epostVedleggId: v.id,
        opplastetAvBrukerId: brukerId,
      },
      select: { id: true },
    });
    resultat.push({ vedleggId: v.id, dokumentId: dokument.id });
  }
  return resultat;
}

export type Lagring = { eiendomId: number; tittel: string; mappe: string | null; bilde: boolean };

// Hvor vedleggene alt er lagret, så det kan stå «Lagret i KJV12» ved filen.
export async function hentLagringer(prisma: PrismaClient, vedleggIder: number[]): Promise<Record<number, Lagring[]>> {
  if (vedleggIder.length === 0) return {};
  const rader = await prisma.dokument.findMany({
    where: { epostVedleggId: { in: vedleggIder } },
    select: { epostVedleggId: true, eiendomId: true, mappe: true, kategori: true, eiendom: { select: { tittel: true } } },
    orderBy: { id: "asc" },
  });
  const ut: Record<number, Lagring[]> = {};
  for (const r of rader) {
    if (r.epostVedleggId == null) continue;
    const liste = (ut[r.epostVedleggId] ??= []);
    const lagring = { eiendomId: r.eiendomId, tittel: r.eiendom.tittel, mappe: r.mappe, bilde: r.kategori === BILDE_KATEGORI };
    if (!liste.some((l) => l.eiendomId === lagring.eiendomId && l.mappe === lagring.mappe && l.bilde === lagring.bilde)) liste.push(lagring);
  }
  return ut;
}

// Boligene man kan lagre i, med mappene de har, til valget i appen.
export async function hentBoligvalg(prisma: PrismaClient): Promise<Array<{ id: number; tittel: string; adresse: string; mapper: string[] }>> {
  const [boliger, mapper] = await Promise.all([
    prisma.bolig.findMany({ select: { id: true, tittel: true, adresse: true, aktiv: true, status: true }, orderBy: [{ aktiv: "desc" }, { tittel: "asc" }] }),
    prisma.dokument.findMany({
      where: { mappe: { not: null }, kategori: { not: BILDE_KATEGORI } },
      select: { eiendomId: true, mappe: true },
      distinct: ["eiendomId", "mappe"],
    }),
  ]);
  const perBolig = new Map<number, Set<string>>();
  for (const m of mapper) {
    if (!m.mappe) continue;
    const sett = perBolig.get(m.eiendomId) ?? new Set<string>();
    // Overmappene tas med, så «Boligmappe» kan velges selv om alt ligger i undermapper.
    const deler = m.mappe.split("/");
    for (let i = 1; i <= deler.length; i++) sett.add(deler.slice(0, i).join("/"));
    perBolig.set(m.eiendomId, sett);
  }
  return boliger.map((b) => ({
    id: b.id,
    tittel: b.tittel,
    adresse: b.adresse,
    mapper: [...(perBolig.get(b.id) ?? [])].sort((a, c) => a.localeCompare(c, "nb")),
  }));
}
