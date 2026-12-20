import { KATEGORI_LABELS, type DokumentKategori } from "@/lib/dokument";
import { erIEllerUnder, overmappe } from "@/lib/dokumentmappe";

export type Dok = {
  id: number;
  kategori: string;
  navn: string;
  mimeType: string;
  storrelse: number;
  // Dagen i Oslo, åååå-mm-dd.
  opprettet: string;
  mappe: string | null;
  harMiniatyr: boolean;
  delprosjektId: number | null;
  delprosjektNavn: string | null;
  opplastetAvNavn: string;
};

// En fil eller mappe som flyttes.
export type Element = { type: "fil"; dok: Dok } | { type: "mappe"; sti: string };
export type Sortering = { felt: "navn" | "dato" | "storrelse"; synkende: boolean };

export const sammenlign = (a: string, b: string) => a.localeCompare(b, "nb-NO", { numeric: true, sensitivity: "base" });
export const flertall = (antall: number, en: string, flere: string) => `${antall} ${antall === 1 ? en : flere}`;
export const kategoriLabel = (kategori: string) => KATEGORI_LABELS[kategori as DokumentKategori] ?? kategori;

export function formaterDato(iso: string): string {
  const [aar, maaned, dag] = iso.split("-");
  return `${dag}.${maaned}.${aar}`;
}

export function formaterStorrelse(bytes: number): string {
  return bytes < 100_000 ? `${Math.max(1, Math.round(bytes / 1000))} kB` : `${(bytes / 1_000_000).toFixed(1).replace(".", ",")} MB`;
}

export function sorter(dokumenter: Dok[], { felt, synkende }: Sortering): Dok[] {
  return [...dokumenter].sort((a, b) => {
    // Filer fra samme dag skilles på id, som følger rekkefølgen de kom inn i.
    const diff = felt === "navn" ? sammenlign(a.navn, b.navn) : felt === "dato" ? a.opprettet.localeCompare(b.opprettet) || a.id - b.id : a.storrelse - b.storrelse;
    return (synkende ? -diff : diff) || sammenlign(a.navn, b.navn);
  });
}

// Om elementet kan flyttes til mappen (tom = øverste nivå).
export function kanFlyttes(element: Element, mal: string): boolean {
  return element.type === "fil" ? (element.dok.mappe ?? "") !== mal : !erIEllerUnder(mal, element.sti) && overmappe(element.sti) !== mal;
}
