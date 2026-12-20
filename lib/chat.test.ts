import { describe, it, expect } from "vitest";
import { createTestDb } from "../tests/helpers/testDb";
import {
  validerMelding,
  direkteNokkel,
  finnEllerOpprettSamtale,
  sendMelding,
  hentMeldinger,
  merkLest,
  tellUlesteMeldinger,
  hentSamtaleoversikt,
  tellMeldingerPerOppgave,
  SAMTALE_FEIL,
  MOTTAKER_FEIL,
  EGEN_SAMTALE_FEIL,
  TOM_MELDING_FEIL,
  LANG_MELDING_FEIL,
} from "./chat";

async function oppsett() {
  const prisma = await createTestDb();
  const bruker = (brukernavn: string, navn: string) =>
    prisma.adminUser.create({ data: { brukernavn, passord: "x", navn, rolle: "eier" } });
  const magnus = await bruker("magnus", "Magnus");
  const simen = await bruker("simen", "Simen");
  const oskar = await bruker("oskar", "Oskar");
  const hus = await prisma.bolig.create({
    data: { tittel: "Kjøpmannsgata 12", adresse: "Kjøpmannsgata 12", by: "Ålesund", type: "enebolig", beskrivelse: "" },
  });
  const oppgave = await prisma.oppgave.create({ data: { eiendomId: hus.id, tittel: "Legge gulv i stua" } });
  return { prisma, magnus, simen, oskar, hus, oppgave };
}

describe("validerMelding", () => {
  it("krever tekst og setter en grense for lengde", () => {
    expect(validerMelding("Hei")).toBeNull();
    expect(validerMelding("   ")).toBe(TOM_MELDING_FEIL);
    expect(validerMelding(undefined)).toBe(TOM_MELDING_FEIL);
    expect(validerMelding("x".repeat(4000))).toBeNull();
    expect(validerMelding("x".repeat(4001))).toBe(LANG_MELDING_FEIL);
  });
});

describe("direkteNokkel", () => {
  it("er lik uansett hvem som starter", () => {
    expect(direkteNokkel(7, 3)).toBe("3-7");
    expect(direkteNokkel(3, 7)).toBe("3-7");
  });
});

describe("samtaler", () => {
  it("gir én hovedtråd per eiendom og én tråd per oppgave", async () => {
    const { prisma, magnus, simen, hus, oppgave } = await oppsett();
    const a = await finnEllerOpprettSamtale(prisma, magnus.id, { type: "prosjekt", eiendomId: hus.id });
    const b = await finnEllerOpprettSamtale(prisma, simen.id, { type: "prosjekt", eiendomId: hus.id });
    expect(b.id).toBe(a.id);
    const c = await finnEllerOpprettSamtale(prisma, magnus.id, { type: "oppgave", oppgaveId: oppgave.id });
    const d = await finnEllerOpprettSamtale(prisma, simen.id, { type: "oppgave", oppgaveId: oppgave.id });
    expect(d.id).toBe(c.id);
    expect(c.id).not.toBe(a.id);
    await expect(finnEllerOpprettSamtale(prisma, magnus.id, { type: "prosjekt", eiendomId: 9999 })).rejects.toThrow(SAMTALE_FEIL);
    await expect(finnEllerOpprettSamtale(prisma, magnus.id, { type: "oppgave", oppgaveId: 9999 })).rejects.toThrow(SAMTALE_FEIL);
  });

  it("gir én direktesamtale per par, uansett hvem som åpner den", async () => {
    const { prisma, magnus, simen, oskar } = await oppsett();
    const a = await finnEllerOpprettSamtale(prisma, magnus.id, { type: "direkte", brukerId: simen.id });
    const b = await finnEllerOpprettSamtale(prisma, simen.id, { type: "direkte", brukerId: magnus.id });
    const c = await finnEllerOpprettSamtale(prisma, magnus.id, { type: "direkte", brukerId: oskar.id });
    expect(b.id).toBe(a.id);
    expect(c.id).not.toBe(a.id);
    await expect(finnEllerOpprettSamtale(prisma, magnus.id, { type: "direkte", brukerId: magnus.id })).rejects.toThrow(EGEN_SAMTALE_FEIL);
    await expect(finnEllerOpprettSamtale(prisma, magnus.id, { type: "direkte", brukerId: 9999 })).rejects.toThrow(MOTTAKER_FEIL);
  });

  it("slipper bare de to inn i en direktesamtale", async () => {
    const { prisma, magnus, simen, oskar } = await oppsett();
    const { id } = await finnEllerOpprettSamtale(prisma, magnus.id, { type: "direkte", brukerId: simen.id });
    await sendMelding(prisma, id, magnus.id, "Bare til deg");
    expect(await hentMeldinger(prisma, id, simen.id)).toHaveLength(1);
    await expect(hentMeldinger(prisma, id, oskar.id)).rejects.toThrow(SAMTALE_FEIL);
    await expect(sendMelding(prisma, id, oskar.id, "Hei")).rejects.toThrow(SAMTALE_FEIL);
    await expect(merkLest(prisma, id, oskar.id)).rejects.toThrow(SAMTALE_FEIL);
    expect(await tellUlesteMeldinger(prisma, oskar.id)).toBe(0);
    expect((await hentSamtaleoversikt(prisma, oskar.id)).direkte.every((d) => d.samtaleId === null)).toBe(true);
  });
});

