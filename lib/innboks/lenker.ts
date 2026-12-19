// Lenker i e-poster vi skriver. Skrivefeltet lagrer en lenke som [tekst](adresse);
// her blir det til HTML for mottakere som viser HTML, og til «tekst (adresse)» i
// tekstversjonen.

export type Del = { tekst: string; url?: string };

const LENKE = /\[([^\]\n]{1,500})\]\(((?:https?:\/\/|mailto:)[^\s()<>"]{1,2000})\)/g;

// Gjør det brukeren skrev om til en adresse vi kan lenke til, eller null.
// «vg.no» blir https://vg.no, «kari@firma.no» blir mailto:kari@firma.no.
export function normaliserLenke(raa: string): string | null {
  const s = raa.trim();
  if (s === "" || s.length > 2000 || /[\s<>"]/.test(s)) return null;
  if (/^mailto:[^@\s]+@[^@\s]+\.[^@\s]+$/i.test(s)) return s;
  if (/^[^@\s/:]+@[^@\s/:]+\.[a-z]{2,}$/i.test(s)) return `mailto:${s}`;
  const medSkjema = /^https?:\/\//i.test(s) ? s : /^[a-z][a-z0-9+.-]*:/i.test(s) ? null : `https://${s}`;
  if (medSkjema == null) return null;
  try {
    const url = new URL(medSkjema);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (!url.hostname.includes(".")) return null;
    return medSkjema.replace(/[()]/g, (t) => encodeURIComponent(t));
  } catch {
    return null;
  }
}

// Markeringen skrivefeltet lager for en lenke.
export function lenkemarkering(tekst: string, url: string): string {
  return `[${tekst.replace(/\[/g, "(").replace(/\]/g, ")").replace(/\n/g, " ")}](${url})`;
}

export function delOpp(melding: string): Del[] {
  const deler: Del[] = [];
  let forrige = 0;
  for (const treff of melding.matchAll(LENKE)) {
    const i = treff.index ?? 0;
    if (i > forrige) deler.push({ tekst: melding.slice(forrige, i) });
    deler.push({ tekst: treff[1], url: treff[2] });
    forrige = i + treff[0].length;
  }
  if (forrige < melding.length) deler.push({ tekst: melding.slice(forrige) });
  return deler;
}

export function harLenker(melding: string): boolean {
  return delOpp(melding).some((d) => d.url);
}

const visningsadresse = (url: string) => url.replace(/^mailto:/i, "");

// Tekstversjonen: «Se tegningen (https://…)». Er teksten selve adressen, står den alene.
export function somRenTekst(melding: string): string {
  return delOpp(melding)
    .map((d) => {
      if (!d.url) return d.tekst;
      const adresse = visningsadresse(d.url);
      const tekst = d.tekst.trim();
      return tekst === "" || tekst === adresse || tekst === d.url ? adresse : `${d.tekst} (${adresse})`;
    })
    .join("");
}

export function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

const linjer = (s: string) => escapeHtml(s).replace(/\n/g, "<br>\n");

// HTML-versjonen. `etter` (signatur og sitat) er ren tekst og settes inn som den er.
export function somHtml(melding: string, etter = ""): string {
  const kropp = delOpp(melding)
    .map((d) => (d.url ? `<a href="${escapeHtml(d.url)}">${linjer(d.tekst)}</a>` : linjer(d.tekst)))
    .join("");
  const resten = etter ? `<br>\n<br>\n<span style="color:#555">${linjer(etter)}</span>` : "";
  return `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body><div style="font-family:-apple-system,Helvetica,Arial,sans-serif;font-size:14px;line-height:1.5">${kropp}${resten}</div></body></html>`;
}

// Hele e-posten: meldingen, og så signatur og sitat (ren tekst) under. HTML lages bare
// når meldingen har lenker; ellers sendes ren tekst som før.
export function lagKropp(melding: string, etter: Array<string | null | undefined>): { tekst: string; html: string | null; ren: string } {
  const ren = somRenTekst(melding).trimEnd();
  const etterTekst = etter.filter((d): d is string => typeof d === "string" && d.trim() !== "").map((d) => d.trimEnd()).join("\n\n");
  const tekst = [ren, etterTekst].filter((d) => d !== "").join("\n\n");
  const html = harLenker(melding) ? somHtml(melding.trimEnd(), etterTekst) : null;
  return { tekst, html, ren };
}
