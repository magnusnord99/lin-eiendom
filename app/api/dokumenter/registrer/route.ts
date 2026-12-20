import { NextRequest, NextResponse } from "next/server";
import { del, head } from "@vercel/blob";
import { krevInnloggetSesjon } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { sikreMapper } from "@/lib/dokumentmappe";
import {
  BILDE_KATEGORI, FILTYPE_FEIL, FIL_FOR_STOR, MAKS_FILSTORRELSE, MAPPE_FEIL, TEKST_FOR_LANG,
  erGyldigDokumentKategori, erRegistrert, filtypeFor, hentDelprosjektEiendomId, lagringsprefiks, normaliserMappe, opprettDokument, tolkBildemerking,
} from "@/lib/dokument";

const UGYLDIG = (melding: string, status = 400) => NextResponse.json({ error: melding }, { status });

async function fjern(...stier: Array<string | null>) {
  for (const sti of stier) {
    if (!sti) continue;
    try {
      await del(sti);
    } catch (err) {
      console.error("Kunne ikke rydde opp opplastet fil:", sti, err);
    }
  }
}

// Registrerer en fil som nettleseren har lastet rett opp i lagringen. Tjeneren stoler
// ikke på det nettleseren sier om filen: stien må ligge under boligens mappe, og
// størrelsen leses fra lagringen.
export async function POST(req: NextRequest) {
  const bruker = await krevInnloggetSesjon();
  if (!bruker) return NextResponse.json({ error: "Ikke autorisert" }, { status: 401 });

  let raa: Record<string, unknown>;
  try {
    raa = (await req.json()) as Record<string, unknown>;
  } catch {
    return UGYLDIG("Ugyldig forespørsel.");
  }

  const eiendomId = raa.eiendomId;
  if (typeof eiendomId !== "number" || !Number.isInteger(eiendomId) || eiendomId <= 0) return UGYLDIG("Ugyldig eiendomId.");
  const prefiks = lagringsprefiks(eiendomId);
  const underPrefiks = (sti: unknown): sti is string =>
    typeof sti === "string" && sti.startsWith(prefiks) && sti.length > prefiks.length && !sti.slice(prefiks.length).includes("/") && !sti.includes("..");

  const pathname = raa.pathname;
  if (!underPrefiks(pathname)) return UGYLDIG("Ugyldig sti.");
  const miniatyrPathname = raa.miniatyrPathname == null ? null : raa.miniatyrPathname;
  if (miniatyrPathname != null && !underPrefiks(miniatyrPathname)) return UGYLDIG("Ugyldig sti.");

  const navn = typeof raa.navn === "string" ? raa.navn.trim() : "";
  if (navn === "" || navn.length > 255) return UGYLDIG("Filen mangler navn.");
  // Navnet filen lastes ned med må ha samme filtype som det som ble lagret.
  const mimeType = filtypeFor(navn);
  if (mimeType == null || filtypeFor(pathname) !== mimeType) return UGYLDIG(FILTYPE_FEIL);

  const erBilde = raa.kategori === BILDE_KATEGORI;
  if (!erBilde && !erGyldigDokumentKategori(raa.kategori)) return UGYLDIG("Ugyldig kategori.");
  if (erBilde && !mimeType.startsWith("image/")) return UGYLDIG("Bare bilder kan lastes opp som dokumentasjon.");
  if (!mimeType.startsWith("image/") && miniatyrPathname != null) return UGYLDIG("Ugyldig forespørsel.");

  let mappe: string | null, merking;
  try {
    mappe = erBilde ? null : normaliserMappe(raa.mappe);
    merking = erBilde ? tolkBildemerking({ rom: raa.rom, temaer: raa.temaer, beskrivelse: raa.beskrivelse }) : null;
  } catch (err) {
    const melding = err instanceof Error ? err.message : "";
    return UGYLDIG([MAPPE_FEIL, TEKST_FOR_LANG, "Ugyldig tema."].includes(melding) ? melding : "Ugyldig forespørsel.");
  }

  let delprosjektId: number | undefined;
  if (raa.delprosjektId != null) {
    if (typeof raa.delprosjektId !== "number" || !Number.isInteger(raa.delprosjektId)) return UGYLDIG("Ugyldig delprosjektId.");
    if ((await hentDelprosjektEiendomId(prisma, raa.delprosjektId)) !== eiendomId) return UGYLDIG("Delprosjektet tilhører ikke den angitte eiendommen.");
    delprosjektId = raa.delprosjektId;
  }

  if (!(await prisma.bolig.findUnique({ where: { id: eiendomId }, select: { id: true } }))) return UGYLDIG("Fant ikke eiendommen.", 404);
  if (await erRegistrert(prisma, pathname)) return UGYLDIG("Filen er allerede registrert.", 409);

  let storrelse: number;
  try {
    storrelse = (await head(pathname)).size;
  } catch {
    return UGYLDIG("Fant ikke den opplastede filen.", 404);
  }
  if (storrelse > MAKS_FILSTORRELSE) {
    await fjern(pathname, miniatyrPathname);
    return UGYLDIG(FIL_FOR_STOR, 413);
  }

  try {
    await sikreMapper(prisma, eiendomId, mappe);
    const dokument = await opprettDokument(prisma, {
      eiendomId, delprosjektId, kategori: erBilde ? BILDE_KATEGORI : (raa.kategori as never), navn, blobPathname: pathname, mimeType, storrelse,
      opplastetAvBrukerId: parseInt(bruker.id, 10), mappe, miniatyrPathname, ...(merking ?? {}),
    });
    return NextResponse.json({ id: dokument.id }, { status: 201 });
  } catch (err) {
    await fjern(pathname, miniatyrPathname);
    console.error("Feil ved registrering av dokument:", err);
    return NextResponse.json({ error: "Kunne ikke lagre dokumentet. Prøv igjen." }, { status: 500 });
  }
}
