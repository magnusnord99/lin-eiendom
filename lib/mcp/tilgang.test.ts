import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import { createTestDb } from "../../tests/helpers/testDb";
import { opprettPersonligNokkel, verifiserToken, slettTilgang, hentTilganger, lesBearer, hashHemmelighet, NOKKEL_FEIL } from "./tilgang";
import {
  registrerKlient, validerAutorisasjon, lagAutorisasjonskode, vekslKode, fornyToken, erTillattRedirectUri, metadata, OAuthFeil,
  ACCESS_GYLDIG_MS, KODE_GYLDIG_MS,
} from "./oauth";

const NAA = new Date("2026-11-29T12:00:00.000Z");
const AKTIVT_PASSORD = "$2b$12$abcdefghijklmnopqrstuuJ5hXnVnJ3cF5oYkq1Q8mQ8mQ8mQ8mQ8";

async function oppsett() {
  const prisma = await createTestDb();
  const magnus = await prisma.adminUser.create({ data: { brukernavn: "magnus@yappucci.no", passord: AKTIVT_PASSORD, navn: "Magnus", rolle: "eier" } });
  const oskar = await prisma.adminUser.create({ data: { brukernavn: "oskar@yappucci.no", passord: AKTIVT_PASSORD, navn: "Oskar", rolle: "eier" } });
  return { prisma, magnus, oskar };
}

describe("personlige nøkler", () => {
  it("nøkkelen identifiserer nøyaktig én bruker, og bare hashen lagres", async () => {
    const { prisma, magnus, oskar } = await oppsett();
    const a = await opprettPersonligNokkel(prisma, magnus.id, " MacBook ");
    const b = await opprettPersonligNokkel(prisma, oskar.id, "Telefon");

    expect(a.token).toMatch(/^yap_[A-Za-z0-9_-]{43}$/);
    expect(await verifiserToken(prisma, a.token, NAA)).toEqual({ id: magnus.id, navn: "Magnus", rolle: "eier" });
    expect(await verifiserToken(prisma, b.token, NAA)).toMatchObject({ id: oskar.id });

    const rad = await prisma.apiNokkel.findUniqueOrThrow({ where: { id: a.id } });
    expect(rad.tokenHash).toBe(hashHemmelighet(a.token));
    expect(JSON.stringify(rad)).not.toContain(a.token);
    expect(rad.navn).toBe("MacBook");
    expect(rad.sistBrukt).toEqual(NAA);
  });

  it("avviser ukjente, feilformede og manglende token", async () => {
    const { prisma } = await oppsett();
    for (const token of [null, undefined, "", "yap_feil", "Bearer x", "x".repeat(300)]) {
      expect(await verifiserToken(prisma, token, NAA)).toBeNull();
    }
  });

  it("en bruker kan bare trekke tilbake sine egne nøkler, og en tilbaketrukket nøkkel slutter å virke", async () => {
    const { prisma, magnus, oskar } = await oppsett();
    const { id, token } = await opprettPersonligNokkel(prisma, magnus.id, "MacBook");

    await expect(slettTilgang(prisma, id, oskar.id)).rejects.toThrow(NOKKEL_FEIL);
    expect(await verifiserToken(prisma, token, NAA)).not.toBeNull();
    expect(await hentTilganger(prisma, oskar.id)).toEqual([]);

    await slettTilgang(prisma, id, magnus.id);
    expect(await verifiserToken(prisma, token, NAA)).toBeNull();
  });

  it("nøkkelen virker ikke for en bruker som ikke kan logge inn", async () => {
    const { prisma, magnus } = await oppsett();
    const { token } = await opprettPersonligNokkel(prisma, magnus.id, "MacBook");
    await prisma.adminUser.update({ where: { id: magnus.id }, data: { passord: "!invitert" } });
    expect(await verifiserToken(prisma, token, NAA)).toBeNull();
  });

  it("leser Bearer-token fra Authorization-hodet", () => {
    expect(lesBearer("Bearer yap_abc")).toBe("yap_abc");
    expect(lesBearer("bearer yap_abc")).toBe("yap_abc");
    expect(lesBearer("Basic abc")).toBeNull();
    expect(lesBearer(null)).toBeNull();
  });
});

