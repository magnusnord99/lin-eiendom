import { describe, it, expect } from "vitest";
import { createTestDb } from "../tests/helpers/testDb";
import { opprettOppgave, oppdaterOppgave, settOppgaveStatus } from "./oppgave";
import { finnEllerOpprettSamtale, sendMelding } from "./chat";
import {
  finnNevninger,
  hentVarsler,
  medOppgavevarsler,
  merkVarslerLest,
  opprettVarsler,
  ryddGamleVarsler,
  tellUlesteVarsler,
  varsleOmHenvendelse,
  varsleOmNevninger,
} from "./varsler";

async function oppsett() {
  const prisma = await createTestDb();
  const bruker = (brukernavn: string, navn: string) => prisma.adminUser.create({ data: { brukernavn, passord: "x", navn, rolle: "eier" } });
  const magnus = await bruker("magnus", "Magnus Nordmo");
  const simen = await bruker("simen", "Simen");
  const oskar = await bruker("oskar", "Oskar");
  const hus = await prisma.bolig.create({
    data: { tittel: "Kjøpmannsgata 12", adresse: "Kjøpmannsgata 12", by: "Ålesund", type: "enebolig", beskrivelse: "" },
  });
  return { prisma, magnus, simen, oskar, hus };
}

const input = (ansvarligIder: number[], status: "apen" | "pagar" | "ferdig" = "apen") => ({
  tittel: "Legge gulv",
  beskrivelse: null,
  delprosjektId: null,
  ansvarligIder,
  estimerteTimer: null,
  estimertKostnad: null,
  start: null,
  frist: null,
  status,
});

describe("opprettVarsler", () => {
  it("varsler hver mottaker én gang, men ikke den som gjorde det", async () => {
    const { prisma, magnus, simen, oskar } = await oppsett();
    const antall = await opprettVarsler(prisma, [simen.id, simen.id, oskar.id, magnus.id], { type: "henvendelse", tittel: "Hei" }, magnus.id);
    expect(antall).toBe(2);
    expect(await tellUlesteVarsler(prisma, simen.id)).toBe(1);
    expect(await tellUlesteVarsler(prisma, magnus.id)).toBe(0);
  });

  it("korter ned lang tekst", async () => {
    const { prisma, simen } = await oppsett();
    await opprettVarsler(prisma, [simen.id], { type: "henvendelse", tittel: "Hei", tekst: "a ".repeat(300) });
    const [v] = await hentVarsler(prisma, simen.id);
    expect(v.tekst!.length).toBeLessThanOrEqual(200);
    expect(v.tekst!.endsWith("…")).toBe(true);
  });
});

describe("merkVarslerLest", () => {
  it("merker ett eller alle, og bare egne", async () => {
    const { prisma, simen, oskar } = await oppsett();
    await opprettVarsler(prisma, [simen.id, oskar.id], { type: "henvendelse", tittel: "En" });
    await opprettVarsler(prisma, [simen.id, oskar.id], { type: "henvendelse", tittel: "To" });
    const [nyest] = await hentVarsler(prisma, simen.id);
    const oskarsNyeste = (await hentVarsler(prisma, oskar.id))[0];

    // Simen kan ikke merke Oskars varsel.
    await merkVarslerLest(prisma, simen.id, oskarsNyeste.id);
    expect(await tellUlesteVarsler(prisma, oskar.id)).toBe(2);

    await merkVarslerLest(prisma, simen.id, nyest.id);
    expect(await tellUlesteVarsler(prisma, simen.id)).toBe(1);
    await merkVarslerLest(prisma, simen.id);
    expect(await tellUlesteVarsler(prisma, simen.id)).toBe(0);
    expect(await tellUlesteVarsler(prisma, oskar.id)).toBe(2);
  });
});

describe("oppgavevarsler", () => {
  it("varsler nye ansvarlige når oppgaven opprettes, men ikke den som opprettet", async () => {
    const { prisma, magnus, simen, hus } = await oppsett();
    await medOppgavevarsler(prisma, null, magnus.id, () => opprettOppgave(prisma, hus.id, input([magnus.id, simen.id])), (o) => o.id);
    const [v] = await hentVarsler(prisma, simen.id);
    expect(v.type).toBe("oppgave_tildelt");
    expect(v.tittel).toBe("Magnus Nordmo ga deg oppgaven «Legge gulv»");
    expect(v.tekst).toBe("Kjøpmannsgata 12");
    expect(v.lenke).toMatch(new RegExp(`^/admin/boliger/${hus.id}/oppgaver\\?oppgave=\\d+$`));
    expect(await tellUlesteVarsler(prisma, magnus.id)).toBe(0);
  });

  it("varsler bare de som er nye ved endring", async () => {
    const { prisma, magnus, simen, oskar, hus } = await oppsett();
    const { id } = await opprettOppgave(prisma, hus.id, input([simen.id]));
    await medOppgavevarsler(prisma, id, magnus.id, () => oppdaterOppgave(prisma, id, input([simen.id, oskar.id])));
    expect(await tellUlesteVarsler(prisma, simen.id)).toBe(0);
    expect(await tellUlesteVarsler(prisma, oskar.id)).toBe(1);
  });

  it("varsler ansvarlige når en annen markerer oppgaven ferdig, én gang", async () => {
    const { prisma, magnus, simen, oskar, hus } = await oppsett();
    const { id } = await opprettOppgave(prisma, hus.id, input([simen.id, oskar.id]));
    await medOppgavevarsler(prisma, id, oskar.id, () => settOppgaveStatus(prisma, id, "ferdig"));
    await medOppgavevarsler(prisma, id, oskar.id, () => settOppgaveStatus(prisma, id, "ferdig"));
    const varsler = await hentVarsler(prisma, simen.id);
    expect(varsler).toHaveLength(1);
    expect(varsler[0].tittel).toBe("Oskar markerte «Legge gulv» som ferdig");
    expect(await tellUlesteVarsler(prisma, oskar.id)).toBe(0);
    expect(await tellUlesteVarsler(prisma, magnus.id)).toBe(0);
  });

  it("lar endringen gå gjennom og gir feilen videre uten å varsle", async () => {
    const { prisma, magnus, simen, hus } = await oppsett();
    const { id } = await opprettOppgave(prisma, hus.id, input([]));
    await expect(
      medOppgavevarsler(prisma, id, magnus.id, async () => {
        throw new Error("nei");
      })
    ).rejects.toThrow("nei");
    expect(await tellUlesteVarsler(prisma, simen.id)).toBe(0);
  });
});

