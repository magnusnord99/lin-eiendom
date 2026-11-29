// Felles regler for kronebeløp med øre. Beløp lagres som kroner med inntil to
// desimaler (Utgift.belop er REAL); summer rundes alltid til nærmeste øre slik at
// flyttallsfeil (0.1 + 0.2) aldri lekker ut i visning eller sammenligninger.

export const MAKS_BELOP = 2_147_483_647;

export function rundTilOre(verdi: number): number {
  return Math.round((verdi + Number.EPSILON) * 100) / 100;
}

export function harMaksToDesimaler(verdi: number): boolean {
  return Math.abs(verdi * 100 - Math.round(verdi * 100)) < 1e-6;
}

// Et gyldig positivt kronebeløp: endelig tall, større enn 0, innenfor grensen og
// med høyst to desimaler.
export function erGyldigBelop(verdi: unknown): verdi is number {
  return (
    typeof verdi === "number" &&
    Number.isFinite(verdi) &&
    verdi > 0 &&
    verdi <= MAKS_BELOP &&
    harMaksToDesimaler(verdi)
  );
}

export function summerBelop(belop: Iterable<number>): number {
  let sum = 0;
  for (const verdi of belop) sum += verdi;
  return rundTilOre(sum);
}

// Viser hele kroner uten desimaler og beløp med øre med to desimaler.
export function formatKr(verdi: number): string {
  const avrundet = rundTilOre(verdi);
  const harOre = !Number.isInteger(avrundet);
  return `${new Intl.NumberFormat("nb-NO", {
    minimumFractionDigits: harOre ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(avrundet)} kr`;
}

export function formatHeleKr(verdi: number): string {
  return `${new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 0 }).format(Math.round(verdi))} kr`;
}

// Tolker det en bruker skriver i et beløpsfelt: "1 234,50", "1234.5" og "1234".
export function tolkBelop(tekst: string): number | null {
  const renset = tekst.replace(/[\s ]/g, "").replace(",", ".");
  if (!/^-?\d+(\.\d+)?$/.test(renset)) return null;
  const verdi = Number(renset);
  return Number.isFinite(verdi) ? verdi : null;
}
