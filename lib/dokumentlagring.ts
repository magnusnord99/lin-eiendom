import { randomUUID } from "node:crypto";
import { del, head, issueSignedToken, presignUrl } from "@vercel/blob";
import type { PrismaClient } from "@/app/generated/prisma/client";
import {
  BILDE_KATEGORI, DOKUMENT_FEIL, FILTYPE_FEIL, FIL_FOR_STOR, MAKS_FILSTORRELSE, MAPPE_FEIL, TEKST_FOR_LANG,
  erGyldigDokumentKategori, erRegistrert, filtypeFor, hentDelprosjektEiendomId, hentDokumentForNedlasting, lagringsnavn, lagringsprefiks,
  normaliserMappe, opprettDokument, slettDokumentRad, tolkBildemerking,
} from "./dokument";
import { sikreMapper } from "./dokumentmappe";

// Dokumenter og fillagringen sett under ett. Brukes av API-rutene og av MCP-verktøyene,
// så reglene er de samme. (lib/dokument.ts brukes også i nettleseren og kjenner ikke lagringen.)

// En feil som kan vises til brukeren, med HTTP-statusen ruten skal svare med.
export class LagringFeil extends Error {
  constructor(melding: string, readonly status = 400) {
    super(melding);
  }
}

// Fjerner filer som ikke skal bli liggende. Feiler det, er det bare søppel som blir igjen.
export async function fjernFiler(...stier: Array<string | null>) {
  for (const sti of stier) {
    if (!sti) continue;
    try {
      await del(sti);
    } catch (err) {
      console.error("Kunne ikke rydde opp opplastet fil:", sti, err);
    }
  }
}

// Registrerer en fil som er lastet rett opp i lagringen. Vi stoler ikke på det klienten
// sier om filen: stien må ligge under boligens mappe, og størrelsen leses fra lagringen.
export async function registrerOpplastetFil(prisma: PrismaClient, brukerId: number, raa: Record<string, unknown>): Promise<{ id: number }> {
  const eiendomId = raa.eiendomId;
  if (typeof eiendomId !== "number" || !Number.isInteger(eiendomId) || eiendomId <= 0) throw new LagringFeil("Ugyldig eiendomId.");
  const prefiks = lagringsprefiks(eiendomId);
  const underPrefiks = (sti: unknown): sti is string =>
    typeof sti === "string" && sti.startsWith(prefiks) && sti.length > prefiks.length && !sti.slice(prefiks.length).includes("/") && !sti.includes("..");

  const pathname = raa.pathname;
  if (!underPrefiks(pathname)) throw new LagringFeil("Ugyldig sti.");
  const miniatyrPathname = raa.miniatyrPathname == null ? null : raa.miniatyrPathname;
  if (miniatyrPathname != null && !underPrefiks(miniatyrPathname)) throw new LagringFeil("Ugyldig sti.");

  const navn = typeof raa.navn === "string" ? raa.navn.trim() : "";
  if (navn === "" || navn.length > 255) throw new LagringFeil("Filen mangler navn.");
  // Navnet filen lastes ned med må ha samme filtype som det som ble lagret.
  const mimeType = filtypeFor(navn);
  if (mimeType == null || filtypeFor(pathname) !== mimeType) throw new LagringFeil(FILTYPE_FEIL);

  const erBilde = raa.kategori === BILDE_KATEGORI;
  if (!erBilde && !erGyldigDokumentKategori(raa.kategori)) throw new LagringFeil("Ugyldig kategori.");
  if (erBilde && !mimeType.startsWith("image/")) throw new LagringFeil("Bare bilder kan lastes opp som dokumentasjon.");
  if (!mimeType.startsWith("image/") && miniatyrPathname != null) throw new LagringFeil("Ugyldig forespørsel.");

  let mappe: string | null, merking;
  try {
    mappe = erBilde ? null : normaliserMappe(raa.mappe);
    merking = erBilde ? tolkBildemerking({ rom: raa.rom, temaer: raa.temaer, beskrivelse: raa.beskrivelse }) : null;
  } catch (err) {
    const melding = err instanceof Error ? err.message : "";
    throw new LagringFeil([MAPPE_FEIL, TEKST_FOR_LANG, "Ugyldig tema."].includes(melding) ? melding : "Ugyldig forespørsel.");
  }

  let delprosjektId: number | undefined;
  if (raa.delprosjektId != null) {
    if (typeof raa.delprosjektId !== "number" || !Number.isInteger(raa.delprosjektId)) throw new LagringFeil("Ugyldig delprosjektId.");
    if ((await hentDelprosjektEiendomId(prisma, raa.delprosjektId)) !== eiendomId) throw new LagringFeil("Delprosjektet tilhører ikke den angitte eiendommen.");
    delprosjektId = raa.delprosjektId;
  }

  if (!(await prisma.bolig.findUnique({ where: { id: eiendomId }, select: { id: true } }))) throw new LagringFeil("Fant ikke eiendommen.", 404);
  if (await erRegistrert(prisma, pathname)) throw new LagringFeil("Filen er allerede registrert.", 409);

  let storrelse: number;
  try {
    storrelse = (await head(pathname)).size;
  } catch {
    throw new LagringFeil("Fant ikke den opplastede filen.", 404);
  }
  if (storrelse > MAKS_FILSTORRELSE) {
    await fjernFiler(pathname, miniatyrPathname);
    throw new LagringFeil(FIL_FOR_STOR, 413);
  }

  try {
    await sikreMapper(prisma, eiendomId, mappe);
    const dokument = await opprettDokument(prisma, {
      eiendomId, delprosjektId, kategori: erBilde ? BILDE_KATEGORI : (raa.kategori as never), navn, blobPathname: pathname, mimeType, storrelse,
      opplastetAvBrukerId: brukerId, mappe, miniatyrPathname, ...(merking ?? {}),
    });
    return { id: dokument.id };
  } catch (err) {
    await fjernFiler(pathname, miniatyrPathname);
    console.error("Feil ved registrering av dokument:", err);
    throw new LagringFeil("Kunne ikke lagre dokumentet. Prøv igjen.", 500);
  }
}

