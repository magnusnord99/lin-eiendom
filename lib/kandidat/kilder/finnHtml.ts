import { parse, type HTMLElement } from "node-html-parser";
import type { KandidatFakta, KandidatUtkast } from "../kandidat";
import { tolkTallMedEnhet } from "./tall";
import {
  STRENG_ETIKETT, TALL_ETIKETT, TALL_PERIODE, lagUtkast, lesEnergimerke, renStreng, splittAdresse, tomtUtkast,
  type EtikettFelt, type TallFelt,
} from "./felles";

// Leser en FINN-annonse (HTML) til et utkast. Ren funksjon: ingen nett, ingen kjøring av sidens skript.
// Hvert felt leses først fra data-testid og deretter fra etiketten (<dt>Etikett</dt><dd>verdi</dd>).

const MAKS_TEGN = 5_000_000;

const TALL_TESTID: Record<TallFelt, string> = {
  prisantydning: "pricing-incicative-price", // skrivefeilen er FINNs
  omkostninger: "pricing-registration-charge",
  kommunaleAvgAar: "pricing-municipal-fees",
  eiendomsskattAar: "pricing-estate-tax",
  formuesverdi: "pricing-tax-value",
  fellesgjeld: "pricing-joint-debt",
  felleskostMnd: "pricing-common-monthly-cost",
  soverom: "info-bedrooms",
  rom: "info-rooms",
  braI: "info-usable-i-area",
  bra: "info-usable-area",
  tomteareal: "info-plot-area",
  byggeaar: "info-construction-year",
};
const STRENG_TESTID: Record<Exclude<EtikettFelt, "energimerke">, string> = {
  boligtype: "info-property-type",
  eieform: "info-ownership-type",
};

function tekstAv(el: HTMLElement): string {
  return renStreng(el.text);
}

function medTestid(rot: HTMLElement, id: string): HTMLElement | null {
  return rot.querySelector(`[data-testid="${id}"]`);
}

// Verdien i et felt: <dd> hvis det finnes, ellers siste underelement (pris-feltet har etikett og verdi som to span).
function feltTekst(el: HTMLElement): string {
  const dd = el.querySelector("dd");
  if (dd) return tekstAv(dd);
  const barn = el.childNodes.filter((n) => (n as HTMLElement).tagName) as HTMLElement[];
  return tekstAv(barn.length > 0 ? barn[barn.length - 1] : el);
}

function etikettTekst(rot: HTMLElement, etikett: string): string | null {
  const onsket = etikett.toLowerCase();
  for (const dt of rot.querySelectorAll("dt")) {
    if (tekstAv(dt).replace(/:$/, "").toLowerCase() !== onsket) continue;
    const neste = dt.nextElementSibling;
    if (neste && neste.tagName?.toLowerCase() === "dd") return tekstAv(neste);
  }
  return null;
}

function kandidater(rot: HTMLElement, testid: string, etikett: string): string[] {
  const ut: string[] = [];
  const el = medTestid(rot, testid);
  if (el) ut.push(feltTekst(el));
  const ved = etikettTekst(rot, etikett);
  if (ved) ut.push(ved);
  return ut;
}

function lesTall(rot: HTMLElement, felt: TallFelt): number | null {
  for (const t of kandidater(rot, TALL_TESTID[felt], TALL_ETIKETT[felt])) {
    const tall = tolkTallMedEnhet(t, TALL_PERIODE[felt] ?? null);
    if (tall !== null) return tall;
  }
  return null;
}

function lesStreng(rot: HTMLElement, felt: keyof typeof STRENG_TESTID): string | null {
  return kandidater(rot, STRENG_TESTID[felt], STRENG_ETIKETT[felt]).find((t) => t !== "") ?? null;
}

function lesEnergi(rot: HTMLElement): string | null {
  const el = medTestid(rot, "energy-label");
  if (el) {
    for (const merke of el.querySelectorAll("[aria-label]")) {
      const bokstav = lesEnergimerke(merke.getAttribute("aria-label") ?? "");
      if (bokstav) return bokstav;
    }
    const bokstav = lesEnergimerke(feltTekst(el));
    if (bokstav) return bokstav;
  }
  const ved = etikettTekst(rot, STRENG_ETIKETT.energimerke);
  return ved ? lesEnergimerke(ved) : null;
}

