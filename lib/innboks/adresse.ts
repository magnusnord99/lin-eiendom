// Tolker «Navn <adresse>» slik avsender og mottakere står i en e-post.
export function tolkAdresse(raa: string): { navn: string | null; adresse: string } {
  const treff = raa.match(/^\s*(.*?)\s*<([^<>]+)>\s*$/);
  if (!treff) return { navn: null, adresse: raa.trim().toLowerCase() };

  const navn = treff[1].replace(/^"(.*)"$/, "$1").replace(/\\(.)/g, "$1").trim();
  return { navn: navn || null, adresse: treff[2].trim().toLowerCase() };
}

// Domenene appen tar imot e-post for. Flere kan angis med komma i EPOST_DOMENER,
// for eksempel et underdomene til testing.
export function epostDomener(): string[] {
  const raa = process.env.EPOST_DOMENER ?? "yappucci.no";
  const domener = raa.split(",").map((d) => d.trim().toLowerCase()).filter(Boolean);
  return domener.length > 0 ? domener : ["yappucci.no"];
}

// Delen foran @ når adressen hører til et av våre domener, ellers null.
// «magnus+tilbud@…» leveres til «magnus».
export function lokalDel(adresse: string, domener: string[] = epostDomener()): string | null {
  const { adresse: ren } = tolkAdresse(adresse);
  const alfa = ren.lastIndexOf("@");
  if (alfa <= 0) return null;
  if (!domener.includes(ren.slice(alfa + 1))) return null;
  return ren.slice(0, alfa).split("+")[0] || null;
}

export const POSTKASSE_ADRESSE_MONSTER = /^[a-z0-9](?:[a-z0-9._-]*[a-z0-9])?$/;
