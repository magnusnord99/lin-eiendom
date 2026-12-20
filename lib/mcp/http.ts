// Felles småting for MCP- og OAuth-endepunktene.

// Adressen tjenesten er kjent under utad. NEXTAUTH_URL er satt i produksjon;
// lokalt brukes adressen forespørselen kom til.
export function basisUrl(req: Request): string {
  return (process.env.NEXTAUTH_URL ?? new URL(req.url).origin).replace(/\/+$/, "");
}

// Endepunktene bruker ikke informasjonskapsler, så åpen CORS gir ingen tilgang i
// seg selv; den lar nettleserbaserte MCP-klienter lese metadata og hente token.
export const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Authorization, Content-Type, Mcp-Protocol-Version, Mcp-Session-Id",
};

export function json(data: unknown, status = 200, ekstra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...CORS, ...ekstra },
  });
}

export function preflight(): Response {
  return new Response(null, { status: 204, headers: CORS });
}