function lesAdresse(rot: HTMLElement): Partial<KandidatFakta> {
  const el = medTestid(rot, "object-address");
  if (el && tekstAv(el)) return splittAdresse(tekstAv(el));
  const kart = medTestid(rot, "map-link")?.getAttribute("aria-label");
  const treff = kart ? /^Åpne kart for (.+)$/.exec(renStreng(kart)) : null;
  return treff ? splittAdresse(treff[1]) : {};
}

function lesTittel(rot: HTMLElement): string | null {
  const el = medTestid(rot, "object-title");
  if (!el) return null;
  const h1 = el.querySelector("h1");
  return tekstAv(h1 ?? el) || null;
}

function lesBeskrivelse(rot: HTMLElement): string | null {
  const el = medTestid(rot, "om boligen");
  if (!el) return null;
  const omrade = el.querySelector(".description-area");
  let ren: string;
  if (omrade) {
    ren = parse(omrade.innerHTML.replace(/<br\s*\/?>/gi, "\n")).text;
  } else {
    el.querySelectorAll("h1, h2, h3").forEach((h) => h.remove());
    ren = el.text;
  }
  const tekst = ren
    .split("\n")
    .map(renStreng)
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return tekst || null;
}

// Bildeadresser fra images.finncdn.no i <img>-taggene, alltid i 1280 piksler bredde. Logoer, megler-
// og bedriftsbilder hoppes over.
function lesBilder(rot: HTMLElement): string[] {
  const funnet = new Set<string>();
  for (const img of rot.querySelectorAll("img")) {
    if (/megler|logo/i.test(img.getAttribute("alt") ?? "")) continue;
    const kilder = ["src", "srcset", "data-src", "data-srcset"].map((a) => img.getAttribute(a) ?? "").join(" ");
    for (const treff of kilder.matchAll(/https:\/\/images\.finncdn\.no\/dynamic\/\d+w\/([^\s,"'\\]+)/g)) {
      const sti = treff[1];
      if (/^logo\//.test(sti) || sti.includes("companyprofile")) continue;
      funnet.add(`https://images.finncdn.no/dynamic/1280w/${sti}`);
    }
  }
  return [...funnet];
}

// Koordinatene står bare i sidens innebygde data og i kartlenkene, aldri som synlig tekst. De leses som
// tekst med regulære uttrykk; skriptet kjøres aldri.
function lesKoordinater(html: string): { lat: number; lng: number } | null {
  const mønstre = [
    /lat=(-?\d{1,2}\.\d+)(?:&amp;|&|\\+u0026)l(?:ng|on)=(-?\d{1,3}\.\d+)/,
    /"lat\\*"\s*,\s*(-?\d{1,2}\.\d+)\s*,\s*\\?"lng\\*"\s*,\s*(-?\d{1,3}\.\d+)/,
  ];
  for (const mønster of mønstre) {
    const treff = mønster.exec(html);
    if (!treff) continue;
    const lat = Number(treff[1]);
    const lng = Number(treff[2]);
    if (Math.abs(lat) <= 90 && Math.abs(lng) <= 180) return { lat, lng };
  }
  return null;
}

function lesFinnkode(rot: HTMLElement): string | null {
  const info = medTestid(rot, "object-info");
  const kilde = info ? info.text : rot.text;
  return /FINN-kode[\s:]{0,20}(\d{6,12})/i.exec(kilde)?.[1] ?? null;
}

const TALLFELT = Object.keys(TALL_TESTID) as TallFelt[];

function tolk(html: string): KandidatUtkast {
  if (typeof html !== "string" || html.trim() === "") return tomtUtkast();
  const tekst = html.length > MAKS_TEGN ? html.slice(0, MAKS_TEGN) : html;
  const rot = parse(tekst);

  const fakta: Partial<KandidatFakta> = {
    ...lesAdresse(rot),
    ...lesKoordinater(tekst),
    tittel: lesTittel(rot) ?? undefined,
    boligtype: lesStreng(rot, "boligtype") ?? undefined,
    eieform: lesStreng(rot, "eieform") ?? undefined,
    energimerke: lesEnergi(rot) ?? undefined,
    beskrivelse: lesBeskrivelse(rot) ?? undefined,
    bilder: lesBilder(rot),
  };
  for (const felt of TALLFELT) {
    const tall = lesTall(rot, felt);
    if (tall !== null) fakta[felt] = tall;
  }
  return lagUtkast(lesFinnkode(rot), fakta);
}

export function tolkFinnHtml(html: string): KandidatUtkast {
  try {
    return tolk(html);
  } catch {
    return tomtUtkast();
  }
}
