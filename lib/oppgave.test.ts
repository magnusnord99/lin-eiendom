import { describe, it, expect } from "vitest";
import { createTestDb } from "../tests/helpers/testDb";
import {
  validerOppgave,
  opprettOppgave,
  oppdaterOppgave,
  settOppgaveStatus,
  slettOppgave,
  hentOppgaverForEiendom,
  hentOppgaver,
  tilOppgaveKort,
  tellFremdrift,
  summerGjenstaaendePer,
  OPPGAVE_FEIL,
  type OppgaveInput,
} from "./oppgave";

const grunn: OppgaveInput = {
  tittel: "Liste rundt vindu i stue",
  beskrivelse: null,
  delprosjektId: null,
  ansvarligIder: [],
  estimerteTimer: null,
  estimertKostnad: null,
  frist: null,
  status: "apen",
};

describe("validerOppgave", () => {
  it("godtar en oppgave med bare tittel, og en med alle felt", () => {
    expect(validerOppgave(grunn)).toBeNull();
    expect(
      validerOppgave({ ...grunn, beskrivelse: "Hvit", delprosjektId: 1, ansvarligIder: [1, 2], estimerteTimer: 2.5, estimertKostnad: 1200, frist: "2027-03-01", status: "pagar" })
    ).toBeNull();
  });

  it("avviser tom tittel, negative estimater, kostnad med øre, ugyldig dato og ukjent status", () => {
    expect(validerOppgave({ ...grunn, tittel: "  " })).not.toBeNull();
    expect(validerOppgave({ ...grunn, estimerteTimer: -1 })).not.toBeNull();
    expect(validerOppgave({ ...grunn, estimertKostnad: 10.5 })).not.toBeNull();
    expect(validerOppgave({ ...grunn, frist: "2027-02-30" })).toBe("Ugyldig dato.");
    expect(validerOppgave({ ...grunn, status: "avlyst" as never })).toBe("Ugyldig status.");
    expect(validerOppgave({ ...grunn, ansvarligIder: [1.5] })).not.toBeNull();
  });
});

async function oppsett() {
  const prisma = await createTestDb();
  const eiendom = await prisma.bolig.create({ data: { tittel: "A", adresse: "A", by: "Ålesund", type: "salg", beskrivelse: "" } });
  const magnus = await prisma.adminUser.create({ data: { brukernavn: "magnus", passord: "x", navn: "Magnus" } });
  const oskar = await prisma.adminUser.create({ data: { brukernavn: "oskar", passord: "x", navn: "Oskar" } });
  const bad = await prisma.delprosjekt.create({ data: { eiendomId: eiendom.id, navn: "Bad" } });
  return { prisma, eiendom, magnus, oskar, bad };
}

