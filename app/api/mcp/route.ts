import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { prisma } from "@/lib/prisma";
import { verifiserToken, lesBearer } from "@/lib/mcp/tilgang";
import { registrerVerktoy } from "@/lib/mcp/verktoy";
import { basisUrl, json, preflight } from "@/lib/mcp/http";
import { byggInstruksjoner } from "@/lib/mcp/instruksjoner";
import { hentKjopskriterier } from "@/lib/innstilling";

// MCP-server (Streamable HTTP, tilstandsløs). Hver forespørsel autentiseres med
// brukerens eget token, og verktøyene kjøres som den brukeren.

export const dynamic = "force-dynamic";

function uautorisert(req: Request): Response {
  return json(
    { error: "invalid_token", error_description: "Mangler eller ugyldig token." },
    401,
    { "WWW-Authenticate": `Bearer resource_metadata="${basisUrl(req)}/.well-known/oauth-protected-resource"` }
  );
}

export async function POST(req: Request): Promise<Response> {
  const bruker = await verifiserToken(prisma, lesBearer(req.headers.get("authorization")));
  if (!bruker) return uautorisert(req);

  // Kjøpskriteriene følger med instruksjonene, så Claude har dem uten å måtte spørre.
  const kriterier = await hentKjopskriterier(prisma);
  const server = new McpServer({ name: "yappuccino-admin", version: "1.1.0" }, { instructions: byggInstruksjoner(kriterier.tekst) });
  registrerVerktoy(server, { prisma, bruker });

  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  return transport.handleRequest(req);
}

// Tilstandsløs server: ingen egen strøm fra server til klient, og ingen økter å avslutte.
async function ikkeStottet(req: Request): Promise<Response> {
  const bruker = await verifiserToken(prisma, lesBearer(req.headers.get("authorization")));
  if (!bruker) return uautorisert(req);
  return json({ jsonrpc: "2.0", error: { code: -32000, message: "Method not allowed." }, id: null }, 405, { Allow: "POST" });
}

export const GET = ikkeStottet;
export const DELETE = ikkeStottet;
export const OPTIONS = preflight;
