import { prisma } from "@/lib/prisma";
import { registrerKlient, OAuthFeil } from "@/lib/mcp/oauth";
import { json, preflight } from "@/lib/mcp/http";

// Dynamisk klientregistrering (RFC 7591). Åpen: en registrert klient får ingen
// tilgang før en innlogget bruker har godkjent den på samtykkesiden.
export async function POST(req: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json({ error: "invalid_client_metadata", error_description: "Ugyldig JSON." }, 400);
  }

  try {
    const klient = await registrerKlient(prisma, body);
    return json({ ...klient, grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" }, 201);
  } catch (err) {
    if (err instanceof OAuthFeil) return json({ error: err.kode, error_description: err.message }, err.status);
    console.error("Uventet feil ved klientregistrering:", err);
    return json({ error: "server_error" }, 500);
  }
}

export const OPTIONS = preflight;
