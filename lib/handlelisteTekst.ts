// Rene hjelpere for handlelisten, trygge å bruke i nettleseren.

export const MAKS_VARETEKST = 2000;
export const MAKS_VARER_PER_GANG = 100;

export const TOM_VARE = "Skriv hva som skal kjøpes.";
export const LANG_VARE = `Teksten kan være på høyst ${MAKS_VARETEKST} tegn.`;
export const FOR_MANGE_VARER = `Du kan legge til høyst ${MAKS_VARER_PER_GANG} varer om gangen.`;
export const UGYLDIG_DATO = "Ugyldig dato.";
export const VARE_FINNES_IKKE = "Varen finnes ikke lenger. Noen andre kan ha slettet den.";

export type VareVisning = {
  id: number;
  dato: string;
  tekst: string;
  rekkefolge: number;
  kjopt: boolean;
  kjoptAv: string | null;
  lagtTilAv: string | null;
};

export type Handleliste = {
  dato: string;
  varer: VareVisning[];
  // Varer fra tidligere dager som aldri ble kjøpt. Bare fylt ut for dagens liste.
  tidligere: VareVisning[];
};

// En regex alene godtar 2026-13-01 og 2026-02-31, så datoen sendes gjennom `Date`.
export function erGyldigDato(verdi: unknown): verdi is string {
  if (typeof verdi !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(verdi)) return false;
  const dato = new Date(`${verdi}T00:00:00.000Z`);
  return !Number.isNaN(dato.getTime()) && dato.toISOString().slice(0, 10) === verdi;
}

export function validerVaretekst(tekst: unknown): string | null {
  if (typeof tekst !== "string" || tekst.trim() === "") return TOM_VARE;
  if (tekst.trim().length > MAKS_VARETEKST) return LANG_VARE;
  return null;
}

// Limer man inn en liste, blir hver linje en vare. Punkttegn og nummerering foran tas bort.
export function delOppVarer(tekst: string): string[] {
  return tekst
    .split(/\r?\n/)
    .map((linje) => linje.replace(/^\s*(?:[-*•–]|\d+[.)]|\[[ xX]?\])\s+/, "").trim())
    .filter((linje) => linje !== "");
}

const LENKE = /https?:\/\/[^\s<>"]+[^\s<>".,:;!?)\]}']/i;
const LENKE_UTEN_PROTOKOLL = /(?:^|\s)((?:www\.)?[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}\/[^\s<>"]*[^\s<>".,:;!?)\]}'])/i;

export type TolketVare = {
  // Teksten som vises. Er varen bare en lenke, er det nettstedets navn.
  etikett: string;
  url: string | null;
  domene: string | null;
};

// Navnet tas fra adressen slik den ble skrevet, så «montér.no» ikke vises som «xn--montr-esa.no».
function domeneFra(url: string): string | null {
  try {
    if (!new URL(url).hostname) return null;
  } catch {
    return null;
  }
  // «https://bruker@side.no» skal vises som side.no.
  const vert = url.replace(/^https?:\/\//i, "").split(/[/?#]/)[0].replace(/^.*@/, "").split(":")[0].toLowerCase();
  return vert.replace(/^www\./, "") || null;
}

// Finner en nettadresse i varen. «Gipsplate https://…» gir etiketten «Gipsplate».
// En adresse uten https:// godtas bare med en sti, så «4x40.no» i fritekst ikke blir en lenke ved et uhell.
export function tolkVare(tekst: string): TolketVare {
  const ren = tekst.trim();
  let url: string | null = null;
  let funnet = "";
  const medProtokoll = ren.match(LENKE);
  if (medProtokoll) {
    funnet = medProtokoll[0];
    url = funnet;
  } else {
    const uten = ren.match(LENKE_UTEN_PROTOKOLL);
    if (uten) {
      funnet = uten[1];
      url = `https://${funnet}`;
    }
  }
  const domene = url ? domeneFra(url) : null;
  if (!url || !domene) return { etikett: ren, url: null, domene: null };
  const rest = ren
    .replace(funnet, " ")
    .replace(/\s+/g, " ")
    .replace(/^[\s\-–:|]+|[\s\-–:|]+$/g, "")
    .trim();
  return { etikett: rest || domene, url, domene };
}
