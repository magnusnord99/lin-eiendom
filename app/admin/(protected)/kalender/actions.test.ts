import { describe, it, expect, vi } from "vitest";

vi.mock("next-auth", () => ({ getServerSession: vi.fn().mockResolvedValue(null) }));

// settTilgjengelighetAction and opprettArbeidshendelseAction call revalidatePath, which
// throws outside a real Next.js request scope ("static generation store missing"). No
// sibling actions.test.ts needs this mock because no sibling action calls revalidatePath.
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

// Unlike the fully-mocked prisma used by sibling actions.test.ts files, this file replaces
// @/lib/prisma with a real test database (see tests/helpers/testDb.ts). The brief for this
// file requires confirming end-to-end wiring (round-trip of settTilgjengelighetAction ->
// hentTilgjengelighetForPeriode, the recurrence cap, ownership-error mapping), which a plain
// mock of prisma can't verify honestly.
vi.mock("@/lib/prisma", async () => {
  const { createTestDb } = await import("@/tests/helpers/testDb");
  const prisma = await createTestDb();
  return { prisma };
});

import { getServerSession } from "next-auth";
import { prisma } from "@/lib/prisma";
import {
  settTilgjengelighet,
  hentTilgjengelighetForPeriode,
  TILGJENGELIGHET_EIER_FEIL,
  TILGJENGELIGHET_STRIPE_FEIL,
  MAKS_GJENTAKELSER,
} from "@/lib/tilgjengelighet";
import {
  opprettArbeidshendelse,
  hentArbeidshendelserForPeriode,
  ARBEIDSHENDELSE_FEIL,
} from "@/lib/arbeidshendelse";
import {
  settTilgjengelighetAction,
  fjernTilgjengelighetAction,
  slettTilgjengelighetAction,
  opprettArbeidshendelseAction,
  slettArbeidshendelseAction,
  settOppgaveDatoerAction,
  flyttTilgjengelighetKantAction,
  gjenopprettTilgjengelighetAction,
} from "./actions";
import { OPPGAVE_FEIL } from "@/lib/oppgave";

let brukerTeller = 0;
async function opprettBruker() {
  brukerTeller += 1;
  return prisma.adminUser.create({
    data: { brukernavn: `kalender-bruker-${brukerTeller}`, passord: "x", navn: `Bruker ${brukerTeller}`, rolle: "eier" },
  });
}

let boligTeller = 0;
async function opprettBolig() {
  boligTeller += 1;
  return prisma.bolig.create({
    data: { tittel: `Bolig ${boligTeller}`, adresse: "Gate 1", by: "Ålesund", type: "salg", beskrivelse: "" },
  });
}

function medSesjon(brukerId: number) {
  vi.mocked(getServerSession).mockResolvedValueOnce({ user: { id: String(brukerId), role: "eier" } } as never);
}

describe("settTilgjengelighetAction", () => {
  it("avviser når det ikke finnes en innlogget sesjon", async () => {
    await expect(settTilgjengelighetAction({ dato: "2026-11-02", status: "ledig" })).rejects.toThrow(/ikke autorisert/i);
  });
});

describe("slettTilgjengelighetAction", () => {
  it("avviser når det ikke finnes en innlogget sesjon", async () => {
    await expect(slettTilgjengelighetAction(1)).rejects.toThrow(/ikke autorisert/i);
  });
});

describe("opprettArbeidshendelseAction", () => {
  it("avviser når det ikke finnes en innlogget sesjon", async () => {
    await expect(opprettArbeidshendelseAction({ eiendomId: 1, tittel: "Befaring", dato: "2026-11-02" })).rejects.toThrow(
      /ikke autorisert/i
    );
  });
});

describe("slettArbeidshendelseAction", () => {
  it("avviser når det ikke finnes en innlogget sesjon", async () => {
    await expect(slettArbeidshendelseAction(1)).rejects.toThrow(/ikke autorisert/i);
  });
});

