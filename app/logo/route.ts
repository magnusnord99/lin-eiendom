import { readFile } from "fs/promises";
import path from "path";
import { prisma } from "@/lib/prisma";
import { hentLogo, hentLogoOppdatert } from "@/lib/logo";

export const dynamic = "force-dynamic";

const STANDARD_ETAG = '"standard"';

// Nettleseren spør på nytt hver gang, men får 304 så lenge logoen er uendret.
// Slik slår et bytte i admin gjennom med en gang.
function svar(body: BodyInit | null, status: number, etag: string, mimeType?: string): Response {
  const headers = new Headers({
    "Cache-Control": "public, no-cache",
    ETag: etag,
    "X-Content-Type-Options": "nosniff",
  });
  if (mimeType) headers.set("Content-Type", mimeType);
  return new Response(body, { status, headers });
}

async function standardLogo(request: Request): Promise<Response> {
  if (request.headers.get("if-none-match") === STANDARD_ETAG) return svar(null, 304, STANDARD_ETAG);
  const bytes = await readFile(path.join(process.cwd(), "public", "logo-standard.png"));
  return svar(new Uint8Array(bytes), 200, STANDARD_ETAG, "image/png");
}

export async function GET(request: Request): Promise<Response> {
  try {
    const oppdatert = await hentLogoOppdatert(prisma);
    if (oppdatert) {
      const etag = `"${oppdatert.getTime()}"`;
      if (request.headers.get("if-none-match") === etag) return svar(null, 304, etag);

      const logo = await hentLogo(prisma);
      if (logo) return svar(new Uint8Array(logo.bytes), 200, `"${logo.oppdatert.getTime()}"`, logo.mimeType);
    }
  } catch (err) {
    // Nettsiden skal ha en logo også om databasen er nede eller mangler tabellen.
    console.error("Kunne ikke hente logo, bruker standardlogoen:", err);
  }

  return standardLogo(request);
}
