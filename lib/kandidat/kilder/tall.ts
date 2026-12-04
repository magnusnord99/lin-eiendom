// Første heltall i en tekst. Tusenskille (mellomrom, hardt mellomrom, smalt hardt mellomrom, punktum
// mellom sifergrupper), desimaler og et avsluttende ",-" ignoreres. Gir null når teksten ikke har sifre.
const TALL = /\d{1,3}(?:[   .]\d{3})+(?!\d)|\d+/;

export function tolkTall(tekst: string): number | null {
  if (typeof tekst !== "string") return null;
  const treff = TALL.exec(tekst);
  if (!treff) return null;
  const tall = Number(treff[0].replace(/\D/g, ""));
  return Number.isSafeInteger(tall) ? tall : null;
}
