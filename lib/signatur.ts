import type { PrismaClient } from "@/app/generated/prisma/client";

// E-postsignaturen følger én fast mal for alle. Hver bruker velger bare rollen sin og
// legger inn telefonnummeret; navnet hentes fra profilen og adressen fra postkassen
// e-posten sendes fra.

export const FIRMANAVN = "Yappuccino AS";
export const NETTSIDE = "yappucci.no";

export const SIGNATUR_TITLER = [
  "Daglig leder",
  "Styreleder",
  "Partner",
  "Prosjektleder",
  "Eiendomsutvikler",
  "Økonomiansvarlig",
  "Prosjektmedarbeider",
  "Håndverker",
] as const;

export const TITTEL_FEIL = "Rollen kan være på høyst 60 tegn.";
export const TELEFON_FEIL = "Skriv et gyldig telefonnummer, f.eks. 912 34 567.";

export type Signaturinfo = { navn: string; tittel: string | null; telefon: string | null };

// Rydder rollen. Tom = ingen rolle i signaturen.
export function normaliserTittel(raa: unknown): string | null {
  if (raa == null) return null;
  if (typeof raa !== "string") throw new Error(TITTEL_FEIL);
  if (/[<>\r\n]/.test(raa)) throw new Error(TITTEL_FEIL);
  const tittel = raa.replace(/\s+/g, " ").trim();
  if (tittel.length > 60) throw new Error(TITTEL_FEIL);
  return tittel === "" ? null : tittel;
}

// Gir telefonnummeret på fast form: norske nummer som «+47 912 34 567» (mobil) eller
// «+47 22 33 44 55», utenlandske som «+46 701234567». Tomt = ikke noe nummer.
export function normaliserTelefon(raa: unknown): string | null {
  if (raa == null) return null;
  if (typeof raa !== "string") throw new Error(TELEFON_FEIL);
  const tekst = raa.trim();
  if (tekst === "") return null;
  if (!/^[+0-9][0-9 ().-]*$/.test(tekst)) throw new Error(TELEFON_FEIL);

  let sifre = tekst.replace(/[^0-9]/g, "");
  if (tekst.startsWith("+")) {
    // Har allerede landskode.
  } else if (sifre.startsWith("00")) {
    sifre = sifre.slice(2);
  } else if (sifre.length === 8) {
    sifre = `47${sifre}`;
  } else {
    throw new Error(TELEFON_FEIL);
  }

  if (sifre.startsWith("47")) {
    const lokalt = sifre.slice(2);
    if (!/^[2-9][0-9]{7}$/.test(lokalt)) throw new Error(TELEFON_FEIL);
    const gruppert = /^[49]/.test(lokalt)
      ? `${lokalt.slice(0, 3)} ${lokalt.slice(3, 5)} ${lokalt.slice(5)}`
      : `${lokalt.slice(0, 2)} ${lokalt.slice(2, 4)} ${lokalt.slice(4, 6)} ${lokalt.slice(6)}`;
    return `+47 ${gruppert}`;
  }
  if (sifre.length < 8 || sifre.length > 15 || sifre.startsWith("0")) throw new Error(TELEFON_FEIL);
  // Landskoden kan ikke skilles sikkert fra resten uten en tabell; vi beholder mellomrommet brukeren satte etter den.
  const etterPluss = tekst.slice(1).trim();
  const kode = /^([0-9]{1,3})[ (.-]/.exec(etterPluss)?.[1];
  return kode ? `+${kode} ${sifre.slice(kode.length)}` : `+${sifre}`;
}

// Selve malen. Samme tekst vises som forhåndsvisning og legges under e-posten.
export function lagSignatur(info: Signaturinfo, avsenderadresse: string): string {
  const linjer = [
    info.navn.trim(),
    info.tittel ? `${info.tittel} | ${FIRMANAVN}` : FIRMANAVN,
    ...(info.telefon ? [`Tlf: ${info.telefon}`] : []),
    `${avsenderadresse} | ${NETTSIDE}`,
  ];
  return linjer.join("\n");
}

// Meldingen med signaturen under, skilt med en tom linje.
export function medSignatur(tekst: string, signatur: string): string {
  const kropp = tekst.trimEnd();
  return kropp === "" ? signatur : `${kropp}\n\n${signatur}`;
}

export async function hentSignaturinfo(prisma: PrismaClient, brukerId: number): Promise<Signaturinfo | null> {
  if (!Number.isInteger(brukerId) || brukerId <= 0) return null;
  const bruker = await prisma.adminUser.findUnique({
    where: { id: brukerId },
    select: { navn: true, signaturTittel: true, signaturTelefon: true },
  });
  return bruker ? { navn: bruker.navn, tittel: bruker.signaturTittel, telefon: bruker.signaturTelefon } : null;
}

export async function oppdaterSignatur(prisma: PrismaClient, brukerId: number, input: { tittel: unknown; telefon: unknown }): Promise<void> {
  const data = { signaturTittel: normaliserTittel(input.tittel), signaturTelefon: normaliserTelefon(input.telefon) };
  const { count } = await prisma.adminUser.updateMany({ where: { id: brukerId }, data });
  if (count === 0) throw new Error("Fant ikke brukeren.");
}