describe("oppgaver i databasen", () => {
  it("lagrer flere ansvarlige og en frist frem i tid, og kan bytte ansvarlige ved endring", async () => {
    const { prisma, eiendom, magnus, oskar, bad } = await oppsett();
    const { id } = await opprettOppgave(prisma, eiendom.id, {
      ...grunn, delprosjektId: bad.id, ansvarligIder: [oskar.id, magnus.id, magnus.id], estimerteTimer: 4, estimertKostnad: 2500, frist: "2027-06-01",
    });

    let [oppgave] = await hentOppgaverForEiendom(prisma, eiendom.id);
    expect(oppgave).toMatchObject({ id, delprosjektNavn: "Bad", estimerteTimer: 4, estimertKostnad: 2500, status: "apen", ferdigDato: null });
    expect(oppgave.ansvarlige.map((a) => a.navn)).toEqual(["Magnus", "Oskar"]);
    expect(oppgave.frist?.toISOString().slice(0, 10)).toBe("2027-06-01");

    await oppdaterOppgave(prisma, id, { ...grunn, tittel: "Fuge bad", ansvarligIder: [oskar.id], frist: null });
    [oppgave] = await hentOppgaverForEiendom(prisma, eiendom.id);
    expect(oppgave).toMatchObject({ tittel: "Fuge bad", delprosjektId: null, frist: null, estimerteTimer: null });
    expect(oppgave.ansvarlige.map((a) => a.navn)).toEqual(["Oskar"]);
  });

  it("setter ferdig-dato når oppgaven fullføres, beholder den, og nullstiller ved gjenåpning", async () => {
    const { prisma, eiendom } = await oppsett();
    const { id } = await opprettOppgave(prisma, eiendom.id, grunn);
    const forste = new Date("2026-12-01T10:00:00.000Z");

    await settOppgaveStatus(prisma, id, "ferdig", forste);
    await settOppgaveStatus(prisma, id, "ferdig", new Date("2026-12-05T10:00:00.000Z"));
    expect((await hentOppgaverForEiendom(prisma, eiendom.id))[0].ferdigDato).toEqual(forste);

    await oppdaterOppgave(prisma, id, { ...grunn, status: "ferdig" }, new Date("2026-12-09T10:00:00.000Z"));
    expect((await hentOppgaverForEiendom(prisma, eiendom.id))[0].ferdigDato).toEqual(forste);

    await settOppgaveStatus(prisma, id, "apen");
    expect((await hentOppgaverForEiendom(prisma, eiendom.id))[0]).toMatchObject({ status: "apen", ferdigDato: null });
  });

  it("sorterer uferdige etter frist (uten frist sist) og ferdige nederst", async () => {
    const { prisma, eiendom } = await oppsett();
    await opprettOppgave(prisma, eiendom.id, { ...grunn, tittel: "Uten frist" });
    await opprettOppgave(prisma, eiendom.id, { ...grunn, tittel: "Sen", frist: "2027-09-01" });
    await opprettOppgave(prisma, eiendom.id, { ...grunn, tittel: "Ferdig", frist: "2026-01-01", status: "ferdig" });
    await opprettOppgave(prisma, eiendom.id, { ...grunn, tittel: "Tidlig", frist: "2026-12-15" });

    expect((await hentOppgaverForEiendom(prisma, eiendom.id)).map((o) => o.tittel)).toEqual(["Tidlig", "Sen", "Uten frist", "Ferdig"]);
  });

  it("summerer gjenstående estimater og teller forfalte, uten ferdige oppgaver", async () => {
    const { prisma, eiendom } = await oppsett();
    await opprettOppgave(prisma, eiendom.id, { ...grunn, estimerteTimer: 2.5, estimertKostnad: 1000, frist: "2026-11-01" });
    await opprettOppgave(prisma, eiendom.id, { ...grunn, estimerteTimer: 4, frist: "2027-01-01", status: "pagar" });
    await opprettOppgave(prisma, eiendom.id, { ...grunn, estimerteTimer: 100, estimertKostnad: 99999, frist: "2026-01-01", status: "ferdig" });

    const oppgaver = await hentOppgaverForEiendom(prisma, eiendom.id);
    expect(summerGjenstaaendePer(oppgaver, new Date("2026-11-29T00:00:00.000Z"))).toEqual({ antall: 2, timer: 6.5, kostnad: 1000, forfalt: 1 });
  });

  it("sletter oppgaven med ansvarlige, og kaster OPPGAVE_FEIL for ukjent id", async () => {
    const { prisma, eiendom, magnus } = await oppsett();
    const { id } = await opprettOppgave(prisma, eiendom.id, { ...grunn, ansvarligIder: [magnus.id] });
    await slettOppgave(prisma, id);
    expect(await prisma.oppgaveAnsvarlig.count()).toBe(0);
    await expect(slettOppgave(prisma, id)).rejects.toThrow(OPPGAVE_FEIL);
    await expect(oppdaterOppgave(prisma, 999, grunn)).rejects.toThrow(OPPGAVE_FEIL);
    await expect(settOppgaveStatus(prisma, 999, "ferdig")).rejects.toThrow(OPPGAVE_FEIL);
  });
});

describe("oppgaver på tvers av eiendommer", () => {
  it("henter alle eiendommers oppgaver med eiendomsnavn, eller bare én eiendom", async () => {
    const { prisma, eiendom, bad } = await oppsett();
    const annen = await prisma.bolig.create({ data: { tittel: "B", adresse: "B", by: "Ålesund", type: "salg", beskrivelse: "" } });
    await opprettOppgave(prisma, eiendom.id, { ...grunn, tittel: "Flis", delprosjektId: bad.id, frist: "2027-06-01" });
    await opprettOppgave(prisma, annen.id, { ...grunn, tittel: "Male", frist: "2027-05-01" });

    const alle = await hentOppgaver(prisma);
    expect(alle.map((o) => [o.tittel, o.eiendomId, o.eiendomTittel])).toEqual([
      ["Male", annen.id, "B"],
      ["Flis", eiendom.id, "A"],
    ]);
    expect((await hentOppgaver(prisma, annen.id)).map((o) => o.tittel)).toEqual(["Male"]);

    const kort = tilOppgaveKort(alle[1]);
    expect(kort.frist).toBe("2027-06-01");
    expect(kort.delprosjektNavn).toBe("Bad");
    expect("ferdigDato" in kort).toBe(false);
  });
});

describe("tellFremdrift", () => {
  it("teller per status og regner andel ferdige", () => {
    expect(tellFremdrift([{ status: "apen" }, { status: "pagar" }, { status: "ferdig" }])).toEqual({
      totalt: 3, apen: 1, pagar: 1, ferdig: 1, prosent: 33,
    });
    expect(tellFremdrift([]).prosent).toBe(0);
  });
});