describe("meldinger", () => {
  it("lagrer meldingen med avsender og avviser tom og for lang tekst", async () => {
    const { prisma, magnus, hus } = await oppsett();
    const { id } = await finnEllerOpprettSamtale(prisma, magnus.id, { type: "prosjekt", eiendomId: hus.id });
    const sendt = await sendMelding(prisma, id, magnus.id, "  Gulvet kommer torsdag ", new Date("2026-12-16T10:00:00Z"));
    expect(sendt).toMatchObject({ tekst: "Gulvet kommer torsdag", opprettet: "2026-12-16T10:00:00.000Z", avsender: { id: magnus.id, navn: "Magnus" } });
    await expect(sendMelding(prisma, id, magnus.id, "  ")).rejects.toThrow(TOM_MELDING_FEIL);
    await expect(sendMelding(prisma, id, magnus.id, "x".repeat(4001))).rejects.toThrow(LANG_MELDING_FEIL);
    await expect(sendMelding(prisma, 9999, magnus.id, "Hei")).rejects.toThrow(SAMTALE_FEIL);
    expect(await hentMeldinger(prisma, id, magnus.id)).toEqual([sendt]);
  });

  it("henter nyeste side, eldre sider og det som er kommet siden", async () => {
    const { prisma, magnus, hus } = await oppsett();
    const { id } = await finnEllerOpprettSamtale(prisma, magnus.id, { type: "prosjekt", eiendomId: hus.id });
    const sendt = [];
    for (let i = 1; i <= 5; i++) sendt.push(await sendMelding(prisma, id, magnus.id, `Melding ${i}`));
    const tekster = (m: Array<{ tekst: string }>) => m.map((x) => x.tekst);
    expect(tekster(await hentMeldinger(prisma, id, magnus.id, { antall: 2 }))).toEqual(["Melding 4", "Melding 5"]);
    expect(tekster(await hentMeldinger(prisma, id, magnus.id, { antall: 2, forId: sendt[3].id }))).toEqual(["Melding 2", "Melding 3"]);
    expect(tekster(await hentMeldinger(prisma, id, magnus.id, { etterId: sendt[2].id }))).toEqual(["Melding 4", "Melding 5"]);
    expect(await hentMeldinger(prisma, id, magnus.id, { etterId: sendt[4].id })).toEqual([]);
  });

  it("beholder meldingene når avsenderen slettes", async () => {
    const { prisma, magnus, simen, hus } = await oppsett();
    const { id } = await finnEllerOpprettSamtale(prisma, simen.id, { type: "prosjekt", eiendomId: hus.id });
    await sendMelding(prisma, id, simen.id, "Hei");
    await prisma.adminUser.delete({ where: { id: simen.id } });
    expect(await hentMeldinger(prisma, id, magnus.id)).toMatchObject([{ tekst: "Hei", avsender: null }]);
  });
});