describe("settTilgjengelighetAction med innlogget sesjon", () => {
  it("lykkes med gyldig input, og raden kan leses tilbake via hentTilgjengelighetForPeriode", async () => {
    const bruker = await opprettBruker();
    medSesjon(bruker.id);

    const resultat = await settTilgjengelighetAction({ dato: "2026-11-02", status: "ledig" });
    expect(resultat).toEqual({ ok: true, data: null });

    const rader = await hentTilgjengelighetForPeriode(
      prisma,
      new Date("2026-11-01T00:00:00.000Z"),
      new Date("2026-11-30T00:00:00.000Z")
    );
    const rad = rader.find((r) => r.brukerId === bruker.id);
    expect(rad).toBeDefined();
    expect(rad?.status).toBe("ledig");
  });

  it("oppretter raden under den innloggede brukerens id — input har ingen brukerId-felt å forfalske", async () => {
    const bruker = await opprettBruker();
    medSesjon(bruker.id);

    await settTilgjengelighetAction({ dato: "2026-11-07", status: "ledig" });

    const rad = await prisma.tilgjengelighet.findUnique({
      where: { brukerId_dato: { brukerId: bruker.id, dato: new Date("2026-11-07T00:00:00.000Z") } },
    });
    expect(rad).not.toBeNull();
    expect(rad?.brukerId).toBe(bruker.id);
  });

  it("avviser en dato som ikke finnes etter round-trip (2026-13-01)", async () => {
    const bruker = await opprettBruker();
    medSesjon(bruker.id);

    const resultat = await settTilgjengelighetAction({ dato: "2026-13-01", status: "ledig" });
    expect(resultat).toEqual({ ok: false, feilmelding: "Ugyldig dato." });
  });

  it("avviser en ugyldig status", async () => {
    const bruker = await opprettBruker();
    medSesjon(bruker.id);

    const resultat = await settTilgjengelighetAction({ dato: "2026-11-03", status: "opptatt" });
    expect(resultat).toEqual({ ok: false, feilmelding: "Ugyldig status." });
  });

  it.each([
    { fraKl: "09:00", tilKl: undefined },
    { fraKl: undefined, tilKl: "15:00" },
  ])("avviser når bare ett av fraKl/tilKl er satt (bekrefter at validerKlStartSlutt kalles)", async ({ fraKl, tilKl }) => {
    const bruker = await opprettBruker();
    medSesjon(bruker.id);

    const resultat = await settTilgjengelighetAction({ dato: "2026-11-04", status: "ledig", fraKl, tilKl });
    expect(resultat).toEqual({ ok: false, feilmelding: "Både fra- og til-klokkeslett må fylles ut." });
  });

  it.each([0, 27, 2.5])("avviser gjentaUkerAntall %s med en feilmelding som nevner grensen", async (antall) => {
    const bruker = await opprettBruker();
    medSesjon(bruker.id);

    const resultat = await settTilgjengelighetAction({ dato: "2026-11-05", status: "ledig", gjentaUkerAntall: antall });
    expect(resultat.ok).toBe(false);
    if (!resultat.ok) expect(resultat.feilmelding).toContain(String(MAKS_GJENTAKELSER));
  });

  it("aksepterer gjentaUkerAntall på grensen (26)", async () => {
    const bruker = await opprettBruker();
    medSesjon(bruker.id);

    const resultat = await settTilgjengelighetAction({ dato: "2026-11-06", status: "ledig", gjentaUkerAntall: 26 });
    expect(resultat).toEqual({ ok: true, data: null });

    const antall = await prisma.tilgjengelighet.count({ where: { brukerId: bruker.id } });
    expect(antall).toBe(26);
  });
});

describe("slettTilgjengelighetAction med innlogget sesjon", () => {
  it("sletter den innloggede brukerens egen rad", async () => {
    const bruker = await opprettBruker();
    const [rad] = await settTilgjengelighet(prisma, {
      brukerId: bruker.id,
      dato: new Date("2026-11-08T00:00:00.000Z"),
      status: "ledig",
    });
    medSesjon(bruker.id);

    const resultat = await slettTilgjengelighetAction(rad.id);
    expect(resultat).toEqual({ ok: true, data: null });
    expect(await prisma.tilgjengelighet.findUnique({ where: { id: rad.id } })).toBeNull();
  });

  it("sletter IKKE en annen brukers rad, og returnerer TILGJENGELIGHET_EIER_FEIL", async () => {
    const eier = await opprettBruker();
    const annen = await opprettBruker();
    const [rad] = await settTilgjengelighet(prisma, {
      brukerId: eier.id,
      dato: new Date("2026-11-09T00:00:00.000Z"),
      status: "ledig",
    });
    medSesjon(annen.id);

    const resultat = await slettTilgjengelighetAction(rad.id);
    expect(resultat).toEqual({ ok: false, feilmelding: TILGJENGELIGHET_EIER_FEIL });
    expect(await prisma.tilgjengelighet.findUnique({ where: { id: rad.id } })).not.toBeNull();
  });
});

