import type { KandidatFakta, KandidatUtkast } from "../kandidat";
import { tolkTallMedEnhet } from "./tall";
import {
  ANDRE_ETIKETTER, STRENG_ETIKETT, TALL_ETIKETT, TALL_PERIODE, erAdresselinje, lagUtkast, lesEnergimerke, renStreng, splittAdresse, tomtUtkast,
  type TallFelt,
} from "./felles";

// Leser en FINN-annonse som er markert og kopiert fra nettleseren (ren tekst). Etikett på én linje og
// verdi på neste linje, eller skilt med tabulator på samme linje. Lat, lng og bilder finnes ikke i tekst.

const MAKS_TEGN = 2_000_000;
const MAKS_BESKRIVELSE = 8_000;
const ENERGI_ETIKETT = STRENG_ETIKETT.energimerke;

// Linjer som avslutter beskrivelsen («Om boligen»).
const SLUTT_PAA_BESKRIVELSE = new Set(
  ["fasiliteter", "visning", "boligsalgsrapport", "om eiendommen", "megler", "kontakt megler", "annonseinformasjon", "finn-kode"],
);

const ETIKETTER = new Set(
  [...Object.values(TALL_ETIKETT), ...Object.values(STRENG_ETIKETT), ...ANDRE_ETIKETTER].map((e) => e.toLowerCase()),
);

function normer(linje: string): string {
  return renStreng(linje).replace(/:$/, "").toLowerCase();
}

// Verdien til en etikett: resten av linjen etter en tabulator, ellers neste linje som ikke selv er en etikett.
function verdiForEtikett(linjer: string[], etikett: string): string | null {
  const onsket = etikett.toLowerCase();
  for (let i = 0; i < linjer.length; i++) {
    const tab = linjer[i].indexOf("\t");
    if (tab > 0 && normer(linjer[i].slice(0, tab)) === onsket) {
      const rest = renStreng(linjer[i].slice(tab + 1));
      if (rest) return rest;
    }
    if (normer(linjer[i]) !== onsket) continue;
    const neste = linjer[i + 1];
    if (neste !== undefined && !ETIKETTER.has(normer(neste))) return renStreng(neste);
  }
  return null;
}

function lesBeskrivelse(linjer: string[]): string | null {
  const start = linjer.findIndex((l) => normer(l) === "om boligen");
  if (start < 0) return null;
  const ut: string[] = [];
  for (const linje of linjer.slice(start + 1)) {
    if (SLUTT_PAA_BESKRIVELSE.has(normer(linje))) break;
    ut.push(renStreng(linje));
  }
  const tekst = ut.filter(Boolean).join("\n\n").slice(0, MAKS_BESKRIVELSE).trim();
  return tekst || null;
}

const TALLFELT = Object.keys(TALL_ETIKETT) as TallFelt[];

function tolk(tekst: string): KandidatUtkast {
  if (typeof tekst !== "string" || tekst.trim() === "") return tomtUtkast();
  const linjer = (tekst.length > MAKS_TEGN ? tekst.slice(0, MAKS_TEGN) : tekst)
    .split(/\r?\n/)
    .map((l) => l.replace(/[\u200b\u200c\u200d\ufeff]/g, "").replace(/[\u00a0\u202f]/g, " ").trim())
    .filter((l) => l !== "");

  const fakta: Partial<KandidatFakta> = {};

  const adresseNr = linjer.findIndex(erAdresselinje);
  if (adresseNr >= 0) {
    Object.assign(fakta, splittAdresse(linjer[adresseNr]));
    const forrige = linjer[adresseNr - 1];
    if (forrige && !ETIKETTER.has(normer(forrige))) fakta.tittel = renStreng(forrige);
  }

  const boligtype = verdiForEtikett(linjer, STRENG_ETIKETT.boligtype);
  if (boligtype) fakta.boligtype = boligtype;
  const eieform = verdiForEtikett(linjer, STRENG_ETIKETT.eieform);
  if (eieform) fakta.eieform = eieform;
  const energi = verdiForEtikett(linjer, ENERGI_ETIKETT);
  const bokstav = energi ? lesEnergimerke(energi) : null;
  if (bokstav) fakta.energimerke = bokstav;

  for (const felt of TALLFELT) {
    const verdi = verdiForEtikett(linjer, TALL_ETIKETT[felt]);
    const tall = verdi === null ? null : tolkTallMedEnhet(verdi, TALL_PERIODE[felt] ?? null);
    if (tall !== null) fakta[felt] = tall;
  }

  const beskrivelse = lesBeskrivelse(linjer);
  if (beskrivelse) fakta.beskrivelse = beskrivelse;

  const finnkode = /^\d{6,12}$/.exec(verdiForEtikett(linjer, "FINN-kode") ?? "")?.[0] ?? null;
  return lagUtkast(finnkode, fakta);
}

export function tolkFinnTekst(tekst: string): KandidatUtkast {
  try {
    return tolk(tekst);
  } catch {
    return tomtUtkast();
  }
}
