import { metadata } from "@/lib/mcp/oauth";
import { basisUrl, json, preflight } from "@/lib/mcp/http";

// RFC 9728: forteller MCP-klienten hvilken autorisasjonsserver som beskytter /api/mcp.
export function GET(req: Request): Response {
  return json(metadata(basisUrl(req)).beskyttetRessurs);
}

export const OPTIONS = preflight;
