import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { PrismaClient } from "@/app/generated/prisma/client";
import { hashHemmelighet, lagHemmelighet } from "./tilgang";

// Minimal OAuth 2.1-autorisasjonsserver for MCP-klienter (Claude): dynamisk
// klientregistrering, autorisasjonskode med PKCE (S256) og fornyelsestoken.
// Klientene er offentlige (ingen klienthemmelighet); det som gir tilgang er at
// brukeren selv er innlogget og godkjenner på samtykkesiden.

export const KODE_GYLDIG_MS = 5 * 60 * 1000;
export const ACCESS_GYLDIG_MS = 60 * 60 * 1000;
export const REFRESH_GYLDIG_MS = 90 * 24 * 60 * 60 * 1000;

export class OAuthFeil extends Error {
  constructor(public kode: string, melding: string, public status: number = 400) {
    super(melding);
  }
}

// https overalt; http kun mot egen maskin (Claude Code lytter på localhost).
export function erTillattRedirectUri(uri: unknown): uri is string {
  if (typeof uri !== "string" || uri.length > 500) return false;
  let url: URL;
  try {
    url = new URL(uri);
  } catch {
    return false;
  }
  if (url.hash) return false;
  if (url.protocol === "https:") return true;
  return url.protocol === "http:" && (url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]");
}

export async function registrerKlient(
  prisma: PrismaClient,
  input: unknown
): Promise<{ client_id: string; client_name: string; redirect_uris: string[] }> {
  const data = (typeof input === "object" && input !== null ? input : {}) as Record<string, unknown>;
  const uris = data.redirect_uris;
  if (!Array.isArray(uris) || uris.length === 0 || uris.length > 10 || !uris.every(erTillattRedirectUri)) {
    throw new OAuthFeil("invalid_redirect_uri", "redirect_uris må være https-adresser (eller http://localhost).");
  }
  const navn = typeof data.client_name === "string" && data.client_name.trim() ? data.client_name.trim().slice(0, 100) : "MCP-klient";

  const klient = await prisma.oAuthKlient.create({
    data: { klientId: randomUUID(), navn, redirectUris: JSON.stringify(uris) },
  });
  return { client_id: klient.klientId, client_name: klient.navn, redirect_uris: uris as string[] };
}

export type Autorisasjonsforesporsel = {
  klientId: string;
  klientNavn: string;
  redirectUri: string;
  codeChallenge: string;
  state: string | null;
};

// Validerer parametrene til autorisasjonsendepunktet. Kaster OAuthFeil; ved feil
// på klient eller redirect_uri skal brukeren IKKE sendes videre til redirect_uri.
export async function validerAutorisasjon(
  prisma: PrismaClient,
  params: Record<string, string | undefined>
): Promise<Autorisasjonsforesporsel> {
  const klient = params.client_id ? await prisma.oAuthKlient.findUnique({ where: { klientId: params.client_id } }) : null;
  if (!klient) throw new OAuthFeil("invalid_client", "Ukjent klient.");

  const registrerte = JSON.parse(klient.redirectUris) as string[];
  if (!params.redirect_uri || !registrerte.includes(params.redirect_uri)) {
    throw new OAuthFeil("invalid_request", "redirect_uri stemmer ikke med det klienten har registrert.");
  }
  if (params.response_type !== "code") throw new OAuthFeil("unsupported_response_type", "Kun response_type=code støttes.");
  if (params.code_challenge_method !== "S256" || !params.code_challenge || !/^[A-Za-z0-9_-]{43,128}$/.test(params.code_challenge)) {
    throw new OAuthFeil("invalid_request", "PKCE med S256 er påkrevd.");
  }

  return {
    klientId: klient.klientId,
    klientNavn: klient.navn,
    redirectUri: params.redirect_uri,
    codeChallenge: params.code_challenge,
    state: params.state ?? null,
  };
}

export async function lagAutorisasjonskode(
  prisma: PrismaClient,
  foresporsel: Autorisasjonsforesporsel,
  brukerId: number,
  naa: Date = new Date()
): Promise<string> {
  const kode = randomBytes(32).toString("base64url");
  await prisma.oAuthKode.create({
    data: {
      kodeHash: hashHemmelighet(kode),
      klientId: foresporsel.klientId,
      brukerId,
      redirectUri: foresporsel.redirectUri,
      codeChallenge: foresporsel.codeChallenge,
      utloper: new Date(naa.getTime() + KODE_GYLDIG_MS),
    },
  });
  return kode;
}

export type TokenSvar = {
  access_token: string;
  token_type: "Bearer";
  expires_in: number;
  refresh_token: string;
};

