import { describe, it, expect } from "vitest";
import { createTestDb } from "../tests/helpers/testDb";
import { buildAuthorize } from "./auth";
import { hashPassword } from "./password";
import { fornyInvitasjon, hentInvitasjon } from "./invitasjon";
import {
  hentProfil, hentVisningsnavn, oppdaterNavn, byttEpost, byttPassord,
  PROFIL_FEIL, NAVN_FEIL, EPOST_FEIL, EPOST_OPPTATT, PASSORD_FEIL, SAMME_PASSORD_FEIL,
} from "./profil";

const PASSORD = "riktig-hest-batteri";

async function oppsett() {
  const prisma = await createTestDb();
  const passord = await hashPassword(PASSORD);
  const kari = await prisma.adminUser.create({ data: { brukernavn: "kari@eksempel.no", navn: "Kari", passord, rolle: "eier" } });
  const ola = await prisma.adminUser.create({ data: { brukernavn: "ola@eksempel.no", navn: "Ola", passord, rolle: "bruker" } });
  return { prisma, kari, ola };
}

describe("profil", () => {
  it("henter profilen med postkassen, og null for en ukjent bruker", async () => {
    const { prisma, kari } = await oppsett();
    await prisma.postkasse.create({ data: { adresse: "kari", navn: "Kari", brukerId: kari.id } });
    expect(await hentProfil(prisma, kari.id)).toMatchObject({ navn: "Kari", epost: "kari@eksempel.no", rolle: "eier", postkasse: "kari" });
    expect(await hentProfil(prisma, 9999)).toBeNull();
    expect(await hentProfil(prisma, NaN)).toBeNull();
  });

  it("endrer navnet og avviser tomt eller for langt navn", async () => {
    const { prisma, kari } = await oppsett();
    await oppdaterNavn(prisma, kari.id, "  Kari Nordmann ");
    expect(await hentVisningsnavn(prisma, kari.id)).toBe("Kari Nordmann");
    await expect(oppdaterNavn(prisma, kari.id, "  ")).rejects.toThrow(NAVN_FEIL);
    await expect(oppdaterNavn(prisma, kari.id, "a".repeat(101))).rejects.toThrow(NAVN_FEIL);
    await expect(oppdaterNavn(prisma, 9999, "Kari")).rejects.toThrow(PROFIL_FEIL);
  }, 30_000);

  it("bytter e-post bare med riktig passord, og innloggingen følger med", async () => {
    const { prisma, kari } = await oppsett();
    await expect(byttEpost(prisma, kari.id, "ny@eksempel.no", "feil-passord")).rejects.toThrow(PASSORD_FEIL);
    await expect(byttEpost(prisma, kari.id, "ikke en adresse", PASSORD)).rejects.toThrow(EPOST_FEIL);
    await expect(byttEpost(prisma, kari.id, "OLA@eksempel.no", PASSORD)).rejects.toThrow(EPOST_OPPTATT);

    await byttEpost(prisma, kari.id, " Ny@Eksempel.no ", PASSORD);
    expect((await hentProfil(prisma, kari.id))?.epost).toBe("ny@eksempel.no");
    const authorize = buildAuthorize(prisma);
    expect(await authorize({ username: "ny@eksempel.no", password: PASSORD })).toMatchObject({ name: "Kari" });
    expect(await authorize({ username: "kari@eksempel.no", password: PASSORD })).toBeNull();
    // Samme adresse på nytt er ikke en feil.
    await byttEpost(prisma, kari.id, "ny@eksempel.no", PASSORD);
  }, 60_000);

  it("bytter passord bare med det gjeldende, og fjerner ubrukte lenker", async () => {
    const { prisma, kari, ola } = await oppsett();
    const { token } = await fornyInvitasjon(prisma, kari.id);
    await expect(byttPassord(prisma, kari.id, "feil-passord", "et-helt-nytt-passord")).rejects.toThrow(PASSORD_FEIL);
    await expect(byttPassord(prisma, kari.id, PASSORD, "kort")).rejects.toThrow(/minst/);
    await expect(byttPassord(prisma, kari.id, PASSORD, PASSORD)).rejects.toThrow(SAMME_PASSORD_FEIL);

    await byttPassord(prisma, kari.id, PASSORD, "et-helt-nytt-passord");
    const authorize = buildAuthorize(prisma);
    expect(await authorize({ username: "kari@eksempel.no", password: "et-helt-nytt-passord" })).not.toBeNull();
    expect(await authorize({ username: "kari@eksempel.no", password: PASSORD })).toBeNull();
    expect(await hentInvitasjon(prisma, token)).toBeNull();
    // Andre brukere er urørt.
    expect(await authorize({ username: ola.brukernavn, password: PASSORD })).not.toBeNull();
  }, 60_000);

  it("en invitert bruker uten passord kan ikke bytte e-post eller passord", async () => {
    const { prisma } = await oppsett();
    const invitert = await prisma.adminUser.create({ data: { brukernavn: "ny@eksempel.no", navn: "Ny", passord: "!invitert" } });
    await expect(byttEpost(prisma, invitert.id, "annen@eksempel.no", "!invitert")).rejects.toThrow(PASSORD_FEIL);
    await expect(byttPassord(prisma, invitert.id, "!invitert", "et-helt-nytt-passord")).rejects.toThrow(PASSORD_FEIL);
  }, 30_000);
});
