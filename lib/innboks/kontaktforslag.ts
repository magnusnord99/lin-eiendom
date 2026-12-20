// Forslag til mottakere mens man skriver. Kjører i nettleseren; listen hentes på serveren (kontakter.ts).

export type Kontakt = { navn: string | null; adresse: string };

const fold = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/æ/g, "ae").replace(/ø/g, "o").replace(/å/g, "a");

// Forslag til det man holder på å skrive. Treff i starten av navn, ord eller adresse
// kommer før treff midt i.
export function finnForslag(kontakter: Kontakt[], skrevet: string, utenom: string[] = [], maks = 6): Kontakt[] {
  const s = fold(skrevet.trim());
  if (s === "") return [];
  const brukt = new Set(utenom.map((a) => a.toLowerCase()));
  const treff: Array<{ k: Kontakt; rang: number; i: number }> = [];
  kontakter.forEach((k, i) => {
    if (brukt.has(k.adresse)) return;
    const navn = fold(k.navn ?? "");
    const adresse = fold(k.adresse);
    let rang = -1;
    if (navn.startsWith(s) || adresse.startsWith(s)) rang = 0;
    else if (navn.split(/[\s.-]+/).some((ord) => ord.startsWith(s)) || adresse.split(/[@._-]+/).some((ord) => ord.startsWith(s))) rang = 1;
    else if (s.length >= 3 && (navn.includes(s) || adresse.includes(s))) rang = 2;
    if (rang >= 0) treff.push({ k, rang, i });
  });
  return treff.sort((a, b) => a.rang - b.rang || a.i - b.i).slice(0, maks).map((t) => t.k);
}

// Slik en valgt kontakt settes inn i feltet.
export function somMottaker(k: Kontakt): string {
  return k.navn ? `${k.navn.replace(/[,;]/g, " ")} <${k.adresse}>` : k.adresse;
}
