import { prisma } from "@/lib/prisma";
import { vekslKode, fornyToken, OAuthFeil } from "@/lib/mcp/oauth";
import { json, preflight } from "@/lib/mcp/http";

async function lesParametre(req: Request): Promise<Record<string, string>> {
  const type = req.headers.get("content-type") ?? "";
  if (type.includes("application/json")) {
    const data = await req.json();
    return typeof data === "object" && data !== null ? (data as Record<string, string>) : {};
  }
  return Object.fromEntries(new URLSearchParams(await req.text()));
}

export async function POST(req: Request): Promise<Response> {
  try {
    const p = await lesParametre(req);
    if (p.grant_type === "authorization_code") return json(await vekslKode(prisma, p));
    if (p.grant_type === "refresh_token") return json(await fornyToken(prisma, p));
    return json({ error: "unsupported_grant_type" }, 400);
  } catch (err) {
    if (err instanceof OAuthFeil) return json({ error: err.kode, error_description: err.message }, err.status);
    console.error("Uventet feil i token-endepunktet:", err);
    return json({ error: "server_error" }, 500);
  }
}

export const OPTIONS = preflight;
