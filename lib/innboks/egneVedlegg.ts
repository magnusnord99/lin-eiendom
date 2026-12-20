import { filtypeFor } from "../dokument";
import { Sendefeil } from "./sending";
import {
  FARLIG_FILTYPE, FOR_MANGE_VEDLEGG, MAKS_ANTALL_VEDLEGG, MAKS_VEDLEGG_TOTALT, UGYLDIG_VEDLEGG, VEDLEGG_FOR_STORE,
  erBlokkertFiltype, erEgenVedleggssti,
} from "./vedleggsregler";

export * from "./vedleggsregler";

// Filer brukeren legger ved selv når hen skriver en e-post. Nettleseren laster dem rett
// opp i lagringen (under brukerens egen mappe), og serveren leser dem når e-posten sendes.

export type NyttVedlegg = { sti: string; filnavn: string };
export type LestVedlegg = { filnavn: string; mimeType: string; innhold: Buffer; blobPathname: string; storrelse: number };

// Sjekker listen nettleseren sendte: bare egne filer, rimelige navn og ingen programfiler.
export function tolkNyeVedlegg(raa: unknown, brukerId: number): NyttVedlegg[] {
  if (raa == null) return [];
  if (!Array.isArray(raa)) throw new Sendefeil(UGYLDIG_VEDLEGG);
  if (raa.length > MAKS_ANTALL_VEDLEGG) throw new Sendefeil(FOR_MANGE_VEDLEGG);
  const ut: NyttVedlegg[] = [];
  for (const v of raa) {
    const sti = (v as { sti?: unknown })?.sti;
    const filnavn = (v as { filnavn?: unknown })?.filnavn;
    if (!erEgenVedleggssti(brukerId, sti) || typeof filnavn !== "string") throw new Sendefeil(UGYLDIG_VEDLEGG);
    const navn = filnavn.replace(/[\r\n"\\/]/g, "").trim().slice(0, 200);
    if (navn === "") throw new Sendefeil(UGYLDIG_VEDLEGG);
    if (erBlokkertFiltype(navn) || erBlokkertFiltype(sti)) throw new Sendefeil(FARLIG_FILTYPE);
    if (!ut.some((u) => u.sti === sti)) ut.push({ sti, filnavn: navn });
  }
  return ut;
}

// Innholdstypen et vedlegg sendes med.
export function vedleggstype(filnavn: string): string {
  return filtypeFor(filnavn) ?? "application/octet-stream";
}

// Leser vedleggene fra lagringen og sjekker at de til sammen ikke er for store.
// `alleredeBrukt` er størrelsen på vedlegg som følger med fra før (videresending).
export async function lesNyeVedlegg(
  vedlegg: NyttVedlegg[],
  les: (sti: string) => Promise<Buffer>,
  alleredeBrukt = 0
): Promise<LestVedlegg[]> {
  const ut: LestVedlegg[] = [];
  let sum = alleredeBrukt;
  for (const v of vedlegg) {
    const innhold = await les(v.sti);
    sum += innhold.length;
    if (sum > MAKS_VEDLEGG_TOTALT) throw new Sendefeil(VEDLEGG_FOR_STORE);
    ut.push({ filnavn: v.filnavn, mimeType: vedleggstype(v.filnavn), innhold, blobPathname: v.sti, storrelse: innhold.length });
  }
  return ut;
}