describe("opprettArbeidshendelseAction med innlogget sesjon", () => {
  it("lykkes med gyldig input, og hendelsen kan leses tilbake via hentArbeidshendelserForPeriode", async () => {
    const bolig = await opprettBolig();
    const bruker = await opprettBruker();
    medSesjon(bruker.id);

    const resultat = await opprettArbeidshendelseAction({ eiendomId: bolig.id, tittel: "Befaring", dato: "2026-11-10" });
    expect(resultat).toEqual({ ok: true, data: null });

    const hendelser = await hentArbeidshendelserForPeriode(
      prisma,
      new Date("2026-11-01T00:00:00.000Z"),
      new Date("2026-11-30T00:00:00.000Z")
    );
    expect(hendelser.some((h) => h.eiendomId === bolig.id && h.tittel === "Befaring")).toBe(true);
  });

  it("avviser når eiendommen ikke finnes", async () => {
    const bruker = await opprettBruker();
    medSesjon(bruker.id);

    const resultat = await opprettArbeidshendelseAction({ eiendomId: 999999, tittel: "Befaring", dato: "2026-11-11" });
    expect(resultat).toEqual({ ok: false, feilmelding: "Fant ikke eiendommen." });
  });

  it("avviser en tom tittel", async () => {
    const bolig = await opprettBolig();
    const bruker = await opprettBruker();
    medSesjon(bruker.id);

    const resultat = await opprettArbeidshendelseAction({ eiendomId: bolig.id, tittel: "   ", dato: "2026-11-12" });
    expect(resultat).toEqual({ ok: false, feilmelding: "Tittel er påkrevd." });
  });

  it("avviser ugyldig fraKl/tilKl-par (bekrefter at validerKlStartSlutt kalles)", async () => {
    const bolig = await opprettBolig();
    const bruker = await opprettBruker();
    medSesjon(bruker.id);

    const resultat = await opprettArbeidshendelseAction({
      eiendomId: bolig.id,
      tittel: "Befaring",
      dato: "2026-11-13",
      fraKl: "15:00",
      tilKl: "09:00",
    });
    expect(resultat).toEqual({ ok: false, feilmelding: "Fra-klokkeslett må være før til-klokkeslett." });
  });
});

describe("slettArbeidshendelseAction med innlogget sesjon", () => {
  it("lykkes uavhengig av hvilken bruker som er innlogget (ingen eierskapssjekk)", async () => {
    const bolig = await opprettBolig();
    const opprettetAv = await opprettBruker();
    const annenInnlogget = await opprettBruker();
    const hendelse = await opprettArbeidshendelse(prisma, {
      eiendomId: bolig.id,
      tittel: "Befaring",
      dato: new Date("2026-11-14T00:00:00.000Z"),
      opprettetAvBrukerId: opprettetAv.id,
    });
    medSesjon(annenInnlogget.id);

    const resultat = await slettArbeidshendelseAction(hendelse.id);
    expect(resultat).toEqual({ ok: true, data: null });
    expect(await prisma.arbeidshendelse.findUnique({ where: { id: hendelse.id } })).toBeNull();
  });

  it("returnerer ARBEIDSHENDELSE_FEIL for en ikke-eksisterende id", async () => {
    const bruker = await opprettBruker();
    medSesjon(bruker.id);

    const resultat = await slettArbeidshendelseAction(999999);
    expect(resultat).toEqual({ ok: false, feilmelding: ARBEIDSHENDELSE_FEIL });
  });
});

