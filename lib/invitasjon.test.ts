import { describe, it, expect } from "vitest";
import { createTestDb } from "../tests/helpers/testDb";
import {
  inviterBruker,
  fornyInvitasjon,
  hentInvitasjon,
  fullforInvitasjon,
  hentBrukere,
  slettInvitertBruker,
  validerInvitasjon,
  validerPassord,
  hashToken,
  invitasjonslenke,
  INVITASJON_UGYLDIG,
  BRUKER_FINNES,
  BRUKER_KAN_IKKE_SLETTES,
} from "./invitasjon";
import { buildAuthorize } from "./auth";

const NAA = new Date("2026-11-29T12:00:00.000Z");
const dager = (n: number) => new Date(NAA.getTime() + n * 24 * 60 * 60 * 1000);

describe("validering", () => {
  it("krever navn, gyldig e-post og kjent rolle", () => {
    expect(validerInvitasjon({ navn: "Oskar", epost: "oskar@yappucci.no", rolle: "eier" })).toBeNull();
    expect(validerInvitasjon({ navn: " ", epost: "oskar@yappucci.no", rolle: "eier" })).not.toBeNull();
    expect(validerInvitasjon({ navn: "Oskar", epost: "oskar", rolle: "eier" })).not.toBeNull();
    expect(validerInvitasjon({ navn: "Oskar", epost: "oskar@yappucci.no", rolle: "superadmin" })).not.toBeNull();
  });

  it("krever passord på minst 10 tegn", () => {
    expect(validerPassord("kortkort9")).not.toBeNull();
    expect(validerPassord("langt-nok-passord")).toBeNull();
    expect(validerPassord(undefined)).not.toBeNull();
  });

  it("bygger lenken uten dobbel skråstrek", () => {
    expect(invitasjonslenke("https://yappucci.no/", "abc")).toBe("https://yappucci.no/admin/invitasjon/abc");
  });
});

