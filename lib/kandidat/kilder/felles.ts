import type { KandidatFakta, KandidatUtkast } from "../kandidat";
import type { Periode } from "./tall";

// Delt av HTML-tolkeren og tekst-tolkeren, slik at begge bruker samme felt og samme etiketter.

// Alle nøkler i KandidatFakta. Typen gjør at kompilatoren varsler hvis en nøkkel mangler.
const FELT_REKKEFOLGE: Record<keyof KandidatFakta, true> = {
  tittel: true, adresse: true, postnummer: true, poststed: true, lat: true, lng: true,
  boligtype: true, eieform: true, braI: true, bra: true, tomteareal: true, rom: true, soverom: true,
  byggeaar: true, energimerke: true, beskrivelse: true, bilder: true,
  prisantydning: true, omkostninger: true, fellesgjeld: true, formuesverdi: true,
  felleskostMnd: true, kommunaleAvgAar: true, eiendomsskattAar: true,
};
export const ALLE_FELT = Object.keys(FELT_REKKEFOLGE) as Array<keyof KandidatFakta>;

export type EtikettFelt = "boligtype" | "eieform" | "energimerke";
export type TallFelt =
  | "prisantydning" | "omkostninger" | "kommunaleAvgAar" | "eiendomsskattAar" | "formuesverdi"
  | "fellesgjeld" | "felleskostMnd" | "soverom" | "rom" | "braI" | "bra" | "tomteareal" | "byggeaar";

// FINNs etiketter, brukt som reservesøk i HTML og som hovedsøk i innlimt tekst.
export const TALL_ETIKETT: Record<TallFelt, string> = {
  prisantydning: "Prisantydning", omkostninger: "Omkostninger", kommunaleAvgAar: "Kommunale avg.",
  eiendomsskattAar: "Eiendomsskatt", formuesverdi: "Formuesverdi", fellesgjeld: "Fellesgjeld",
  felleskostMnd: "Felleskost/mnd.", soverom: "Soverom", rom: "Rom", braI: "Internt bruksareal",
  bra: "Bruksareal", tomteareal: "Tomteareal", byggeaar: "Byggeår",
};
// Felt som lagres per år eller per måned. Verdier oppgitt i den andre perioden regnes om.
export const TALL_PERIODE: Partial<Record<TallFelt, Periode>> = {
  kommunaleAvgAar: "aar", eiendomsskattAar: "aar", felleskostMnd: "mnd",
};
export const STRENG_ETIKETT: Record<EtikettFelt, string> = {
  boligtype: "Boligtype", eieform: "Eieform", energimerke: "Energimerking",
};

// Andre etiketter FINN viser i annonsen. Tolkerne leser dem ikke, men en etikett skal aldri tas som verdi.
export const ANDRE_ETIKETTER: readonly string[] = [
  "Totalpris", "Finn-kode", "Om boligen", "Eksternt bruksareal", "Balkong/Terrasse", "Etasje", "Primærrom",
  "Tomtetype", "Sist endret", "Referanse", "Annonseinformasjon", "Rapporter annonse", "Fasiliteter",
  "Antall etasjer", "Byggemåte", "Renovert år", "Bruttoareal", "Takst", "Verditakst",
  "Boligtype", "Eieform",
];

export function lagUtkast(finnkode: string | null, fakta: Partial<KandidatFakta>): KandidatUtkast {
  const funnet: Partial<KandidatFakta> = {};
  for (const [nokkel, verdi] of Object.entries(fakta)) {
    if (verdi === undefined || verdi === null) continue;
    if (typeof verdi === "string" && verdi === "") continue;
    if (Array.isArray(verdi) && verdi.length === 0) continue;
    (funnet as Record<string, unknown>)[nokkel] = verdi;
  }
  return { finnkode, fakta: funnet, mangler: ALLE_FELT.filter((n) => !(n in funnet)) };
}

export function tomtUtkast(): KandidatUtkast {
  return lagUtkast(null, {});
}

// Samler hvitt rom (også hardt og smalt hardt mellomrom, nullbredde) til ett mellomrom.
export function renStreng(tekst: string): string {
  return tekst.replace(/[​‌‍﻿]/g, "").replace(/[\s  ]+/g, " ").trim();
}

export function lesEnergimerke(tekst: string): string | null {
  const treff = /^(?:Energimerke\s+)?([A-G])\b/i.exec(renStreng(tekst));
  return treff ? treff[1].toUpperCase() : null;
}

// «Kvernhusåkeren 13, 6016 Ålesund» gir gate, postnummer og poststed. Uten postnummer gis hele teksten som adresse.
export function splittAdresse(tekst: string): Pick<KandidatFakta, "adresse"> & Partial<KandidatFakta> {
  const ren = renStreng(tekst);
  const treff = /^(.+?),\s*(\d{4})\s+(.+)$/.exec(ren);
  if (!treff) return { adresse: ren };
  return { adresse: treff[1], postnummer: treff[2], poststed: treff[3] };
}

export function erAdresselinje(tekst: string): boolean {
  return /^.+?,\s*\d{4}\s+\S.*$/.test(renStreng(tekst));
}