describe("tilgjengelighet over flere dager", () => {
  const dag = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
  const mine = async (brukerId: number) =>
    (await prisma.tilgjengelighet.findMany({ where: { brukerId }, orderBy: { dato: "asc" } })).map((r) => [r.dato.toISOString().slice(0, 10), r.status]);

  it("markerer hver dag i perioden, også over et månedsskifte, og overskriver det som sto der", async () => {
    const bruker = await opprettBruker();
    medSesjon(bruker.id);
    await settTilgjengelighetAction({ dato: "2027-01-31", status: "ledig" });

    medSesjon(bruker.id);
    expect(await settTilgjengelighetAction({ dato: "2027-01-30", tilOgMed: "2027-02-02", status: "ikke_ledig" })).toEqual({ ok: true, data: null });
    expect(await mine(bruker.id)).toEqual([
      ["2027-01-30", "ikke_ledig"], ["2027-01-31", "ikke_ledig"], ["2027-02-01", "ikke_ledig"], ["2027-02-02", "ikke_ledig"],
    ]);
  });

  it("avviser til-dato før fra-dato, for lang periode og kombinasjon med ukentlig gjentakelse", async () => {
    const bruker = await opprettBruker();
    medSesjon(bruker.id);
    expect((await settTilgjengelighetAction({ dato: "2027-03-10", tilOgMed: "2027-03-09", status: "ledig" })).ok).toBe(false);
    medSesjon(bruker.id);
    expect((await settTilgjengelighetAction({ dato: "2027-03-10", tilOgMed: "2027-07-10", status: "ledig" })).ok).toBe(false);
    medSesjon(bruker.id);
    expect((await settTilgjengelighetAction({ dato: "2027-03-10", tilOgMed: "2027-03-12", status: "ledig", gjentaUkerAntall: 3 })).ok).toBe(false);
    medSesjon(bruker.id);
    expect((await settTilgjengelighetAction({ dato: "2027-03-10", tilOgMed: "2027-02-30", status: "ledig" })).ok).toBe(false);
    expect(await mine(bruker.id)).toEqual([]);
  });

  it("fjerner bare egne markeringer i perioden", async () => {
    const bruker = await opprettBruker();
    const annen = await opprettBruker();
    await settTilgjengelighet(prisma, { brukerId: bruker.id, dato: dag("2027-04-01"), tilOgMed: dag("2027-04-05"), status: "ledig" });
    await settTilgjengelighet(prisma, { brukerId: annen.id, dato: dag("2027-04-02"), status: "ledig" });

    medSesjon(bruker.id);
    expect(await fjernTilgjengelighetAction({ dato: "2027-04-02", tilOgMed: "2027-04-04" })).toEqual({ ok: true, data: { antall: 3 } });
    expect(await mine(bruker.id)).toEqual([["2027-04-01", "ledig"], ["2027-04-05", "ledig"]]);
    expect(await mine(annen.id)).toEqual([["2027-04-02", "ledig"]]);

    medSesjon(bruker.id);
    expect(await fjernTilgjengelighetAction({ dato: "2027-04-01" })).toEqual({ ok: true, data: { antall: 1 } });
    expect(await mine(bruker.id)).toEqual([["2027-04-05", "ledig"]]);
  });

  it("avviser fjerning uten innlogget sesjon", async () => {
    await expect(fjernTilgjengelighetAction({ dato: "2027-04-01" })).rejects.toThrow("Ikke autorisert.");
  });
});

describe("settOppgaveDatoerAction", () => {
  async function opprettOppgave() {
    const bolig = await opprettBolig();
    return prisma.oppgave.create({
      data: { eiendomId: bolig.id, tittel: "Male", start: new Date("2026-12-10T00:00:00.000Z"), frist: new Date("2026-12-17T00:00:00.000Z") },
    });
  }

  it("krever innlogging", async () => {
    await expect(settOppgaveDatoerAction({ id: 1, start: null, frist: null })).rejects.toThrow("Ikke autorisert.");
  });

  it("lagrer og gir forrige datoer tilbake for angring", async () => {
    const bruker = await opprettBruker();
    const oppgave = await opprettOppgave();
    medSesjon(bruker.id);
    const r = await settOppgaveDatoerAction({ id: oppgave.id, start: "2026-12-10", frist: "2026-12-19" });
    expect(r).toEqual({ ok: true, data: { forrige: { start: "2026-12-10", frist: "2026-12-17" } } });
    const etter = await prisma.oppgave.findUniqueOrThrow({ where: { id: oppgave.id } });
    expect(etter.frist?.toISOString().slice(0, 10)).toBe("2026-12-19");
  });

  it("gir feilmelding når oppgaven er slettet eller datoene er ugyldige", async () => {
    const bruker = await opprettBruker();
    const oppgave = await opprettOppgave();
    medSesjon(bruker.id);
    expect(await settOppgaveDatoerAction({ id: 999999, start: null, frist: null })).toEqual({ ok: false, feilmelding: OPPGAVE_FEIL });
    medSesjon(bruker.id);
    expect(await settOppgaveDatoerAction({ id: oppgave.id, start: "2026-12-20", frist: "2026-12-19" })).toEqual({
      ok: false,
      feilmelding: "Start kan ikke være etter ferdig.",
    });
  });
});

