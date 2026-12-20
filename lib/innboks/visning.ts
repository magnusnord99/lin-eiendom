// Bygger dokumentet en HTML-e-post vises i. Det settes inn i en ramme uten
// skriptkjøring; innholdsreglene her stopper i tillegg alt e-posten prøver å
// hente utenfra, så avsenderen ikke kan se at eller hvor e-posten ble åpnet.

function escapeHtml(tekst: string): string {
  return tekst.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function harEksterneBilder(html: string): boolean {
  return /<img\b[^>]*\ssrc\s*=\s*["']?\s*(https?:)?\/\//i.test(html) || /url\(\s*["']?\s*(https?:)?\/\//i.test(html);
}

export function byggEpostDokument(input: {
  html: string;
  visBilder: boolean;
  // Adressen innebygde bilder hentes fra, f.eks. «https://yappucci.no/api/epost/vedlegg/».
  vedleggAdresse: string;
  innebygde: { id: number; contentId: string | null }[];
}): string {
  let html = input.html
    // En e-post skal ikke kunne sende rammen videre eller endre reglene våre.
    .replace(/<meta\b[^>]*>/gi, "")
    .replace(/<base\b[^>]*>/gi, "");

  html = html.replace(/(\ssrc\s*=\s*)(["'])cid:([^"']+)\2/gi, (hel, start: string, _q: string, cid: string) => {
    const vedlegg = input.innebygde.find((v) => v.contentId != null && v.contentId === cid.trim());
    return vedlegg ? `${start}"${input.vedleggAdresse}${vedlegg.id}?visning=1"` : hel;
  });

  const bilder = ["data:", input.vedleggAdresse, ...(input.visBilder ? ["https:", "http:"] : [])].join(" ");
  const regler = `default-src 'none'; style-src 'unsafe-inline'; img-src ${bilder}; font-src data:`;

  return [
    "<!doctype html><html><head>",
    `<meta http-equiv="Content-Security-Policy" content="${escapeHtml(regler)}">`,
    '<meta charset="utf-8"><meta name="referrer" content="no-referrer">',
    '<base target="_blank">',
    "<style>html,body{margin:0;padding:0}body{font-family:system-ui,-apple-system,sans-serif;font-size:14px;line-height:1.5;color:#1a1a1a;background:#fff;padding:16px;overflow-wrap:anywhere}img{max-width:100%;height:auto}</style>",
    "</head><body>",
    html,
    "</body></html>",
  ].join("");
}
