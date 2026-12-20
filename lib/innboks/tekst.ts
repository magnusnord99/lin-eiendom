const ENTITETER: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

// Ren tekst av en HTML-e-post, til utdrag i listen. Ikke en sanering: resultatet
// skal aldri settes inn som HTML.
export function htmlTilTekst(html: string): string {
  return html
    .replace(/<(style|script|head|title)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&#(\d+);/g, (_, kode) => String.fromCodePoint(Number(kode)))
    .replace(/&([a-z]+);/gi, (hel, navn) => ENTITETER[navn.toLowerCase()] ?? hel);
}

export function lagUtdrag(tekst: string | null, html: string | null, lengde = 140): string {
  const kilde = tekst?.trim() ? tekst : html ? htmlTilTekst(html) : "";
  const flat = kilde.replace(/\s+/g, " ").trim();
  return flat.length > lengde ? flat.slice(0, lengde - 1).trimEnd() + "…" : flat;
}

// Message-ID uten vinkelparenteser, så «<a@b>» og «a@b» regnes som samme e-post.
export function normaliserMessageId(id: string | null | undefined): string | null {
  const ren = id?.trim().replace(/^<|>$/g, "").trim();
  return ren ? ren : null;
}

export function tolkReferanser(verdi: string | null | undefined): string[] {
  if (!verdi) return [];
  return verdi.split(/[\s,]+/).map(normaliserMessageId).filter((id): id is string => id != null);
}

// Topptekster kan komme med vilkårlig store og små bokstaver.
export function finnHeader(headers: Record<string, string> | null | undefined, navn: string): string | null {
  if (!headers) return null;
  const lite = navn.toLowerCase();
  for (const [nokkel, verdi] of Object.entries(headers)) {
    if (nokkel.toLowerCase() === lite) return typeof verdi === "string" ? verdi : null;
  }
  return null;
}
