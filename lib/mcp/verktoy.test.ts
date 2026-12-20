import { describe, it, expect } from "vitest";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createTestDb } from "../../tests/helpers/testDb";
import { registrerVerktoy } from "./verktoy";
import type { McpBruker } from "./tilgang";

type Db = Awaited<ReturnType<typeof createTestDb>>;

// Kobler en ekte MCP-klient til serveren i minnet, som brukeren `bruker`.
async function kobleTil(prisma: Db, bruker: McpBruker) {
  const server = new McpServer({ name: "test", version: "1.0.0" });
  registrerVerktoy(server, { prisma, bruker });
  const [klientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const klient = new Client({ name: "test-klient", version: "1.0.0" });
  await klient.connect(klientTransport);

  async function kall(navn: string, args: Record<string, unknown> = {}) {
    const svar = await klient.callTool({ name: navn, arguments: args });
    const tekst = (svar.content as Array<{ type: string; text: string }>)[0].text;
    return { feil: svar.isError === true, tekst, data: svar.isError ? null : JSON.parse(tekst) };
  }
  return { klient, kall };
}

async function oppsett() {
  const prisma = await createTestDb();
  const magnus = await prisma.adminUser.create({ data: { brukernavn: "magnus@yappucci.no", passord: "x", navn: "Magnus", rolle: "eier" } });
  const oskar = await prisma.adminUser.create({ data: { brukernavn: "oskar@yappucci.no", passord: "x", navn: "Oskar", rolle: "eier" } });
  const somMagnus = await kobleTil(prisma, { id: magnus.id, navn: "Magnus", rolle: "eier" });
  const somOskar = await kobleTil(prisma, { id: oskar.id, navn: "Oskar", rolle: "eier" });
  return { prisma, magnus, oskar, somMagnus, somOskar };
}

describe("MCP-verktøy", () => {
  it("eksponerer verktøyene med skjema, og merker lesing, skriving og sletting riktig", async () => {
    const { somMagnus } = await oppsett();
    const { tools } = await somMagnus.klient.listTools();
    const navn = tools.map((t) => t.name);

    expect(tools.length).toBeGreaterThanOrEqual(40);
    expect(new Set(navn).size).toBe(navn.length);
    for (const forventet of ["list_eiendommer", "registrer_utgift", "registrer_timer", "opprett_oppgave", "lagre_liste", "hent_fortjeneste", "sett_tilgjengelighet"]) {
      expect(navn).toContain(forventet);
    }
    // Ingen verktøy for brukeradministrasjon eller nøkler.
    expect(navn.filter((n) => /inviter|invitasjon|passord|nokkel/.test(n))).toEqual([]);

    const finn = (n: string) => tools.find((t) => t.name === n)!;
    expect(finn("list_utgifter").annotations).toMatchObject({ readOnlyHint: true, destructiveHint: false });
    expect(finn("registrer_utgift").annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false });
    expect(finn("slett_utgift").annotations).toMatchObject({ readOnlyHint: false, destructiveHint: true });
    for (const t of tools.filter((t) => t.name.startsWith("slett_"))) expect(t.annotations?.destructiveHint).toBe(true);
    expect(finn("registrer_utgift").inputSchema.required).toEqual(expect.arrayContaining(["eiendomId", "dato", "belop"]));
  });

  it("en hel arbeidsøkt: eiendom, delprosjekt, budsjett, utgift, timer, innskudd og oppgave havner riktig", async () => {
    const { prisma, magnus, oskar, somMagnus } = await oppsett();
    const { kall } = somMagnus;

    expect((await kall("hvem_er_jeg")).data).toMatchObject({ bruker: "Magnus", rolle: "eier" });

    const eiendom = (await kall("opprett_eiendom", { tittel: "Spjelkavika", adresse: "Spjelkavik", by: "Ålesund", type: "salg", kjopesum: 4_060_000 })).data;
    expect(eiendom.status).toBe("vurderes");
    const eiendomId = eiendom.id;
    expect((await kall("list_eiendommer")).data).toEqual([expect.objectContaining({ id: eiendomId, tittel: "Spjelkavika" })]);

    await kall("oppdater_eiendom", { eiendomId, status: "under_oppussing", estimertVerdiEtterOppussing: 7_000_000, prosjektStart: "2025-08-15", planlagtFerdig: "2026-07-17" });
    const bad = (await kall("opprett_delprosjekt", { eiendomId, navn: "Bad" })).data;
    await kall("legg_til_budsjettpost", { eiendomId, delprosjektId: bad.id, kategori: "Fliser", beskrivelse: "Gulvfliser", pris: 1500, antall: 8 });

    const utgift = await kall("registrer_utgift", { eiendomId, dato: "2026-03-28", belop: 25865.5, kategori: "Fliser", leverandor: "Megaflis", delprosjektId: bad.id, betaltAv: "oskar" });
    expect(utgift.feil).toBe(false);
    await kall("registrer_utgift", { eiendomId, dato: "2026-03-29", belop: 215.84, kategori: "Strøm" });
    await kall("registrer_timer", { eiendomId, delprosjektId: bad.id, dato: "2026-03-30", timer: 7.5, beskrivelse: "Flislegging" });
    await kall("registrer_innskudd", { eiendomId, dato: "2026-03-01", belop: 100000, innbetaltAv: "Magnus" });
    await kall("registrer_innskudd", { eiendomId, dato: "2026-03-02", belop: 300000, innbetaltAv: "ingen", beskrivelse: "Lån" });
    const oppgave = (await kall("opprett_oppgave", { eiendomId, tittel: "Fuge bad", ansvarlige: ["Magnus", "Oskar"], frist: "2027-01-15", estimerteTimer: 2.5 })).data;

    // Det som ligger i databasen er det samme som skjermbildene ville lagret.
    const lagretUtgift = await prisma.utgift.findUniqueOrThrow({ where: { id: utgift.data.id } });
    expect(lagretUtgift).toMatchObject({ belop: 25865.5, kategori: "Fliser", delprosjektId: bad.id, betaltAvBrukerId: oskar.id });
    expect((await prisma.timeregistrering.findFirstOrThrow()).brukerId).toBe(magnus.id);

    const oversikt = (await kall("hent_eiendom", { eiendomId })).data.oversikt;
    expect(oversikt.totalUtgifter).toBe(26081.34);
    expect(oversikt.planlagteKostnader).toBe(12000);
    expect(oversikt.driftskonto).toEqual({ innbetalt: 400000, betaltFraDriftskonto: 215.84, saldo: 399784.16 });
    expect(oversikt.totaleTimer).toBe(7.5);

    const utgifter = (await kall("list_utgifter", { eiendomId, sok: "megaflis" })).data;
    expect(utgifter).toMatchObject({ antall: 1, sum: 25865.5 });
    expect(utgifter.utgifter[0]).toMatchObject({ betaltAv: "Oskar", delprosjekt: "Bad" });

    expect((await kall("list_oppgaver", { eiendomId })).data).toEqual([
      expect.objectContaining({ id: oppgave.id, tittel: "Fuge bad", ansvarlige: ["Magnus", "Oskar"], frist: "2027-01-15", status: "apen" }),
    ]);
    await kall("oppdater_oppgave", { eiendomId, oppgaveId: oppgave.id, frist: null, ansvarlige: ["Oskar"] });
    await kall("sett_oppgave_status", { eiendomId, oppgaveId: oppgave.id, status: "ferdig" });
    expect((await kall("list_oppgaver", { eiendomId })).data).toEqual([]);
    expect((await kall("list_oppgaver", { eiendomId, inkluderFerdige: true })).data[0]).toMatchObject({ tittel: "Fuge bad", frist: null, ansvarlige: ["Oskar"], estimerteTimer: 2.5, status: "ferdig" });

    const fortjeneste = (await kall("hent_fortjeneste", { eiendomId })).data;
    expect(fortjeneste).toMatchObject({ beregnet: true, estimert: true, salgssum: 7_000_000 });
  }, 60000);

  it("gir forklarende feil i stedet for å lagre noe galt", async () => {
    const { prisma, somMagnus } = await oppsett();
    const { kall } = somMagnus;
    const a = (await kall("opprett_eiendom", { tittel: "A", adresse: "A", by: "Ålesund", type: "salg" })).data.id;
    const b = (await kall("opprett_eiendom", { tittel: "B", adresse: "B", by: "Ålesund", type: "salg" })).data.id;
    const badPaaB = (await kall("opprett_delprosjekt", { eiendomId: b, navn: "Bad" })).data.id;

    const ukjentEiendom = await kall("registrer_utgift", { eiendomId: 999, dato: "2026-01-01", belop: 100 });
    expect(ukjentEiendom).toMatchObject({ feil: true });
    expect(ukjentEiendom.tekst).toContain("list_eiendommer");

    // Delprosjekt fra en annen eiendom.
    expect((await kall("registrer_utgift", { eiendomId: a, dato: "2026-01-01", belop: 100, delprosjektId: badPaaB })).feil).toBe(true);
    const ukjentPerson = await kall("registrer_utgift", { eiendomId: a, dato: "2026-01-01", belop: 100, betaltAv: "Dima" });
    expect(ukjentPerson.tekst).toContain("Magnus, Oskar");
    expect((await kall("registrer_utgift", { eiendomId: a, dato: "2026-01-01", belop: 100.555 })).feil).toBe(true);
    expect((await kall("registrer_utgift", { eiendomId: a, dato: "2026-02-30", belop: 100 })).feil).toBe(true);
    expect((await kall("registrer_utgift", { eiendomId: a, dato: "30.01.2026", belop: 100 })).feil).toBe(true);
    expect((await kall("oppdater_eiendom", { eiendomId: a, status: "utleid" })).tekst).toContain("ikke gyldig for type");
    expect((await kall("registrer_timer", { eiendomId: a, delprosjektId: badPaaB, dato: "2026-01-01", timer: 5 })).feil).toBe(true);
    expect((await kall("registrer_timer", { eiendomId: b, delprosjektId: badPaaB, dato: "2026-01-01", timer: 25 })).feil).toBe(true);

    expect(await prisma.utgift.count()).toBe(0);
    expect(await prisma.timeregistrering.count()).toBe(0);
  }, 60000);

  it("handler som den innloggede brukeren: egne timer og egen tilgjengelighet, og kan ikke slette andres", async () => {
    const { prisma, magnus, oskar, somMagnus, somOskar } = await oppsett();
    const eiendomId = (await somMagnus.kall("opprett_eiendom", { tittel: "A", adresse: "A", by: "Ålesund", type: "salg" })).data.id;
    const delprosjektId = (await somMagnus.kall("opprett_delprosjekt", { eiendomId, navn: "Bad" })).data.id;

    const magnusTimer = (await somMagnus.kall("registrer_timer", { eiendomId, delprosjektId, dato: "2026-04-01", timer: 5 })).data.id;
    await somOskar.kall("registrer_timer", { eiendomId, delprosjektId, dato: "2026-04-01", timer: 3 });
    expect((await somMagnus.kall("list_timer", { eiendomId })).data.perPerson).toEqual({ Magnus: 5, Oskar: 3 });

    expect((await somOskar.kall("slett_timer", { timeregistreringId: magnusTimer })).feil).toBe(true);
    expect(await prisma.timeregistrering.count({ where: { brukerId: magnus.id } })).toBe(1);
    expect((await somMagnus.kall("slett_timer", { timeregistreringId: magnusTimer })).feil).toBe(false);

    // Timer på navn, uten id-er: «4 timer på badet i dag».
    const kjokkenId = (await somMagnus.kall("opprett_delprosjekt", { eiendomId, navn: "Kjøkken" })).data.id;
    const iDag = (await somMagnus.kall("hvem_er_jeg")).data.iDag;
    const paaNavn = (await somMagnus.kall("registrer_timer", { timer: 4, prosjekt: "badet", beskrivelse: " Fuging " })).data;
    expect(paaNavn).toMatchObject({ fortPaa: "Magnus", timer: 4, prosjekt: "Bad", hus: "A", dato: iDag, timerDenneUken: 4 });
    expect(await prisma.timeregistrering.findUnique({ where: { id: paaNavn.id } })).toMatchObject({ brukerId: magnus.id, delprosjektId, beskrivelse: "Fuging" });
    // Uten prosjekt: samme som forrige føring. Med nytt prosjekt og dato: det som er oppgitt.
    expect((await somMagnus.kall("registrer_timer", { timer: 1.5 })).data).toMatchObject({ prosjekt: "Bad", dato: iDag });
    expect((await somMagnus.kall("registrer_timer", { timer: 2, prosjekt: "kjøkken", hus: "a", dato: "2026-04-02" })).data).toMatchObject({ prosjekt: "Kjøkken", dato: "2026-04-02" });
    // Ukjent prosjekt lagrer ingenting og lister valgene.
    const ukjent = await somMagnus.kall("registrer_timer", { timer: 2, prosjekt: "garasje" });
    expect(ukjent.feil).toBe(true);
    expect(ukjent.tekst).toContain("Bad");
    expect(await prisma.timeregistrering.count({ where: { brukerId: magnus.id } })).toBe(3);

    const mine = (await somMagnus.kall("mine_timer")).data;
    expect(mine.hus).toEqual([{ id: eiendomId, navn: "A", prosjekter: expect.arrayContaining(["Bad", "Kjøkken"]) }]);
    expect(mine.sisteForinger.map((f: { timer: number; prosjekt: string }) => [f.timer, f.prosjekt])).toEqual([[2, "Kjøkken"], [1.5, "Bad"], [4, "Bad"]]);
    expect(mine.timerDenneUken).toBe(5.5);
    expect(kjokkenId).toBeGreaterThan(0);

    // Flere dager på rad, og fjerning av en periode.
    expect((await somOskar.kall("sett_tilgjengelighet", { dato: "2027-07-01", tilOgMed: "2027-07-04", status: "ikke_ledig" })).data).toEqual({ antallDager: 4 });
    expect((await somOskar.kall("sett_tilgjengelighet", { dato: "2027-07-01", tilOgMed: "2027-07-04", status: "ledig", gjentaUkerAntall: 2 })).feil).toBe(true);
    expect((await somMagnus.kall("fjern_tilgjengelighet_periode", { fra: "2027-07-01", til: "2027-07-04" })).data).toEqual({ antallFjernet: 0 });
    expect((await somOskar.kall("fjern_tilgjengelighet_periode", { fra: "2027-07-02", til: "2027-07-10" })).data).toEqual({ antallFjernet: 3 });

    // Oppgaver med start og ferdig vises i kalenderen.
    const planlagt = (await somMagnus.kall("opprett_oppgave", { eiendomId, tittel: "Male", start: "2027-07-05", frist: "2027-07-08" })).data.id;
    expect((await somMagnus.kall("opprett_oppgave", { eiendomId, tittel: "Feil", start: "2027-07-09", frist: "2027-07-08" })).feil).toBe(true);
    await somMagnus.kall("oppdater_oppgave", { eiendomId, oppgaveId: planlagt, status: "pagar" });
    expect((await somMagnus.kall("list_oppgaver", { eiendomId })).data).toEqual([expect.objectContaining({ id: planlagt, start: "2027-07-05", frist: "2027-07-08", status: "pagar" })]);
    const juli = (await somMagnus.kall("hent_kalender", { fra: "2027-07-01", til: "2027-07-31" })).data;
    expect(juli.oppgaver).toEqual([expect.objectContaining({ tittel: "Male", visesFra: "2027-07-05", visesTil: "2027-07-08" })]);
    expect(juli.tilgjengelighet.map((t: { dato: string }) => t.dato)).toEqual(["2027-07-01"]);
    await somMagnus.kall("slett_oppgave", { eiendomId, oppgaveId: planlagt });

    await somOskar.kall("sett_tilgjengelighet", { dato: "2026-12-05", status: "ledig", fraKl: "09:00", tilKl: "16:00", gjentaUkerAntall: 2 });
    const kalender = (await somMagnus.kall("hent_kalender", { fra: "2026-12-01", til: "2026-12-31" })).data;
    expect(kalender.tilgjengelighet.map((t: { dato: string; person: string; erMin: boolean }) => [t.dato, t.person, t.erMin])).toEqual([
      ["2026-12-05", "Oskar", false],
      ["2026-12-12", "Oskar", false],
    ]);
    const oskarsDag = (await prisma.tilgjengelighet.findFirstOrThrow({ where: { brukerId: oskar.id } })).id;
    expect((await somMagnus.kall("slett_tilgjengelighet", { tilgjengelighetId: oskarsDag })).feil).toBe(true);
  }, 60000);

  it("lister lagres med versjonskontroll, og bare eiere kan endre fordelingsnøkkelen", async () => {
    const { prisma, somMagnus } = await oppsett();
    const { kall } = somMagnus;
    const eiendomId = (await kall("opprett_eiendom", { tittel: "A", adresse: "A", by: "Ålesund", type: "salg" })).data.id;

    const liste = (await kall("opprett_liste", { eiendomId, navn: "Handleliste", kolonner: ["Butikk", "Vare"], rader: [{ celler: ["Byggern", "Gips"] }], avkrysning: true })).data;
    const rader = [{ ferdig: true, celler: ["Byggern", "Gips"] }, { ferdig: false, celler: ["Europris", "Vifte"] }];
    expect((await kall("lagre_liste", { eiendomId, listeId: liste.id, versjon: 1, navn: "Handleliste", kolonner: ["Butikk", "Vare"], rader, avkrysning: true })).data).toEqual({ versjon: 2 });
    const utdatert = await kall("lagre_liste", { eiendomId, listeId: liste.id, versjon: 1, navn: "X", kolonner: ["a"], rader: [], avkrysning: false });
    expect(utdatert.tekst).toContain("endret av en annen");
    expect((await kall("list_lister", { eiendomId })).data[0]).toMatchObject({ versjon: 2, rader });

    const gjest = await prisma.adminUser.create({ data: { brukernavn: "gjest@example.com", passord: "x", navn: "Gjest", rolle: "bruker" } });
    const somGjest = await kobleTil(prisma, { id: gjest.id, navn: "Gjest", rolle: "bruker" });
    expect((await somGjest.kall("oppdater_innstillinger", { arbeidstimerAndelProsent: 50, kapitalAndelProsent: 50 })).tekst).toContain("Bare eiere");
    expect((await kall("oppdater_innstillinger", { arbeidstimerAndelProsent: 20, kapitalAndelProsent: 5 })).data).toEqual({ arbeidstimerAndelProsent: 20, kapitalAndelProsent: 5 });
    expect((await kall("oppdater_innstillinger", { arbeidstimerAndelProsent: 80, kapitalAndelProsent: 30 })).feil).toBe(true);
  }, 60000);

  it("lar Claude lese og sende inn ønsker, og bare eiere sette status", async () => {
    const { prisma, somMagnus } = await oppsett();
    const ola = await prisma.adminUser.create({ data: { brukernavn: "ola@yappucci.no", passord: "x", navn: "Ola", rolle: "ansatt" } });
    const somOla = await kobleTil(prisma, { id: ola.id, navn: "Ola", rolle: "ansatt" });

    const { id } = (await somOla.kall("opprett_onske", { tittel: "Eksport til Excel", beskrivelse: "Av timelisten" })).data;
    expect((await somMagnus.kall("list_onsker")).data).toEqual([
      expect.objectContaining({ id, tittel: "Eksport til Excel", beskrivelse: "Av timelisten", type: "onske", status: "ny", fra: "Ola", stemmer: 1 }),
    ]);

    expect((await somOla.kall("sett_onske_status", { onskeId: id, status: "ferdig" })).feil).toBe(true);
    expect((await somMagnus.kall("sett_onske_status", { onskeId: id, status: "ferdig", svar: "Lagt ut" })).feil).toBe(false);
    expect((await somMagnus.kall("list_onsker")).data).toEqual([]);
    expect((await somMagnus.kall("list_onsker", { inkluderAvsluttede: true })).data[0]).toMatchObject({ status: "ferdig", svar: "Lagt ut" });
  });
});