describe("finnNevninger", () => {
  it("finner @fornavn, men ikke e-postadresser", () => {
    expect(finnNevninger("@Simen kan du se på dette? Og @oskar")).toEqual(["simen", "oskar"]);
    expect(finnNevninger("Send til post@yappucci.no")).toEqual([]);
    expect(finnNevninger("Hei @Ærlend, (@alle)")).toEqual(["ærlend", "alle"]);
  });
});

describe("varsleOmNevninger", () => {
  it("varsler den som er nevnt i en prosjekttråd, med lenke til tråden", async () => {
    const { prisma, magnus, simen, oskar, hus } = await oppsett();
    const samtale = await finnEllerOpprettSamtale(prisma, magnus.id, { type: "prosjekt", eiendomId: hus.id });
    const melding = await sendMelding(prisma, samtale.id, magnus.id, "@simen se på taket");
    await varsleOmNevninger(prisma, { samtaleId: samtale.id, tekst: melding.tekst, avsenderId: magnus.id });
    const [v] = await hentVarsler(prisma, simen.id);
    expect(v.tittel).toBe("Magnus Nordmo nevnte deg i Kjøpmannsgata 12");
    expect(v.lenke).toBe(`/admin/chat?prosjekt=${hus.id}`);
    expect(await tellUlesteVarsler(prisma, oskar.id)).toBe(0);
  });

  it("@alle varsler alle unntatt avsenderen", async () => {
    const { prisma, magnus, simen, oskar, hus } = await oppsett();
    const samtale = await finnEllerOpprettSamtale(prisma, magnus.id, { type: "prosjekt", eiendomId: hus.id });
    await varsleOmNevninger(prisma, { samtaleId: samtale.id, tekst: "@alle møte i morgen", avsenderId: magnus.id });
    expect(await tellUlesteVarsler(prisma, simen.id)).toBe(1);
    expect(await tellUlesteVarsler(prisma, oskar.id)).toBe(1);
    expect(await tellUlesteVarsler(prisma, magnus.id)).toBe(0);
  });

  it("varsler ikke noen utenfor en direktesamtale", async () => {
    const { prisma, magnus, simen, oskar } = await oppsett();
    const samtale = await finnEllerOpprettSamtale(prisma, magnus.id, { type: "direkte", brukerId: simen.id });
    await varsleOmNevninger(prisma, { samtaleId: samtale.id, tekst: "@oskar @simen", avsenderId: magnus.id });
    expect(await tellUlesteVarsler(prisma, oskar.id)).toBe(0);
    const [v] = await hentVarsler(prisma, simen.id);
    expect(v.lenke).toBe(`/admin/chat?bruker=${magnus.id}`);
  });
});

describe("varsleOmHenvendelse", () => {
  it("varsler alle brukere", async () => {
    const { prisma, magnus, simen } = await oppsett();
    await varsleOmHenvendelse(prisma, { navn: "Kari", melding: "Vil selge", adresse: "Storgata 1" });
    const [v] = await hentVarsler(prisma, magnus.id);
    expect(v.tittel).toBe("Ny henvendelse fra Kari");
    expect(v.tekst).toBe("Storgata 1: Vil selge");
    expect(v.lenke).toBe("/admin/henvendelser");
    expect(await tellUlesteVarsler(prisma, simen.id)).toBe(1);
  });
});

describe("ryddGamleVarsler", () => {
  it("sletter varsler eldre enn grensen", async () => {
    const { prisma, simen } = await oppsett();
    const naa = new Date("2026-12-20T12:00:00Z");
    await opprettVarsler(prisma, [simen.id], { type: "henvendelse", tittel: "Gammel" }, null, new Date("2026-08-01T12:00:00Z"));
    await opprettVarsler(prisma, [simen.id], { type: "henvendelse", tittel: "Ny" }, null, naa);
    await ryddGamleVarsler(prisma, 90, naa);
    expect((await hentVarsler(prisma, simen.id)).map((v) => v.tittel)).toEqual(["Ny"]);
  });
});