async function utstedToken(
  prisma: PrismaClient | Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0],
  brukerId: number,
  klientId: string,
  naa: Date
): Promise<TokenSvar> {
  const klient = await prisma.oAuthKlient.findUnique({ where: { klientId } });
  const access = lagHemmelighet();
  const refresh = lagHemmelighet("yapr_");
  await prisma.apiNokkel.create({
    data: {
      brukerId,
      type: "oauth",
      navn: klient?.navn ?? "MCP-klient",
      oauthKlientId: klientId,
      tokenHash: hashHemmelighet(access),
      utloper: new Date(naa.getTime() + ACCESS_GYLDIG_MS),
      refreshHash: hashHemmelighet(refresh),
      refreshUtloper: new Date(naa.getTime() + REFRESH_GYLDIG_MS),
    },
  });
  return { access_token: access, token_type: "Bearer", expires_in: ACCESS_GYLDIG_MS / 1000, refresh_token: refresh };
}

// Veksler en autorisasjonskode inn i token. Koden virker én gang.
export async function vekslKode(
  prisma: PrismaClient,
  input: { code?: string; client_id?: string; redirect_uri?: string; code_verifier?: string },
  naa: Date = new Date()
): Promise<TokenSvar> {
  if (!input.code || !input.client_id || !input.code_verifier) {
    throw new OAuthFeil("invalid_request", "code, client_id og code_verifier er påkrevd.");
  }
  const { code, client_id: klientId, code_verifier: verifier } = input;

  // Koden forbrukes først, utenfor enhver transaksjon: også et mislykket forsøk
  // (feil verifier, feil klient) bruker den opp, så den aldri kan prøves på nytt.
  const brukt = await prisma.oAuthKode.updateMany({
    where: { kodeHash: hashHemmelighet(code), brukt: null, utloper: { gt: naa } },
    data: { brukt: naa },
  });
  if (brukt.count !== 1) throw new OAuthFeil("invalid_grant", "Koden er ugyldig, utløpt eller allerede brukt.");

  const rad = await prisma.oAuthKode.findUniqueOrThrow({ where: { kodeHash: hashHemmelighet(code) } });
  if (rad.klientId !== klientId) throw new OAuthFeil("invalid_grant", "Koden tilhører en annen klient.");
  if (input.redirect_uri !== undefined && input.redirect_uri !== rad.redirectUri) {
    throw new OAuthFeil("invalid_grant", "redirect_uri stemmer ikke.");
  }
  const utfordring = createHash("sha256").update(verifier).digest("base64url");
  if (utfordring !== rad.codeChallenge) throw new OAuthFeil("invalid_grant", "PKCE-verifiseringen feilet.");

  return utstedToken(prisma, rad.brukerId, klientId, naa);
}

// Bytter et fornyelsestoken mot et nytt tokenpar. Det gamle paret slettes, så et
// fornyelsestoken virker bare én gang.
export async function fornyToken(
  prisma: PrismaClient,
  input: { refresh_token?: string; client_id?: string },
  naa: Date = new Date()
): Promise<TokenSvar> {
  if (!input.refresh_token) throw new OAuthFeil("invalid_request", "refresh_token er påkrevd.");
  const refreshHash = hashHemmelighet(input.refresh_token);

  return prisma.$transaction(async (tx) => {
    const rad = await tx.apiNokkel.findUnique({ where: { refreshHash } });
    if (!rad || rad.type !== "oauth" || rad.refreshUtloper == null || rad.refreshUtloper.getTime() <= naa.getTime()) {
      throw new OAuthFeil("invalid_grant", "Fornyelsestokenet er ugyldig eller utløpt.");
    }
    if (input.client_id !== undefined && input.client_id !== rad.oauthKlientId) {
      throw new OAuthFeil("invalid_grant", "Tokenet tilhører en annen klient.");
    }
    const slettet = await tx.apiNokkel.deleteMany({ where: { id: rad.id, refreshHash } });
    if (slettet.count !== 1) throw new OAuthFeil("invalid_grant", "Fornyelsestokenet er allerede brukt.");

    return utstedToken(tx, rad.brukerId, rad.oauthKlientId ?? "", naa);
  });
}

export function metadata(basis: string) {
  const rot = basis.replace(/\/+$/, "");
  return {
    beskyttetRessurs: {
      resource: `${rot}/api/mcp`,
      authorization_servers: [rot],
      bearer_methods_supported: ["header"],
    },
    autorisasjonsserver: {
      issuer: rot,
      authorization_endpoint: `${rot}/admin/koble-til`,
      token_endpoint: `${rot}/api/oauth/token`,
      registration_endpoint: `${rot}/api/oauth/register`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
    },
  };
}
