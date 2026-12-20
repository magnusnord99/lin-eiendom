import type { PrismaClient, Dokument } from "@/app/generated/prisma/client";

export const DOKUMENT_KATEGORIER = ["kontrakt", "faktura", "kvittering", "bilde", "tegning", "annet"] as const;
export type DokumentKategori = (typeof DOKUMENT_KATEGORIER)[number];

export function erGyldigDokumentKategori(verdi: unknown): verdi is DokumentKategori {
  return typeof verdi === "string" && (DOKUMENT_KATEGORIER as readonly string[]).includes(verdi);
}

export const KATEGORI_LABELS: Record<DokumentKategori, string> = {
  kontrakt: "Kontrakt",
  faktura: "Faktura",
  kvittering: "Kvittering",
  bilde: "Bilde",
  tegning: "Tegning",
  annet: "Annet",
};

export const DOKUMENT_FEIL = "Fant ikke dokumentet.";

// ---------- Mapper, filtyper og bildedokumentasjon ----------

// Bilder som dokumenterer det som er gjort (rør, elektrisk, membran) ligger i samme
// tabell som dokumentene, men med egen kategori. De vises under Bilder, ikke Dokumenter.
export const BILDE_KATEGORI = "dokumentasjon";

export const MAKS_FILSTORRELSE = 200_000_000;
export const FIL_FOR_STOR = "Filen er for stor (maks 200 MB).";
export const FILTYPE_FEIL = "Filtypen kan ikke lastes opp.";
export const MAPPE_FEIL = "Ugyldig mappenavn.";
export const BILDE_FEIL = "Fant ikke bildet.";
export const TEKST_FOR_LANG = "Teksten er for lang.";

// Filtyper en boligmappe pleier å inneholde. Alt lastes ned som vedlegg; bare vanlige
// bildeformater vises rett i nettleseren.
export const TILLATTE_FILTYPER: Record<string, string> = {
  pdf: "application/pdf",
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif",
  heic: "image/heic", heif: "image/heif", tif: "image/tiff", tiff: "image/tiff",
  doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  odt: "application/vnd.oasis.opendocument.text", ods: "application/vnd.oasis.opendocument.spreadsheet",
  txt: "text/plain", csv: "text/csv", rtf: "application/rtf",
  dwg: "application/acad", dxf: "application/dxf",
  zip: "application/zip", msg: "application/vnd.ms-outlook", eml: "message/rfc822",
  mp4: "video/mp4", mov: "video/quicktime",
};

export const VISBARE_BILDETYPER = ["image/jpeg", "image/png", "image/webp", "image/gif"];

// Filer som kan åpnes rett i nettleseren med `?vis=1`.
export const kanVises = (mimeType: string) => mimeType === "application/pdf" || VISBARE_BILDETYPER.includes(mimeType);

export function filendelse(navn: string): string {
  const punkt = navn.lastIndexOf(".");
  return punkt <= 0 ? "" : navn.slice(punkt + 1).toLowerCase();
}

// Innholdstypen filen lagres med, ut fra endelsen, eller null når filtypen ikke er tillatt.
export function filtypeFor(navn: string): string | null {
  return TILLATTE_FILTYPER[filendelse(navn)] ?? null;
}

// Systemfiler som følger med når man laster opp en hel mappe.
export function erSystemfil(navn: string): boolean {
  const n = navn.split("/").pop() ?? navn;
  return n.startsWith(".") || n.startsWith("~$") || ["thumbs.db", "desktop.ini"].includes(n.toLowerCase());
}

// Rydder en mappesti: «/Boligmappe//Tegninger/» blir «Boligmappe/Tegninger». Tom sti gir
// null (øverste nivå). Kaster MAPPE_FEIL for stier som peker ut av mappen eller er for lange.
export function normaliserMappe(mappe: unknown): string | null {
  if (mappe == null || mappe === "") return null;
  if (typeof mappe !== "string") throw new Error(MAPPE_FEIL);
  const deler = mappe.replace(/\\/g, "/").split("/").map((d) => d.trim()).filter((d) => d !== "");
  if (deler.length === 0) return null;
  if (deler.length > 12 || deler.some((d) => d === "." || d === ".." || d.length > 100 || /[\x00-\x1f]/.test(d))) throw new Error(MAPPE_FEIL);
  const sti = deler.join("/");
  if (sti.length > 400) throw new Error(MAPPE_FEIL);
  return sti;
}

// Stien alle filene til en bolig ligger under i lagringen.
export const lagringsprefiks = (eiendomId: number) => `dokumenter/eiendom-${eiendomId}/`;