describe("OAuth", () => {
  const verifier = "en-tilfeldig-kodeverifier-som-er-lang-nok-0123456789";
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const REDIRECT = "https://claude.ai/api/mcp/auth_callback";

  async function medKlient() {
    const o = await oppsett();
    const klient = await registrerKlient(o.prisma, { client_name: "Claude", redirect_uris: [REDIRECT] });
    const params = { client_id: klient.client_id, redirect_uri: REDIRECT, response_type: "code", code_challenge: challenge, code_challenge_method: "S256", state: "xyz" };
    return { ...o, klient, params };
  }

  it("godtar bare https og localhost som redirect_uri", () => {
    expect(erTillattRedirectUri("https://claude.ai/api/mcp/auth_callback")).toBe(true);
    expect(erTillattRedirectUri("http://localhost:54321/callback")).toBe(true);
    expect(erTillattRedirectUri("http://127.0.0.1:8080/cb")).toBe(true);
    expect(erTillattRedirectUri("http://evil.example/cb")).toBe(false);
    expect(erTillattRedirectUri("javascript:alert(1)")).toBe(false);
    expect(erTillattRedirectUri("https://a.example/cb#frag")).toBe(false);
    expect(erTillattRedirectUri(5)).toBe(false);
  });

  it("hele flyten: registrering, samtykke, kode mot token, og tokenet tilhører brukeren som godkjente", async () => {
    const { prisma, magnus, klient, params } = await medKlient();
    const foresporsel = await validerAutorisasjon(prisma, params);
    expect(foresporsel).toMatchObject({ klientNavn: "Claude", redirectUri: REDIRECT, state: "xyz" });

    const kode = await lagAutorisasjonskode(prisma, foresporsel, magnus.id, NAA);
    const token = await vekslKode(prisma, { code: kode, client_id: klient.client_id, redirect_uri: REDIRECT, code_verifier: verifier }, NAA);

    expect(token).toMatchObject({ token_type: "Bearer", expires_in: 3600 });
    expect(await verifiserToken(prisma, token.access_token, NAA)).toMatchObject({ id: magnus.id, navn: "Magnus" });
    // Tilgangstokenet utløper etter en time.
    expect(await verifiserToken(prisma, token.access_token, new Date(NAA.getTime() + ACCESS_GYLDIG_MS + 1))).toBeNull();
    expect((await hentTilganger(prisma, magnus.id))[0]).toMatchObject({ type: "oauth", navn: "Claude" });
  });

  it("koden virker én gang, krever riktig PKCE-verifier og riktig klient, og utløper", async () => {
    const { prisma, magnus, klient, params } = await medKlient();
    const foresporsel = await validerAutorisasjon(prisma, params);
    const veksle = (kode: string, ekstra: object = {}, naa = NAA) =>
      vekslKode(prisma, { code: kode, client_id: klient.client_id, code_verifier: verifier, ...ekstra }, naa);

    const feilVerifier = await lagAutorisasjonskode(prisma, foresporsel, magnus.id, NAA);
    await expect(veksle(feilVerifier, { code_verifier: "feil-verifier-feil-verifier-feil-verifier-feil" })).rejects.toThrow("PKCE");
    // Et mislykket forsøk bruker opp koden.
    await expect(veksle(feilVerifier)).rejects.toThrow(OAuthFeil);

    const annenKlient = await lagAutorisasjonskode(prisma, foresporsel, magnus.id, NAA);
    await expect(veksle(annenKlient, { client_id: "en-annen" })).rejects.toThrow("annen klient");

    const utlopt = await lagAutorisasjonskode(prisma, foresporsel, magnus.id, NAA);
    await expect(veksle(utlopt, {}, new Date(NAA.getTime() + KODE_GYLDIG_MS + 1))).rejects.toThrow(OAuthFeil);

    const ok = await lagAutorisasjonskode(prisma, foresporsel, magnus.id, NAA);
    await veksle(ok);
    await expect(veksle(ok)).rejects.toThrow(OAuthFeil);
    expect(await prisma.apiNokkel.count()).toBe(1);
  });

  it("avviser ukjent klient, uregistrert redirect_uri og manglende PKCE før brukeren får se samtykke", async () => {
    const { prisma, params } = await medKlient();
    await expect(validerAutorisasjon(prisma, { ...params, client_id: "ukjent" })).rejects.toThrow("Ukjent klient");
    await expect(validerAutorisasjon(prisma, { ...params, redirect_uri: "https://evil.example/cb" })).rejects.toThrow("redirect_uri");
    await expect(validerAutorisasjon(prisma, { ...params, code_challenge_method: "plain" })).rejects.toThrow("PKCE");
    await expect(validerAutorisasjon(prisma, { ...params, code_challenge: undefined })).rejects.toThrow("PKCE");
    await expect(validerAutorisasjon(prisma, { ...params, response_type: "token" })).rejects.toThrow(OAuthFeil);
    await expect(registrerKlient(prisma, { redirect_uris: ["http://evil.example/cb"] })).rejects.toThrow(OAuthFeil);
    await expect(registrerKlient(prisma, {})).rejects.toThrow(OAuthFeil);
  });

  it("fornyelsestoken gir nytt tokenpar og virker bare én gang", async () => {
    const { prisma, magnus, klient, params } = await medKlient();
    const kode = await lagAutorisasjonskode(prisma, await validerAutorisasjon(prisma, params), magnus.id, NAA);
    const forste = await vekslKode(prisma, { code: kode, client_id: klient.client_id, code_verifier: verifier }, NAA);

    const andre = await fornyToken(prisma, { refresh_token: forste.refresh_token, client_id: klient.client_id }, NAA);
    expect(andre.access_token).not.toBe(forste.access_token);
    expect(await verifiserToken(prisma, forste.access_token, NAA)).toBeNull();
    expect(await verifiserToken(prisma, andre.access_token, NAA)).toMatchObject({ id: magnus.id });

    await expect(fornyToken(prisma, { refresh_token: forste.refresh_token }, NAA)).rejects.toThrow(OAuthFeil);
    await expect(fornyToken(prisma, { refresh_token: andre.access_token }, NAA)).rejects.toThrow(OAuthFeil);
    await expect(fornyToken(prisma, { refresh_token: andre.refresh_token, client_id: "en-annen" }, NAA)).rejects.toThrow("annen klient");
  });

  it("metadata peker på riktige endepunkter", () => {
    const m = metadata("https://yappucci.no/");
    expect(m.beskyttetRessurs).toMatchObject({ resource: "https://yappucci.no/api/mcp", authorization_servers: ["https://yappucci.no"] });
    expect(m.autorisasjonsserver).toMatchObject({
      issuer: "https://yappucci.no",
      authorization_endpoint: "https://yappucci.no/admin/koble-til",
      token_endpoint: "https://yappucci.no/api/oauth/token",
      registration_endpoint: "https://yappucci.no/api/oauth/register",
      code_challenge_methods_supported: ["S256"],
    });
  });
});