describe("flyttTilgjengelighetKantAction og gjenopprettTilgjengelighetAction", () => {
  const dato = (iso: string) => new Date(`${iso}T00:00:00.000Z`);
  const datoerFor = async (brukerId: number) =>
    (await prisma.tilgjengelighet.findMany({ where: { brukerId }, orderBy: { dato: "asc" } })).map((r) => r.dato.toISOString().slice(0, 10));

  it("krever innlogging", async () => {
    await expect(flyttTilgjengelighetKantAction({ kant: "slutt", kantDato: "2028-01-03", nyDato: "2028-01-04" })).rejects.toThrow("Ikke autorisert.");
    await expect(gjenopprettTilgjengelighetAction({ fra: "2028-01-03", til: "2028-01-04", bilde: [] })).rejects.toThrow("Ikke autorisert.");
  });

  it("flytter bare den innloggedes egen stripe", async () => {
    const eier = await opprettBruker();
    const annen = await opprettBruker();
    await prisma.tilgjengelighet.create({ data: { brukerId: eier.id, dato: dato("2028-01-03"), status: "ledig" } });
    medSesjon(annen.id);
    expect(await flyttTilgjengelighetKantAction({ kant: "slutt", kantDato: "2028-01-03", nyDato: "2028-01-05" })).toEqual({
      ok: false,
      feilmelding: TILGJENGELIGHET_STRIPE_FEIL,
    });
    expect(await datoerFor(eier.id)).toEqual(["2028-01-03"]);
    expect(await datoerFor(annen.id)).toEqual([]);
  });

  it("avviser ugyldig dato", async () => {
    const bruker = await opprettBruker();
    medSesjon(bruker.id);
    expect(await flyttTilgjengelighetKantAction({ kant: "slutt", kantDato: "2028-02-31", nyDato: "2028-03-01" })).toEqual({ ok: false, feilmelding: "Ugyldig dato." });
    medSesjon(bruker.id);
    expect(await flyttTilgjengelighetKantAction({ kant: "opp" as never, kantDato: "2028-02-01", nyDato: "2028-02-02" })).toMatchObject({ ok: false });
  });

  it("flytter, og angrer med det som kom tilbake", async () => {
    const bruker = await opprettBruker();
    await prisma.tilgjengelighet.create({ data: { brukerId: bruker.id, dato: dato("2028-01-10"), status: "ledig" } });
    medSesjon(bruker.id);
    const r = await flyttTilgjengelighetKantAction({ kant: "slutt", kantDato: "2028-01-10", nyDato: "2028-01-12" });
    expect(r).toEqual({ ok: true, data: { fra: "2028-01-11", til: "2028-01-12", bilde: [] } });
    expect(await datoerFor(bruker.id)).toEqual(["2028-01-10", "2028-01-11", "2028-01-12"]);
    if (!r.ok || !r.data) throw new Error("uventet");
    medSesjon(bruker.id);
    expect(await gjenopprettTilgjengelighetAction(r.data)).toEqual({ ok: true, data: null });
    expect(await datoerFor(bruker.id)).toEqual(["2028-01-10"]);
  });

  it("avviser forfalsket angring", async () => {
    const bruker = await opprettBruker();
    medSesjon(bruker.id);
    expect(
      await gjenopprettTilgjengelighetAction({
        fra: "2028-01-11", til: "2028-01-12",
        bilde: [{ dato: "2028-05-01", status: "ledig", fraKl: null, tilKl: null, gjentakelseId: null }],
      })
    ).toEqual({ ok: false, feilmelding: "Ugyldig angring." });
    expect(await datoerFor(bruker.id)).toEqual([]);
  });
});
