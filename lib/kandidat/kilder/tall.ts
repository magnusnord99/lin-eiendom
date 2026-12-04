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

// Perioden et tallfelt lagres i: per år, per måned, eller ingen (beløp, areal, år).
export type Periode = "aar" | "mnd" | null;

const PER_MND = /(?:^|[^a-zæøå])(?:mnd|måned|md\.)/i;
const PER_AAR = /(?:^|[^a-zæøå])år(?:lig)?(?![a-zæøå])/i;
const MILLIONER = /mill/i;

// Tall fra en verditekst, omregnet til feltets periode. «per måned» i et felt per år ganges med 12,
// «per år» i et felt per måned deles på 12 og rundes til hele kroner. En tekst med «mill» («1,5 mill»)
// gir null, siden tolkTall ville lest 1.
export function tolkTallMedEnhet(tekst: string, periode: Periode): number | null {
  if (typeof tekst !== "string" || MILLIONER.test(tekst)) return null;
  const tall = tolkTall(tekst);
  if (tall === null) return null;
  // Regner bare om når teksten oppgir den andre perioden og ikke feltets egen. Står begge
  // («20 410 kr per år (1 701 kr per mnd)», «3 450 kr/mnd. Årlig justering»), gjelder det første tallet feltets periode.
  const perMnd = PER_MND.test(tekst);
  const perAar = PER_AAR.test(tekst);
  if (periode === "aar" && perMnd && !perAar) return tall * 12;
  if (periode === "mnd" && perAar && !perMnd) return Math.round(tall / 12);
  return tall;
}
