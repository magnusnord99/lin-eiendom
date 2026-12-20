// Regler for vedlegg brukeren legger ved selv. Brukes både i nettleseren og på serveren.
import { filendelse, lagringsnavn } from "../dokument";

// Alle vedleggene på én e-post til sammen. E-posttjenesten tar 40 MB etter koding,
// og koding gjør filene en tredjedel større.
export const MAKS_VEDLEGG_TOTALT = 25_000_000;
export const MAKS_ANTALL_VEDLEGG = 20;
export const VEDLEGG_FOR_STORE = "Vedleggene er for store (over 25 MB til sammen). Del dem i flere e-poster.";
export const FOR_MANGE_VEDLEGG = `En e-post kan ha høyst ${MAKS_ANTALL_VEDLEGG} vedlegg.`;
export const UGYLDIG_VEDLEGG = "Et av vedleggene er ugyldig. Fjern det og legg det ved på nytt.";
export const FARLIG_FILTYPE = "Programfiler kan ikke sendes som vedlegg.";

// Filer som kan kjøre kode hos mottakeren. E-postprogrammer blokkerer dem uansett.
const BLOKKERTE = new Set([
  "exe", "bat", "cmd", "com", "scr", "pif", "msi", "msp", "vbs", "vbe", "js", "jse", "wsf", "wsh",
  "ps1", "psm1", "jar", "lnk", "reg", "hta", "cpl", "app", "dll", "sh",
]);

export function erBlokkertFiltype(navn: string): boolean {
  return BLOKKERTE.has(filendelse(navn));
}

// Mappen i lagringen der en bruker kan laste opp vedlegg.
export const vedleggsprefiks = (brukerId: number) => `epost-ut/bruker-${brukerId}/`;

// Stien et nytt vedlegg lastes opp til. Brukes i nettleseren.
export function vedleggssti(brukerId: number, filnavn: string): string {
  const tilfeldig = Math.random().toString(36).slice(2, 10);
  return `${vedleggsprefiks(brukerId)}${Date.now()}-${tilfeldig}-${lagringsnavn(filnavn)}`;
}

// True når stien er en fil brukeren selv har lastet opp som vedlegg.
export function erEgenVedleggssti(brukerId: number, sti: unknown): sti is string {
  const prefiks = vedleggsprefiks(brukerId);
  if (typeof sti !== "string" || !sti.startsWith(prefiks)) return false;
  const navn = sti.slice(prefiks.length);
  return navn !== "" && !navn.includes("/") && !navn.includes("..") && navn.length <= 200;
}

