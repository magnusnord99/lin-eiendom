import { metadata } from "@/lib/mcp/oauth";
import { basisUrl, json, preflight } from "@/lib/mcp/http";

// RFC 8414: endepunktene for registrering, samtykke og token.
export function GET(req: Request): Response {
  return json(metadata(basisUrl(req)).autorisasjonsserver);
}

export const OPTIONS = preflight;