const DOKUMENT_SLETTEFEIL = "Kunne ikke slette dokumentet fra lagring. Prøv igjen.";

// Sletter filen og så raden. Rekkefølgen er bindende: feiler slettingen i lagringen,
// beholdes raden. En rad som peker på en levende fil kan ryddes opp i, men en fil som
// ingen rad peker på er usynlig.
export async function slettDokumentMedFil(prisma: PrismaClient, id: number): Promise<{ navn: string }> {
  const dokument = await hentDokumentForNedlasting(prisma, id);
  if (!dokument) throw new LagringFeil(DOKUMENT_FEIL, 404);

  try {
    await del(dokument.blobPathname);
  } catch (error) {
    console.error("Kunne ikke slette Blob-objekt:", dokument.blobPathname, error);
    throw new LagringFeil(DOKUMENT_SLETTEFEIL, 502);
  }

  await slettDokumentRad(prisma, id);

  // Forhåndsbildet er bare en kopi. Blir det liggende igjen, gjør det ingen skade.
  await fjernFiler(dokument.miniatyrPathname);
  return { navn: dokument.navn };
}

// ---------- Midlertidige adresser, for klienter uten innlogget nettleser ----------

export const OPPLASTING_VARIGHET_MS = 60 * 60_000;
export const LESING_VARIGHET_MS = 10 * 60_000;

// Stier med en tilfeldig del, så de ikke kan gjettes.
export const nyDokumentsti = (eiendomId: number, filnavn: string) => `${lagringsprefiks(eiendomId)}${randomUUID()}-${lagringsnavn(filnavn)}`;
export const kvitteringsprefiks = (brukerId: number) => `midlertidig/kvitteringer/bruker-${brukerId}/`;
export const nyKvitteringssti = (brukerId: number, filnavn: string) => `${kvitteringsprefiks(brukerId)}${randomUUID()}-${lagringsnavn(filnavn)}`;

// Adressen gjelder bare denne ene stien og bare skriving av en ny fil.
export async function lagOpplastingsadresse(pathname: string, maksByte: number): Promise<{ adresse: string; utloper: Date }> {
  const validUntil = Date.now() + OPPLASTING_VARIGHET_MS;
  const token = await issueSignedToken({ pathname, operations: ["put"], validUntil, maximumSizeInBytes: maksByte });
  const { presignedUrl } = await presignUrl(token, { pathname, operation: "put", access: "private", validUntil, maximumSizeInBytes: maksByte, allowOverwrite: false });
  return { adresse: presignedUrl, utloper: new Date(validUntil) };
}

export async function lagLeseadresse(pathname: string): Promise<{ adresse: string; utloper: Date }> {
  const validUntil = Date.now() + LESING_VARIGHET_MS;
  const token = await issueSignedToken({ pathname, operations: ["get"], validUntil });
  const { presignedUrl } = await presignUrl(token, { pathname, operation: "get", access: "private", validUntil });
  return { adresse: presignedUrl, utloper: new Date(validUntil) };
}