// Lagringsnavn uten tegn som kan skape trøbbel i en sti. Endelsen beholdes.
export function lagringsnavn(navn: string): string {
  const rent = navn.normalize("NFD").replace(/[^a-zA-Z0-9._-]/g, "").slice(-80);
  return rent === "" || rent.startsWith(".") ? `fil${rent}` : rent;
}

// Rommene vi foreslår. Egne navn («Soverom 2», «Bad kjeller») kan skrives inn.
export const STANDARD_ROM = ["Bad", "Kjøkken", "Stue", "Soverom", "Gang", "Vaskerom", "WC", "Bod", "Kjeller", "Loft", "Teknisk rom", "Garasje", "Utvendig"] as const;

export const BILDE_TEMAER = ["elektrisk", "vannror", "avlop", "ventilasjon", "varme", "membran", "konstruksjon", "isolasjon", "for", "underveis", "etter", "annet"] as const;
export type BildeTema = (typeof BILDE_TEMAER)[number];
export const TEMA_LABELS: Record<BildeTema, string> = {
  elektrisk: "Elektrisk", vannror: "Vannrør", avlop: "Avløp", ventilasjon: "Ventilasjon", varme: "Varme",
  membran: "Membran og våtrom", konstruksjon: "Konstruksjon", isolasjon: "Isolasjon",
  for: "Før", underveis: "Underveis", etter: "Etter", annet: "Annet",
};

// Temaene lagres som én tekst skilt med komma, i fast rekkefølge.
export function temaTilTekst(temaer: unknown): string | null {
  if (temaer == null) return null;
  if (!Array.isArray(temaer) || temaer.some((t) => !(BILDE_TEMAER as readonly string[]).includes(t))) throw new Error("Ugyldig tema.");
  const valgt = BILDE_TEMAER.filter((t) => temaer.includes(t));
  return valgt.length === 0 ? null : valgt.join(",");
}

export function temaFraTekst(tekst: string | null): BildeTema[] {
  return tekst == null ? [] : BILDE_TEMAER.filter((t) => tekst.split(",").includes(t));
}

function kortTekst(verdi: unknown, maks: number): string | null {
  if (verdi == null) return null;
  if (typeof verdi !== "string") throw new Error(TEKST_FOR_LANG);
  const tekst = verdi.trim();
  if (tekst.length > maks) throw new Error(TEKST_FOR_LANG);
  return tekst === "" ? null : tekst;
}

export type Bildemerking = { rom: string | null; tema: string | null; beskrivelse: string | null };

// Rydder og sjekker rom, temaer og beskrivelse for et bilde.
export function tolkBildemerking(input: { rom?: unknown; temaer?: unknown; beskrivelse?: unknown }): Bildemerking {
  return { rom: kortTekst(input.rom, 60), tema: temaTilTekst(input.temaer), beskrivelse: kortTekst(input.beskrivelse, 500) };
}

export type BildeRad = {
  id: number;
  navn: string;
  mimeType: string;
  harMiniatyr: boolean;
  rom: string | null;
  temaer: BildeTema[];
  beskrivelse: string | null;
  opprettet: Date;
  opplastetAvNavn: string;
};

export async function hentBilderForEiendom(prisma: PrismaClient, eiendomId: number): Promise<BildeRad[]> {
  const rader = await prisma.dokument.findMany({
    where: { eiendomId, kategori: BILDE_KATEGORI },
    select: {
      id: true, navn: true, mimeType: true, miniatyrPathname: true, rom: true, tema: true, beskrivelse: true, opprettet: true,
      opplastetAvBruker: { select: { navn: true } },
    },
    orderBy: [{ opprettet: "desc" }, { id: "desc" }],
  });
  return rader.map((r) => ({
    id: r.id, navn: r.navn, mimeType: r.mimeType, harMiniatyr: r.miniatyrPathname != null, rom: r.rom, temaer: temaFraTekst(r.tema),
    beskrivelse: r.beskrivelse, opprettet: r.opprettet, opplastetAvNavn: r.opplastetAvBruker.navn,
  }));
}

// Endrer rom, temaer og beskrivelse på et dokumentasjonsbilde.
export async function oppdaterBildemerking(prisma: PrismaClient, id: number, merking: Bildemerking): Promise<void> {
  if (!Number.isInteger(id) || id <= 0) throw new Error(BILDE_FEIL);
  const resultat = await prisma.dokument.updateMany({ where: { id, kategori: BILDE_KATEGORI }, data: merking });
  if (resultat.count === 0) throw new Error(BILDE_FEIL);
}

// True når en fil med denne lagringsstien alt er registrert.
export async function erRegistrert(prisma: PrismaClient, blobPathname: string): Promise<boolean> {
  return (await prisma.dokument.count({ where: { blobPathname } })) > 0;
}