describe("invitasjonsflyt", () => {
  it("invitert bruker kan ikke logge inn før passordet er valgt, og kan logge inn med e-post etterpå", async () => {
    const prisma = await createTestDb();
    const authorize = buildAuthorize(prisma);
    const { token, brukerId } = await inviterBruker(prisma, { navn: " Oskar ", epost: " Oskar@Yappucci.no ", rolle: "eier" }, NAA);

    // Bare hashen av tokenet ligger i databasen.
    const lagret = await prisma.invitasjon.findFirstOrThrow({ where: { brukerId } });
    expect(lagret.tokenHash).toBe(hashToken(token));
    expect(lagret.tokenHash).not.toContain(token);

    expect(await authorize({ username: "oskar@yappucci.no", password: "!invitert" })).toBeNull();
    expect(await hentInvitasjon(prisma, token, NAA)).toEqual({ navn: "Oskar", epost: "oskar@yappucci.no", erNyBruker: true });
    expect((await hentBrukere(prisma, NAA))[0]).toMatchObject({ status: "invitert", rolle: "eier" });

    expect(await fullforInvitasjon(prisma, token, "langt-nok-passord", NAA)).toEqual({ epost: "oskar@yappucci.no" });

    expect(await authorize({ username: "OSKAR@yappucci.no ", password: "langt-nok-passord" })).toMatchObject({ name: "Oskar", role: "eier" });
    expect(await authorize({ username: "oskar@yappucci.no", password: "feil-passord-her" })).toBeNull();
    expect((await hentBrukere(prisma, NAA))[0]).toMatchObject({ status: "aktiv", lenkeUtloper: null });
  }, 30000);

  it("lenken virker bare én gang", async () => {
    const prisma = await createTestDb();
    const { token } = await inviterBruker(prisma, { navn: "Simen", epost: "simen@yappucci.no", rolle: "eier" }, NAA);
    await fullforInvitasjon(prisma, token, "langt-nok-passord", NAA);

    await expect(fullforInvitasjon(prisma, token, "et-annet-passord", NAA)).rejects.toThrow(INVITASJON_UGYLDIG);
    expect(await hentInvitasjon(prisma, token, NAA)).toBeNull();
    // Det første passordet står.
    expect(await buildAuthorize(prisma)({ username: "simen@yappucci.no", password: "langt-nok-passord" })).not.toBeNull();
  }, 30000);

  it("avviser utløpt lenke, ukjent token og for kort passord uten å endre noe", async () => {
    const prisma = await createTestDb();
    const { token } = await inviterBruker(prisma, { navn: "Simen", epost: "simen@yappucci.no", rolle: "eier" }, NAA);

    await expect(fullforInvitasjon(prisma, token, "langt-nok-passord", dager(8))).rejects.toThrow(INVITASJON_UGYLDIG);
    await expect(fullforInvitasjon(prisma, "x".repeat(43), "langt-nok-passord", NAA)).rejects.toThrow(INVITASJON_UGYLDIG);
    await expect(fullforInvitasjon(prisma, token, "kort", NAA)).rejects.toThrow("minst 10 tegn");
    expect(await hentInvitasjon(prisma, token, dager(8))).toBeNull();
    expect(await hentInvitasjon(prisma, "", NAA)).toBeNull();
    expect((await hentBrukere(prisma, dager(8)))[0].status).toBe("utlopt");
    // Fortsatt ubrukt og gyldig innenfor fristen.
    expect(await hentInvitasjon(prisma, token, dager(6))).not.toBeNull();
  }, 30000);

  it("ny lenke gjør den gamle ugyldig, og gir en aktiv bruker nytt passord uten å låse hen ute i mellomtiden", async () => {
    const prisma = await createTestDb();
    const authorize = buildAuthorize(prisma);
    const forste = await inviterBruker(prisma, { navn: "Magnus", epost: "magnus@yappucci.no", rolle: "eier" }, NAA);
    const andre = await fornyInvitasjon(prisma, forste.brukerId, NAA);

    expect(await hentInvitasjon(prisma, forste.token, NAA)).toBeNull();
    await fullforInvitasjon(prisma, andre.token, "forste-passordet", NAA);

    const nytt = await fornyInvitasjon(prisma, forste.brukerId, NAA);
    expect(await hentInvitasjon(prisma, nytt.token, NAA)).toMatchObject({ erNyBruker: false });
    expect(await authorize({ username: "magnus@yappucci.no", password: "forste-passordet" })).not.toBeNull();

    await fullforInvitasjon(prisma, nytt.token, "andre-passordet!", NAA);
    expect(await authorize({ username: "magnus@yappucci.no", password: "forste-passordet" })).toBeNull();
    expect(await authorize({ username: "magnus@yappucci.no", password: "andre-passordet!" })).not.toBeNull();
  }, 60000);

  it("avviser en e-post som allerede er i bruk, uavhengig av store bokstaver", async () => {
    const prisma = await createTestDb();
    await inviterBruker(prisma, { navn: "Magnus", epost: "magnus@yappucci.no", rolle: "eier" }, NAA);
    await expect(inviterBruker(prisma, { navn: "M", epost: "MAGNUS@yappucci.no", rolle: "bruker" }, NAA)).rejects.toThrow(BRUKER_FINNES);
    expect(await prisma.adminUser.count()).toBe(1);
  });

  it("en invitasjon kan trekkes tilbake, men ikke en aktiv bruker eller en med registrerte data", async () => {
    const prisma = await createTestDb();
    const feil = await inviterBruker(prisma, { navn: "Feil", epost: "feil@example.com", rolle: "eier" }, NAA);
    await slettInvitertBruker(prisma, feil.brukerId);
    expect(await prisma.adminUser.count()).toBe(0);
    expect(await prisma.invitasjon.count()).toBe(0);

    const aktiv = await inviterBruker(prisma, { navn: "Aktiv", epost: "aktiv@example.com", rolle: "eier" }, NAA);
    await fullforInvitasjon(prisma, aktiv.token, "langt-nok-passord", NAA);
    await expect(slettInvitertBruker(prisma, aktiv.brukerId)).rejects.toThrow(BRUKER_KAN_IKKE_SLETTES);

    const medData = await inviterBruker(prisma, { navn: "Data", epost: "data@example.com", rolle: "eier" }, NAA);
    const eiendom = await prisma.bolig.create({ data: { tittel: "A", adresse: "A", by: "Ålesund", type: "salg", beskrivelse: "" } });
    await prisma.kapitalinnskudd.create({ data: { eiendomId: eiendom.id, brukerId: medData.brukerId, dato: NAA, belop: 1000 } });
    await expect(slettInvitertBruker(prisma, medData.brukerId)).rejects.toThrow(BRUKER_KAN_IKKE_SLETTES);
    expect(await prisma.adminUser.count()).toBe(2);
  }, 30000);
});
