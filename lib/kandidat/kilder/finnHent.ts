// Henter én FINN-annonse når en innlogget eier ber om det. Adressen bygges alltid av finnkoden,
// så brukerens tekst aldri blir en adresse vi henter.

const FINNKODE = /^\d{6,12}$/;
const MAKS_TEGN = 5_000_000;
const TIDSAVBRUDD_MS = 10_000;

export function finnkodeFra(inn: string): string | null {
  if (typeof inn !== "string") return null;
  const tekst = inn.trim();
  if (FINNKODE.test(tekst)) return tekst;
  let url: URL;
  try {
    url = new URL(tekst);
  } catch {
    return null;
  }
  if (url.protocol !== "https:") return null;
  if (url.hostname !== "finn.no" && url.hostname !== "www.finn.no") return null;
  if (url.username || url.password || url.port) return null;
  const kode = url.searchParams.get("finnkode") ?? "";
  return FINNKODE.test(kode) ? kode : null;
}

export type FinnHentResultat =
  | { ok: true; finnkode: string; html: string }
  | { ok: false; grunn: "ugyldig_lenke" | "blokkert" | "ikke_funnet" | "feil" };

export async function hentFinnAnnonse(inn: string, hent: typeof fetch = fetch): Promise<FinnHentResultat> {
  const finnkode = finnkodeFra(inn);
  if (!finnkode) return { ok: false, grunn: "ugyldig_lenke" };
  const adresse = `https://www.finn.no/realestate/homes/ad.html?finnkode=${finnkode}`;
  try {
    const svar = await hent(adresse, {
      redirect: "follow",
      signal: AbortSignal.timeout(TIDSAVBRUDD_MS),
      headers: {
        "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36",
        "Accept-Language": "nb-NO,nb;q=0.9",
        Accept: "text/html,application/xhtml+xml",
      },
    });
    if (new URL(svar.url).hostname !== "www.finn.no") return { ok: false, grunn: "feil" };
    if (svar.status === 404 || svar.status === 410) return { ok: false, grunn: "ikke_funnet" };
    if (svar.status === 403 || svar.status === 429) return { ok: false, grunn: "blokkert" };
    if (svar.status !== 200) return { ok: false, grunn: "feil" };
    const html = await svar.text();
    if (html.length > MAKS_TEGN) return { ok: false, grunn: "feil" };
    if (html.includes("captcha-delivery.com")) return { ok: false, grunn: "blokkert" };
    return { ok: true, finnkode, html };
  } catch {
    return { ok: false, grunn: "feil" };
  }
}