export async function opprettDokument(
  prisma: PrismaClient,
  input: {
    eiendomId: number;
    delprosjektId?: number;
    kategori: DokumentKategori | typeof BILDE_KATEGORI;
    navn: string;
    blobPathname: string;
    mimeType: string;
    storrelse: number;
    opplastetAvBrukerId: number;
    mappe?: string | null;
    rom?: string | null;
    tema?: string | null;
    beskrivelse?: string | null;
    miniatyrPathname?: string | null;
  }
): Promise<Dokument> {
  return prisma.dokument.create({
    data: {
      eiendomId: input.eiendomId,
      delprosjektId: input.delprosjektId,
      kategori: input.kategori,
      navn: input.navn,
      blobPathname: input.blobPathname,
      mimeType: input.mimeType,
      storrelse: input.storrelse,
      opplastetAvBrukerId: input.opplastetAvBrukerId,
      mappe: input.mappe ?? null,
      rom: input.rom ?? null,
      tema: input.tema ?? null,
      beskrivelse: input.beskrivelse ?? null,
      miniatyrPathname: input.miniatyrPathname ?? null,
    },
  });
}

export async function hentDokumenterForEiendom(
  prisma: PrismaClient,
  eiendomId: number
): Promise<
  Array<{
    id: number;
    kategori: string;
    navn: string;
    mimeType: string;
    storrelse: number;
    opprettet: Date;
    mappe: string | null;
    harMiniatyr: boolean;
    delprosjektId: number | null;
    delprosjektNavn: string | null;
    opplastetAvBrukerId: number;
    opplastetAvNavn: string;
  }>
> {
  // Dokumentasjonsbildene har sin egen side.
  const rader = await prisma.dokument.findMany({
    where: { eiendomId, kategori: { not: BILDE_KATEGORI } },
    select: {
      id: true,
      mappe: true,
      miniatyrPathname: true,
      kategori: true,
      navn: true,
      mimeType: true,
      storrelse: true,
      opprettet: true,
      delprosjektId: true,
      opplastetAvBrukerId: true,
      delprosjekt: { select: { navn: true } },
      opplastetAvBruker: { select: { navn: true } },
    },
    orderBy: { opprettet: "desc" },
  });

  return rader.map((rad) => ({
    id: rad.id,
    kategori: rad.kategori,
    navn: rad.navn,
    mimeType: rad.mimeType,
    storrelse: rad.storrelse,
    opprettet: rad.opprettet,
    mappe: rad.mappe,
    harMiniatyr: rad.miniatyrPathname != null,
    delprosjektId: rad.delprosjektId,
    delprosjektNavn: rad.delprosjekt?.navn ?? null,
    opplastetAvBrukerId: rad.opplastetAvBrukerId,
    opplastetAvNavn: rad.opplastetAvBruker.navn,
  }));
}

export async function hentDokumentForNedlasting(
  prisma: PrismaClient,
  id: number
): Promise<{ blobPathname: string; mimeType: string; navn: string; miniatyrPathname: string | null } | null> {
  const rad = await prisma.dokument.findUnique({
    where: { id },
    select: { blobPathname: true, mimeType: true, navn: true, miniatyrPathname: true },
  });

  return rad ?? null;
}

export async function slettDokumentRad(prisma: PrismaClient, id: number): Promise<{ blobPathname: string }> {
  const rad = await prisma.dokument.findUnique({ where: { id }, select: { blobPathname: true } });

  if (!rad) {
    throw new Error(DOKUMENT_FEIL);
  }

  await prisma.dokument.delete({ where: { id } });

  return { blobPathname: rad.blobPathname };
}

export async function hentDelprosjektEiendomId(prisma: PrismaClient, delprosjektId: number): Promise<number | null> {
  const rad = await prisma.delprosjekt.findUnique({ where: { id: delprosjektId }, select: { eiendomId: true } });
  return rad?.eiendomId ?? null;
}

export async function harDokumenter(prisma: PrismaClient, eiendomId: number): Promise<boolean> {
  return (await prisma.dokument.count({ where: { eiendomId } })) > 0;
}

// Kategorien vi foreslår ut fra filnavnet.
export function gjettKategori(filnavn: string, mimeType: string): DokumentKategori {
  const n = filnavn.toLowerCase();
  if (/faktura|invoice|regning/.test(n)) return "faktura";
  if (/kvittering|receipt|kvitt/.test(n)) return "kvittering";
  if (/kontrakt|avtale|contract|agreement|kjøpekontrakt|leiekontrakt/.test(n)) return "kontrakt";
  if (/tegning|plantegning|fasade|snitt|\.dwg$|\.dxf$/.test(n)) return "tegning";
  if (mimeType.startsWith("image/")) return "bilde";
  return "annet";
}
