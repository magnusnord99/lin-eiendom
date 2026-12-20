import { describe, it, expect } from "vitest";
import { createTestDb } from "../tests/helpers/testDb";
import {
  validerOppgave,
  opprettOppgave,
  oppdaterOppgave,
  settOppgaveStatus,
  settOppgaveDatoer,
  slettOppgave,
  hentOppgaverForEiendom,
  hentOppgaver,
  tilOppgaveKort,
  tellFremdrift,
  oppgavePeriode,
  hentOppgaverForKalender,
  summerGjenstaaendePer,
  OPPGAVE_FEIL,
  settOppgavePause,
  settOppgaveFremdrift,
  statusForFremdrift,
  gjenstaendeTimer,
  FREMDRIFT_FEIL,
  erPaPause,
  venterPa,
  maGjoresForst,
  starterForTidlig,
  oppgaveTilstand,
  AVHENGIGHET_SELV_FEIL,
  AVHENGIGHET_HUS_FEIL,
  AVHENGIGHET_RING_FEIL,
  FIRMA_FEIL,
  firmaerFra,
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

describe("start og ferdig på oppgaver", () => {
  it("lagrer start, og avviser start etter ferdig", async () => {
    expect(validerOppgave({ ...grunn, start: "2027-03-01", frist: "2027-03-05" })).toBeNull();
    expect(validerOppgave({ ...grunn, start: "2027-03-06", frist: "2027-03-05" })).toBe("Start kan ikke være etter ferdig.");
    expect(validerOppgave({ ...grunn, start: "2027-02-30" })).toBe("Ugyldig dato.");

    const { prisma, eiendom } = await oppsett();
    const { id } = await opprettOppgave(prisma, eiendom.id, { ...grunn, start: "2027-03-01", frist: "2027-03-05" });
    let kort = tilOppgaveKort((await hentOppgaver(prisma))[0]);
    expect([kort.start, kort.frist]).toEqual(["2027-03-01", "2027-03-05"]);

    await oppdaterOppgave(prisma, id, { ...grunn, frist: "2027-03-05" });
    kort = tilOppgaveKort((await hentOppgaver(prisma))[0]);
    expect(kort.start).toBeNull();
  });

  it("regner ut hvilke dager en oppgave vises på i kalenderen", () => {
    const iDag = "2026-12-02";
    const periode = (status: "apen" | "pagar" | "ferdig", start: string | null, frist: string | null) => oppgavePeriode({ status, start, frist }, iDag);
    expect(periode("apen", "2026-12-01", "2026-12-05")).toEqual({ fra: "2026-12-01", til: "2026-12-05" });
    expect(periode("apen", null, "2026-12-05")).toEqual({ fra: "2026-12-05", til: "2026-12-05" });
    expect(periode("apen", "2026-12-10", null)).toEqual({ fra: "2026-12-10", til: "2026-12-10" });
    expect(periode("apen", null, null)).toBeNull();
    expect(periode("pagar", null, null)).toEqual({ fra: iDag, til: iDag });
    expect(periode("pagar", "2026-11-28", null)).toEqual({ fra: "2026-11-28", til: iDag });
    expect(periode("pagar", "2026-12-10", null)).toEqual({ fra: "2026-12-10", til: "2026-12-10" });
    expect(periode("pagar", null, "2026-12-05")).toEqual({ fra: "2026-12-05", til: "2026-12-05" });
    expect(periode("ferdig", "2026-12-01", "2026-12-05")).toBeNull();
  });

  it("henter bare uferdige oppgaver som har en dato eller pågår til kalenderen", async () => {
    const { prisma, eiendom } = await oppsett();
    await opprettOppgave(prisma, eiendom.id, { ...grunn, tittel: "Uten dato" });
    await opprettOppgave(prisma, eiendom.id, { ...grunn, tittel: "Pågår", status: "pagar" });
    await opprettOppgave(prisma, eiendom.id, { ...grunn, tittel: "Planlagt", start: "2027-01-01", frist: "2027-01-03" });
    await opprettOppgave(prisma, eiendom.id, { ...grunn, tittel: "Ferdig", frist: "2027-01-02", status: "ferdig" });
    expect((await hentOppgaverForKalender(prisma)).map((o) => o.tittel).sort()).toEqual(["Planlagt", "Pågår"]);
  });
});

describe("settOppgaveDatoer", () => {
  async function medOppgave() {
    const o = await oppsett();
    const { id } = await opprettOppgave(o.prisma, o.eiendom.id, {
      ...grunn, start: "2026-12-10", frist: "2026-12-17", status: "pagar", estimerteTimer: 12, ansvarligIder: [o.magnus.id],
    });
    return { ...o, id };
  }

  it("endrer bare start og ferdig og returnerer de forrige", async () => {
    const { prisma, id } = await medOppgave();
    const forrige = await settOppgaveDatoer(prisma, id, { start: "2026-12-11", frist: "2026-12-20" });
    expect(forrige).toEqual({ start: "2026-12-10", frist: "2026-12-17" });
    const etter = await prisma.oppgave.findUniqueOrThrow({ where: { id }, include: { ansvarlige: true } });
    expect(etter.start?.toISOString().slice(0, 10)).toBe("2026-12-11");
    expect(etter.frist?.toISOString().slice(0, 10)).toBe("2026-12-20");
    expect(etter).toMatchObject({ status: "pagar", estimerteTimer: 12 });
    expect(etter.ansvarlige).toHaveLength(1);
  });

  it("kan fjerne en dato", async () => {
    const { prisma, id } = await medOppgave();
    await settOppgaveDatoer(prisma, id, { start: null, frist: "2026-12-17" });
    expect((await prisma.oppgave.findUniqueOrThrow({ where: { id } })).start).toBeNull();
  });

  it("avviser start etter ferdig, ugyldig dato og ukjent oppgave", async () => {
    const { prisma, id } = await medOppgave();
    await expect(settOppgaveDatoer(prisma, id, { start: "2026-12-20", frist: "2026-12-19" })).rejects.toThrow("Start kan ikke være etter ferdig.");
    await expect(settOppgaveDatoer(prisma, id, { start: "2026-02-31", frist: null })).rejects.toThrow("Ugyldig dato.");
    await expect(settOppgaveDatoer(prisma, 999999, { start: null, frist: null })).rejects.toThrow(OPPGAVE_FEIL);
    const etter = await prisma.oppgave.findUniqueOrThrow({ where: { id } });
    expect(etter.frist?.toISOString().slice(0, 10)).toBe("2026-12-17");
  });
});

describe("pause", () => {
  it("er på pause uten dato, og til dagen den tas opp igjen", () => {
    expect(erPaPause({ status: "pagar", pauset: true, pauseTil: null }, "2026-12-15")).toBe(true);
    expect(erPaPause({ status: "pagar", pauset: true, pauseTil: "2026-12-19" }, "2026-12-18")).toBe(true);
    expect(erPaPause({ status: "pagar", pauset: true, pauseTil: "2026-12-19" }, "2026-12-19")).toBe(false);
    expect(erPaPause({ status: "pagar", pauset: false, pauseTil: "2026-12-19" }, "2026-12-15")).toBe(false);
    expect(erPaPause({ status: "ferdig", pauset: true, pauseTil: null }, "2026-12-15")).toBe(false);
  });

  it("avviser ugyldig dato for når pausen er over", () => {
    expect(validerOppgave({ ...grunn, pauset: true, pauseTil: "2026-02-31" })).toBe("Ugyldig dato.");
    expect(validerOppgave({ ...grunn, pauset: true, pauseTil: "2026-12-19" })).toBeNull();
  });

  it("lagrer pause ved oppretting, og kan settes og oppheves uten å røre resten", async () => {
    const { prisma, eiendom, magnus } = await oppsett();
    const { id } = await opprettOppgave(prisma, eiendom.id, { ...grunn, ansvarligIder: [magnus.id], estimerteTimer: 3, pauset: true, pauseTil: "2026-12-19" });
    let [o] = await hentOppgaverForEiendom(prisma, eiendom.id);
    expect(tilOppgaveKort(o)).toMatchObject({ pauset: true, pauseTil: "2026-12-19" });

    await settOppgavePause(prisma, id, { pauset: false, pauseTil: null });
    [o] = await hentOppgaverForEiendom(prisma, eiendom.id);
    expect(tilOppgaveKort(o)).toMatchObject({ pauset: false, pauseTil: null, estimerteTimer: 3, ansvarlige: [{ id: magnus.id, navn: "Magnus" }] });

    await settOppgavePause(prisma, id, { pauset: true, pauseTil: null });
    [o] = await hentOppgaverForEiendom(prisma, eiendom.id);
    expect(o.pauset).toBe(true);
    await expect(settOppgavePause(prisma, 99999, { pauset: true, pauseTil: null })).rejects.toThrow(OPPGAVE_FEIL);
  });

  it("beholder pausen når en endring ikke nevner den", async () => {
    const { prisma, eiendom } = await oppsett();
    const { id } = await opprettOppgave(prisma, eiendom.id, { ...grunn, pauset: true, pauseTil: "2026-12-19" });
    await oppdaterOppgave(prisma, id, { ...grunn, tittel: "Ny tittel" });
    const [o] = await hentOppgaverForEiendom(prisma, eiendom.id);
    expect(tilOppgaveKort(o)).toMatchObject({ tittel: "Ny tittel", pauset: true, pauseTil: "2026-12-19" });
  });
});

describe("avhengigheter", () => {
  async function medKjede() {
    const o = await oppsett();
    const lekte = await opprettOppgave(o.prisma, o.eiendom.id, { ...grunn, tittel: "Lekte", frist: "2026-12-18" });
    const gipse = await opprettOppgave(o.prisma, o.eiendom.id, { ...grunn, tittel: "Gipse", start: "2026-12-17", frist: "2026-12-20", avhengerAvIder: [lekte.id] });
    const male = await opprettOppgave(o.prisma, o.eiendom.id, { ...grunn, tittel: "Male", avhengerAvIder: [gipse.id] });
    return { ...o, lekte, gipse, male };
  }
  const kort = async (prisma: Parameters<typeof hentOppgaver>[0]) => (await hentOppgaver(prisma)).map(tilOppgaveKort);

  it("lagrer hva en oppgave venter på, med tittel, status og ferdigdato", async () => {
    const { prisma, lekte, gipse } = await medKjede();
    const g = (await kort(prisma)).find((o) => o.id === gipse.id)!;
    expect(g.avhengerAv).toEqual([{ id: lekte.id, tittel: "Lekte", status: "apen", frist: "2026-12-18" }]);
    expect(venterPa(g).map((a) => a.tittel)).toEqual(["Lekte"]);

    await settOppgaveStatus(prisma, lekte.id, "ferdig");
    expect(venterPa((await kort(prisma)).find((o) => o.id === gipse.id)!)).toEqual([]);
  });

  it("lister alt som må gjøres først, i rekkefølgen det må gjøres", async () => {
    const { prisma, lekte, gipse, male } = await medKjede();
    const alle = await kort(prisma);
    expect(maGjoresForst(alle, male.id).map((o) => o.tittel)).toEqual(["Lekte", "Gipse"]);
    expect(maGjoresForst(alle, lekte.id)).toEqual([]);

    await settOppgaveStatus(prisma, lekte.id, "ferdig");
    expect(maGjoresForst(await kort(prisma), male.id).map((o) => o.tittel)).toEqual(["Gipse"]);
    expect(gipse.id).toBeGreaterThan(0);
  });

  it("varsler når oppgaven er planlagt å starte før det den venter på er ferdig", async () => {
    const { prisma, gipse, male } = await medKjede();
    const alle = await kort(prisma);
    expect(starterForTidlig(alle.find((o) => o.id === gipse.id)!).map((a) => a.tittel)).toEqual(["Lekte"]);
    expect(starterForTidlig(alle.find((o) => o.id === male.id)!)).toEqual([]);
  });

  it("nekter avhengighet til seg selv, til et annet hus og i ring", async () => {
    const { prisma, eiendom, lekte, gipse, male } = await medKjede();
    const annet = await prisma.bolig.create({ data: { tittel: "B", adresse: "B", by: "Ålesund", type: "salg", beskrivelse: "" } });
    const fremmed = await opprettOppgave(prisma, annet.id, { ...grunn, tittel: "Fremmed" });

    await expect(oppdaterOppgave(prisma, gipse.id, { ...grunn, tittel: "Gipse", avhengerAvIder: [gipse.id] })).rejects.toThrow(AVHENGIGHET_SELV_FEIL);
    await expect(oppdaterOppgave(prisma, gipse.id, { ...grunn, tittel: "Gipse", avhengerAvIder: [fremmed.id] })).rejects.toThrow(AVHENGIGHET_HUS_FEIL);
    await expect(opprettOppgave(prisma, eiendom.id, { ...grunn, avhengerAvIder: [fremmed.id] })).rejects.toThrow(AVHENGIGHET_HUS_FEIL);
    await expect(oppdaterOppgave(prisma, lekte.id, { ...grunn, tittel: "Lekte", avhengerAvIder: [male.id] })).rejects.toThrow(AVHENGIGHET_RING_FEIL);
    // Ingenting ble endret av forsøkene.
    expect(await prisma.oppgaveAvhengighet.count()).toBe(2);
  });

  it("bytter ut avhengighetene når de sendes med, og lar dem stå ellers", async () => {
    const { prisma, lekte, gipse, male } = await medKjede();
    await oppdaterOppgave(prisma, male.id, { ...grunn, tittel: "Male stua" });
    expect((await kort(prisma)).find((o) => o.id === male.id)!.avhengerAv.map((a) => a.id)).toEqual([gipse.id]);

    await oppdaterOppgave(prisma, male.id, { ...grunn, tittel: "Male stua", avhengerAvIder: [lekte.id] });
    expect((await kort(prisma)).find((o) => o.id === male.id)!.avhengerAv.map((a) => a.id)).toEqual([lekte.id]);

    await oppdaterOppgave(prisma, male.id, { ...grunn, tittel: "Male stua", avhengerAvIder: [] });
    expect((await kort(prisma)).find((o) => o.id === male.id)!.avhengerAv).toEqual([]);
  });

  it("fjerner avhengigheten når oppgaven det ventes på slettes", async () => {
    const { prisma, lekte, gipse } = await medKjede();
    await slettOppgave(prisma, lekte.id);
    expect((await kort(prisma)).find((o) => o.id === gipse.id)!.avhengerAv).toEqual([]);
  });
});

describe("oppgaveTilstand", () => {
  const o = { status: "apen" as const, pauset: false, pauseTil: null, avhengerAv: [] };
  const lekte = { id: 1, tittel: "Lekte", status: "apen" as const, frist: null };

  it("skiller det som kan gjøres nå fra det som venter, er på pause eller er ferdig", () => {
    expect(oppgaveTilstand(o, "2026-12-15")).toBe("klar");
    expect(oppgaveTilstand({ ...o, avhengerAv: [lekte] }, "2026-12-15")).toBe("venter");
    expect(oppgaveTilstand({ ...o, avhengerAv: [{ ...lekte, status: "ferdig" }] }, "2026-12-15")).toBe("klar");
    expect(oppgaveTilstand({ ...o, pauset: true }, "2026-12-15")).toBe("pause");
    expect(oppgaveTilstand({ ...o, pauset: true, avhengerAv: [lekte] }, "2026-12-15")).toBe("pause");
    expect(oppgaveTilstand({ ...o, status: "ferdig", avhengerAv: [lekte] }, "2026-12-15")).toBe("ferdig");
  });
});

describe("pause med start", () => {
  it("er ikke på pause før pausen starter", () => {
    const o = { status: "apen" as const, pauset: true, pauseFra: "2026-12-17", pauseTil: "2026-12-20" };
    expect(erPaPause(o, "2026-12-16")).toBe(false);
    expect(erPaPause(o, "2026-12-17")).toBe(true);
    expect(erPaPause(o, "2026-12-19")).toBe(true);
    expect(erPaPause(o, "2026-12-20")).toBe(false);
  });

  it("avviser en pause som slutter før eller samme dag som den starter", () => {
    expect(validerOppgave({ ...grunn, pauset: true, pauseFra: "2026-12-19", pauseTil: "2026-12-19" })).toBe("Pausen må slutte etter at den starter.");
    expect(validerOppgave({ ...grunn, pauset: true, pauseFra: "2026-12-18", pauseTil: "2026-12-19" })).toBeNull();
  });

  it("lagrer start og slutt på pausen og gir tilbake hvordan den var", async () => {
    const { prisma, eiendom } = await oppsett();
    const { id } = await opprettOppgave(prisma, eiendom.id, { ...grunn, pauset: true, pauseFra: "2026-12-17", pauseTil: "2026-12-20" });
    let [o] = await hentOppgaverForEiendom(prisma, eiendom.id);
    expect(tilOppgaveKort(o)).toMatchObject({ pauset: true, pauseFra: "2026-12-17", pauseTil: "2026-12-20" });

    const forrige = await settOppgavePause(prisma, id, { pauset: true, pauseFra: "2026-12-18", pauseTil: null });
    expect(forrige).toEqual({ pauset: true, pauseFra: "2026-12-17", pauseTil: "2026-12-20" });
    [o] = await hentOppgaverForEiendom(prisma, eiendom.id);
    expect(tilOppgaveKort(o)).toMatchObject({ pauset: true, pauseFra: "2026-12-18", pauseTil: null });

    await settOppgavePause(prisma, id, { pauset: false, pauseFra: "2026-12-18", pauseTil: "2026-12-20" });
    [o] = await hentOppgaverForEiendom(prisma, eiendom.id);
    expect(tilOppgaveKort(o)).toMatchObject({ pauset: false, pauseFra: null, pauseTil: null });
    await expect(settOppgavePause(prisma, id, { pauset: true, pauseFra: "2026-12-20", pauseTil: "2026-12-18" })).rejects.toThrow("Pausen må slutte etter at den starter.");
  });
});

describe("prosent ferdig", () => {
  it("regner timer igjen av estimatet", () => {
    expect(gjenstaendeTimer({ estimerteTimer: 10, prosentFerdig: 40 })).toBe(6);
    expect(gjenstaendeTimer({ estimerteTimer: 10, prosentFerdig: 0 })).toBe(10);
    expect(gjenstaendeTimer({ estimerteTimer: 10 })).toBe(10);
    expect(gjenstaendeTimer({ estimerteTimer: 3, prosentFerdig: 100 })).toBe(0);
    expect(gjenstaendeTimer({ estimerteTimer: null, prosentFerdig: 40 })).toBeNull();
  });

  it("avviser prosent utenfor 0 til 100 og desimaler", () => {
    expect(validerOppgave({ ...grunn, prosentFerdig: 100 })).toBeNull();
    for (const prosentFerdig of [-1, 101, 2.5]) expect(validerOppgave({ ...grunn, prosentFerdig })).toBe(FREMDRIFT_FEIL);
  });

  it("starter på 0, settes uten å røre resten, og flytter en ikke startet oppgave til pågår", async () => {
    const { prisma, eiendom, magnus } = await oppsett();
    const { id } = await opprettOppgave(prisma, eiendom.id, { ...grunn, estimerteTimer: 10, ansvarligIder: [magnus.id] });
    let [o] = await hentOppgaverForEiendom(prisma, eiendom.id);
    expect(o).toMatchObject({ prosentFerdig: 0, status: "apen" });

    await settOppgaveFremdrift(prisma, id, 40);
    [o] = await hentOppgaverForEiendom(prisma, eiendom.id);
    expect(o).toMatchObject({ prosentFerdig: 40, status: "pagar", estimerteTimer: 10 });
    expect(o.ansvarlige.map((a) => a.navn)).toEqual(["Magnus"]);
    expect(tilOppgaveKort(o).prosentFerdig).toBe(40);

    await settOppgaveFremdrift(prisma, id, 0);
    [o] = await hentOppgaverForEiendom(prisma, eiendom.id);
    expect(o).toMatchObject({ prosentFerdig: 0, status: "apen" });

    await expect(settOppgaveFremdrift(prisma, id, 101)).rejects.toThrow(FREMDRIFT_FEIL);
    await expect(settOppgaveFremdrift(prisma, 9999, 50)).rejects.toThrow(OPPGAVE_FEIL);
  });

  it("statusen følger skyveren: 0 er ikke startet, 100 er ferdig, ellers pågår", async () => {
    expect([0, 5, 95, 100].map(statusForFremdrift)).toEqual(["apen", "pagar", "pagar", "ferdig"]);

    const { prisma, eiendom } = await oppsett();
    const { id } = await opprettOppgave(prisma, eiendom.id, grunn);
    const hent = () => prisma.oppgave.findUniqueOrThrow({ where: { id } });
    const ferdigTid = new Date("2026-12-18T10:00:00.000Z");

    await settOppgaveFremdrift(prisma, id, 100, ferdigTid);
    expect(await hent()).toMatchObject({ prosentFerdig: 100, status: "ferdig", ferdigDato: ferdigTid });
    // Lagret på nytt som ferdig beholder den dagen den ble ferdig.
    await settOppgaveFremdrift(prisma, id, 100, new Date("2026-12-20T10:00:00.000Z"));
    expect((await hent()).ferdigDato).toEqual(ferdigTid);

    await settOppgaveFremdrift(prisma, id, 60);
    expect(await hent()).toMatchObject({ prosentFerdig: 60, status: "pagar", ferdigDato: null });
    await settOppgaveFremdrift(prisma, id, 0);
    expect(await hent()).toMatchObject({ prosentFerdig: 0, status: "apen", ferdigDato: null });
  });

  it("lagres fra skjemaet, og står urørt når en endring ikke nevner den", async () => {
    const { prisma, eiendom } = await oppsett();
    const { id } = await opprettOppgave(prisma, eiendom.id, { ...grunn, prosentFerdig: 25 });
    await oppdaterOppgave(prisma, id, { ...grunn, tittel: "Ny tittel" });
    let [o] = await hentOppgaverForEiendom(prisma, eiendom.id);
    expect(o).toMatchObject({ tittel: "Ny tittel", prosentFerdig: 25 });
    await oppdaterOppgave(prisma, id, { ...grunn, prosentFerdig: 80 });
    [o] = await hentOppgaverForEiendom(prisma, eiendom.id);
    expect(o.prosentFerdig).toBe(80);
  });

  it("summerer bare timene som er igjen", async () => {
    const { prisma, eiendom } = await oppsett();
    await opprettOppgave(prisma, eiendom.id, { ...grunn, estimerteTimer: 10, prosentFerdig: 40 });
    await opprettOppgave(prisma, eiendom.id, { ...grunn, estimerteTimer: 4 });
    const oppgaver = await hentOppgaverForEiendom(prisma, eiendom.id);
    expect(summerGjenstaaendePer(oppgaver, new Date("2026-11-29T00:00:00.000Z")).timer).toBe(10);
  });
});

describe("eksterne firma", () => {
  it("validerer valget og firmanavnet", () => {
    expect(validerOppgave({ ...grunn, ekstern: true, firma: "Rørlegger Hansen AS" })).toBeNull();
    expect(validerOppgave({ ...grunn, ekstern: true, firma: null })).toBeNull();
    expect(validerOppgave({ ...grunn, ekstern: true, firma: "x".repeat(101) })).toBe(FIRMA_FEIL);
    expect(validerOppgave({ ...grunn, ekstern: "ja" as never })).not.toBeNull();
  });

  it("lagrer firmaet, tømmer timene og holder dem utenfor summen", async () => {
    const { prisma, eiendom } = await oppsett();
    const { id } = await opprettOppgave(prisma, eiendom.id, {
      ...grunn, tittel: "Bytte rør", estimerteTimer: 12, estimertKostnad: 40_000, start: "2027-01-11", frist: "2027-01-13", ekstern: true, firma: "  Rørlegger Hansen AS ",
    });
    await opprettOppgave(prisma, eiendom.id, { ...grunn, tittel: "Male", estimerteTimer: 8 });

    const oppgaver = await hentOppgaverForEiendom(prisma, eiendom.id);
    const ror = oppgaver.find((o) => o.id === id)!;
    expect(ror).toMatchObject({ ekstern: true, firma: "Rørlegger Hansen AS", estimerteTimer: null, estimertKostnad: 40_000 });
    expect(gjenstaendeTimer(ror)).toBeNull();
    expect(gjenstaendeTimer({ estimerteTimer: 12, ekstern: true })).toBeNull();
    expect(tilOppgaveKort(ror)).toMatchObject({ ekstern: true, firma: "Rørlegger Hansen AS", start: "2027-01-11", frist: "2027-01-13" });
    expect(firmaerFra(oppgaver)).toEqual(["Rørlegger Hansen AS"]);

    // Oppgaven teller i antall og kostnad, men ikke i timene.
    expect(summerGjenstaaendePer(oppgaver, new Date("2026-12-20T00:00:00.000Z"))).toMatchObject({ antall: 2, timer: 8, kostnad: 40_000 });
  });

  it("lar valget stå når det ikke er nevnt, og fjerner firmaet når oppgaven tas tilbake", async () => {
    const { prisma, eiendom } = await oppsett();
    const { id } = await opprettOppgave(prisma, eiendom.id, { ...grunn, ekstern: true, firma: "Elektriker AS" });

    // En endring som ikke nevner ekstern (som fra Claude) rører ikke valget, og gir ikke timer.
    await oppdaterOppgave(prisma, id, { ...grunn, tittel: "Ny tittel", estimerteTimer: 5 });
    let [o] = await hentOppgaverForEiendom(prisma, eiendom.id);
    expect(o).toMatchObject({ tittel: "Ny tittel", ekstern: true, firma: "Elektriker AS", estimerteTimer: null });

    await oppdaterOppgave(prisma, id, { ...grunn, estimerteTimer: 5, ekstern: false });
    [o] = await hentOppgaverForEiendom(prisma, eiendom.id);
    expect(o).toMatchObject({ ekstern: false, firma: null, estimerteTimer: 5 });
  });

  it("tar oppgaven ut av dagsplanene når den blir ekstern", async () => {
    const { prisma, eiendom, magnus } = await oppsett();
    const { id } = await opprettOppgave(prisma, eiendom.id, { ...grunn, estimerteTimer: 6 });
    await prisma.planlagtArbeid.create({ data: { dato: new Date("2027-01-11T00:00:00.000Z"), oppgaveId: id, brukerId: magnus.id, gjorFerdig: true } });

    await oppdaterOppgave(prisma, id, { ...grunn, ekstern: true, firma: "Maler AS" });
    expect(await prisma.planlagtArbeid.count({ where: { oppgaveId: id } })).toBe(0);
  });
});