describe("ulest", () => {
  it("teller andres meldinger i prosjekttråden til de er lest", async () => {
    const { prisma, magnus, simen, hus } = await oppsett();
    const { id } = await finnEllerOpprettSamtale(prisma, magnus.id, { type: "prosjekt", eiendomId: hus.id });
    await sendMelding(prisma, id, magnus.id, "En");
    await sendMelding(prisma, id, magnus.id, "To");
    expect(await tellUlesteMeldinger(prisma, magnus.id)).toBe(0);
    expect(await tellUlesteMeldinger(prisma, simen.id)).toBe(2);
    await merkLest(prisma, id, simen.id);
    expect(await tellUlesteMeldinger(prisma, simen.id)).toBe(0);
    await sendMelding(prisma, id, simen.id, "Svar");
    await sendMelding(prisma, id, magnus.id, "Tre");
    expect(await tellUlesteMeldinger(prisma, simen.id)).toBe(1);
    expect(await tellUlesteMeldinger(prisma, magnus.id)).toBe(0);
  });

  it("varsler om oppgavetråder bare til ansvarlige og de som har vært inne", async () => {
    const { prisma, magnus, simen, oskar, oppgave } = await oppsett();
    await prisma.oppgaveAnsvarlig.create({ data: { oppgaveId: oppgave.id, brukerId: simen.id } });
    const { id } = await finnEllerOpprettSamtale(prisma, magnus.id, { type: "oppgave", oppgaveId: oppgave.id });
    await sendMelding(prisma, id, magnus.id, "Hvilket gulv?");
    expect(await tellUlesteMeldinger(prisma, simen.id)).toBe(1);
    expect(await tellUlesteMeldinger(prisma, oskar.id)).toBe(0);
    await merkLest(prisma, id, oskar.id);
    await sendMelding(prisma, id, magnus.id, "Eik eller ask?");
    expect(await tellUlesteMeldinger(prisma, oskar.id)).toBe(1);
    expect(await tellUlesteMeldinger(prisma, simen.id)).toBe(2);
  });

  it("teller direktemeldinger for mottakeren", async () => {
    const { prisma, magnus, simen } = await oppsett();
    const { id } = await finnEllerOpprettSamtale(prisma, magnus.id, { type: "direkte", brukerId: simen.id });
    await sendMelding(prisma, id, magnus.id, "Har du nøkkelen?");
    expect(await tellUlesteMeldinger(prisma, simen.id)).toBe(1);
    expect(await tellUlesteMeldinger(prisma, magnus.id)).toBe(0);
  });
});

describe("hentSamtaleoversikt", () => {
  it("viser alle eiendommer og kolleger, og oppgavetråder som er i bruk", async () => {
    const { prisma, magnus, simen, oskar, hus, oppgave } = await oppsett();
    const annetHus = await prisma.bolig.create({
      data: { tittel: "Apotekergata 3", adresse: "Apotekergata 3", by: "Ålesund", type: "leilighet", beskrivelse: "" },
    });
    const stille = await prisma.oppgave.create({ data: { eiendomId: hus.id, tittel: "Male" } });
    await finnEllerOpprettSamtale(prisma, magnus.id, { type: "oppgave", oppgaveId: stille.id });

    const prosjekt = await finnEllerOpprettSamtale(prisma, magnus.id, { type: "prosjekt", eiendomId: hus.id });
    await sendMelding(prisma, prosjekt.id, magnus.id, "Hei", new Date("2026-12-16T10:00:00Z"));
    const trad = await finnEllerOpprettSamtale(prisma, magnus.id, { type: "oppgave", oppgaveId: oppgave.id });
    await sendMelding(prisma, trad.id, magnus.id, "Hei", new Date("2026-12-16T11:00:00Z"));
    const dm = await finnEllerOpprettSamtale(prisma, oskar.id, { type: "direkte", brukerId: simen.id });
    await sendMelding(prisma, dm.id, oskar.id, "Hei", new Date("2026-12-16T12:00:00Z"));

    const oversikt = await hentSamtaleoversikt(prisma, simen.id);
    expect(oversikt.prosjekter).toMatchObject([
      { eiendomId: hus.id, samtaleId: prosjekt.id, tittel: "Kjøpmannsgata 12", ulest: 1, sistAktivitet: "2026-12-16T10:00:00.000Z" },
      { eiendomId: annetHus.id, samtaleId: null, ulest: 0, sistAktivitet: null },
    ]);
    expect(oversikt.direkte).toMatchObject([
      { brukerId: oskar.id, tittel: "Oskar", samtaleId: dm.id, ulest: 1 },
      { brukerId: magnus.id, tittel: "Magnus", samtaleId: null, ulest: 0 },
    ]);
    expect(oversikt.oppgaver).toMatchObject([
      { oppgaveId: oppgave.id, eiendomId: hus.id, tittel: "Legge gulv i stua", undertittel: "Kjøpmannsgata 12", ferdig: false, ulest: 0 },
    ]);
    expect((await hentSamtaleoversikt(prisma, simen.id, { eiendomId: annetHus.id })).oppgaver).toEqual([]);
    expect(await tellMeldingerPerOppgave(prisma, [oppgave.id, stille.id])).toEqual({ [oppgave.id]: 1 });
  });

  it("fjerner tråden når oppgaven slettes", async () => {
    const { prisma, magnus, oppgave } = await oppsett();
    const { id } = await finnEllerOpprettSamtale(prisma, magnus.id, { type: "oppgave", oppgaveId: oppgave.id });
    await sendMelding(prisma, id, magnus.id, "Hei");
    await prisma.oppgave.delete({ where: { id: oppgave.id } });
    expect(await prisma.melding.count()).toBe(0);
  });
});
