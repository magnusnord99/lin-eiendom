// Rene hjelpere for handlelisten, trygge å bruke i nettleseren.

export const MAKS_VARETEKST = 2000;
export const MAKS_VARER_PER_GANG = 100;

export const TOM_VARE = "Skriv hva som skal kjøpes.";
export const LANG_VARE = `Teksten kan være på høyst ${MAKS_VARETEKST} tegn.`;
export const FOR_MANGE_VARER = `Du kan legge til høyst ${MAKS_VARER_PER_GANG} varer om gangen.`;
export const UGYLDIG_DATO = "Ugyldig dato.";
export const VARE_FINNES_IKKE = "Varen finnes ikke lenger. Noen andre kan ha slettet den.";
export const MAKS_NAVN = 60;
export const TOMT_NAVN = "Skriv et navn.";
export const LANGT_NAVN = `Navnet kan være på høyst ${MAKS_NAVN} tegn.`;
export const LISTE_FINNES_IKKE = "Lista finnes ikke lenger. Noen andre kan ha slettet den.";
export const LISTE_IKKE_TOM = "Lista har varer. Slett eller flytt dem først.";
export const BUTIKK_FINNES_IKKE = "Butikken finnes ikke lenger. Noen andre kan ha slettet den.";
export const BUTIKK_FINNES = "Det finnes allerede en butikk med det navnet.";

export const FORSTE_LISTE = "Handletur 1";
export const UTEN_BUTIKK = "Uten butikk";

export type VareVisning = {
  id: number;
  dato: string;
  tekst: string;
  rekkefolge: number;
  kjopt: boolean;
  kjoptAv: string | null;
  lagtTilAv: string | null;
  // Lista varen står i. Null bare når dagen ikke har noen lagret liste ennå.
  listeId: number | null;
  butikkId: number | null;
  butikk: string | null;
};

// En liste på dagen. id er null for den tenkte første lista på en dag uten lagrede lister.
export type ListeVisning = { id: number | null; navn: string };

export type ButikkVisning = { id: number; navn: string };

export type Handleliste = {
  dato: string;
  lister: ListeVisning[];
  // Alle varene på dagen, i alle listene.
  varer: VareVisning[];
  // Varer fra tidligere dager som aldri ble kjøpt. Bare fylt ut for dagens liste.
  tidligere: VareVisning[];
  // Alle lagrede butikker, sist brukt først.
  butikker: ButikkVisning[];
};

export function validerNavn(navn: unknown): string | null {
  if (typeof navn !== "string" || navn.trim() === "") return TOMT_NAVN;
  if (navn.trim().length > MAKS_NAVN) return LANGT_NAVN;
  return null;
}

// «  Coop   Obs » og «coop obs» er samme butikk.
export function navnNokkel(navn: string): string {
  return navn.trim().replace(/\s+/g, " ").toLocaleLowerCase("nb-NO");
}

export function ryddNavn(navn: string): string {
  return navn.trim().replace(/\s+/g, " ");
}

// Neste ledige «Handletur N» etter listene som finnes.
export function nesteListenavn(navn: string[]): string {
  const brukt = new Set(navn.map((n) => n.trim().toLocaleLowerCase("nb-NO")));
  for (let n = navn.length + 1; ; n++) if (!brukt.has(`handletur ${n}`)) return `Handletur ${n}`;
}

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

export const UGYLDIG_LENKE = "Lenken ser ikke ut som en nettadresse.";

// Gjør det som skrives i lenkefeltet om til en adresse. «byggmakker.no/p/1» får https:// foran.
// Gir null for et tomt felt og UGYLDIG_LENKE for noe som ikke er en nettadresse.
export function rensLenke(lenke: string): string | null | typeof UGYLDIG_LENKE {
  const ren = lenke.trim();
  if (ren === "") return null;
  if (/\s/.test(ren)) return UGYLDIG_LENKE;
  const url = /^https?:\/\//i.test(ren) ? ren : `https://${ren.replace(/^\/+/, "")}`;
  try {
    const host = new URL(url).hostname;
    if (!host.includes(".")) return UGYLDIG_LENKE;
  } catch {
    return UGYLDIG_LENKE;
  }
  // Adressen må gjenkjennes som lenke når teksten leses igjen.
  return tolkVare(url).url === url ? url : UGYLDIG_LENKE;
}

// Tittel og lenke blir én varetekst, «Tittel https://…», slik tolkVare leser den.
// Gir en feilmelding i stedet når lenken ikke er gyldig.
export function settSammenVare(tittel: string, lenke: string): { tekst: string } | { feil: string } {
  const url = rensLenke(lenke);
  if (url === UGYLDIG_LENKE) return { feil: UGYLDIG_LENKE };
  const ren = tittel.trim().replace(/\s+/g, " ");
  if (url === null) return { tekst: ren };
  if (tolkVare(ren).url) return { feil: "Tittelen har allerede en lenke. Ta den bort fra tittelen." };
  return { tekst: ren ? `${ren} ${url}` : url };
}

// Det motsatte av settSammenVare, for redigering: «Gipsplate https://…» gir tittel og lenke hver for seg.
export function delVare(tekst: string): { tittel: string; lenke: string } {
  const { etikett, url, domene } = tolkVare(tekst);
  if (!url) return { tittel: tekst, lenke: "" };
  return { tittel: etikett === domene ? "" : etikett, lenke: url };
}
