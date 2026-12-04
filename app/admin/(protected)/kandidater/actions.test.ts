import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  revalidatePath: vi.fn(),
  opprettKandidat: vi.fn(),
  oppdaterFraUtkast: vi.fn(),
  hentFinnAnnonse: vi.fn(),
  findUnique: vi.fn(),
  oppdaterKandidat: vi.fn(),
  settKandidatStatus: vi.fn(),
  slettKandidat: vi.fn(),
  opprettScenario: vi.fn(),
  oppdaterScenario: vi.fn(),
  slettScenario: vi.fn(),
  settScenarioPost: vi.fn(),
  slettScenarioPost: vi.fn(),
  gjorOmTilEiendom: vi.fn(),
}));

vi.mock("next-auth", () => ({ getServerSession: mocks.getServerSession }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/prisma", () => ({ prisma: { kandidat: { findUnique: mocks.findUnique } } }));
vi.mock("@/lib/kandidat/kilder/finnHent", () => ({ hentFinnAnnonse: mocks.hentFinnAnnonse }));
vi.mock("@/lib/kandidat/tilEiendom", async (original) => ({
  ...(await original<typeof import("@/lib/kandidat/tilEiendom")>()),
  gjorOmTilEiendom: mocks.gjorOmTilEiendom,
}));
vi.mock("@/lib/kandidat/kandidat", async (original) => ({
  ...(await original<typeof import("@/lib/kandidat/kandidat")>()),
  opprettKandidat: mocks.opprettKandidat,
  oppdaterKandidat: mocks.oppdaterKandidat,
  oppdaterFraUtkast: mocks.oppdaterFraUtkast,
  settKandidatStatus: mocks.settKandidatStatus,
  slettKandidat: mocks.slettKandidat,
  opprettScenario: mocks.opprettScenario,
  oppdaterScenario: mocks.oppdaterScenario,
  slettScenario: mocks.slettScenario,
  settScenarioPost: mocks.settScenarioPost,
  slettScenarioPost: mocks.slettScenarioPost,
}));

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { ADRESSE_FEIL, PROSENT_FEIL, SISTE_SCENARIO_FEIL, KJOPT_STATUS_FEIL } from "@/lib/kandidat/kandidat";
import { ALLEREDE_EIENDOM_FEIL, MANGLER_KJOPESUM_FEIL, UGYLDIG_VALG_FEIL } from "@/lib/kandidat/tilEiendom";
import {
  opprettManuellKandidatAction, oppdaterKandidatAction, settStatusAction, slettKandidatAction,
  opprettScenarioAction, oppdaterScenarioAction, slettScenarioAction, settScenarioPostAction, slettScenarioPostAction,
  leggTilFraFinnAction, leggTilFraTekstAction, oppdaterFraFinnAction, gjorOmTilEiendomAction,
} from "./actions";

const libFunksjoner = [
  mocks.opprettKandidat, mocks.oppdaterFraUtkast, mocks.hentFinnAnnonse, mocks.oppdaterKandidat, mocks.settKandidatStatus, mocks.slettKandidat, mocks.opprettScenario,
  mocks.oppdaterScenario, mocks.slettScenario, mocks.settScenarioPost, mocks.slettScenarioPost, mocks.gjorOmTilEiendom,
];

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getServerSession.mockResolvedValue({ user: { id: "7" } });
  mocks.opprettKandidat.mockResolvedValue({ id: 3, fantes: false });
  mocks.opprettScenario.mockResolvedValue({ id: 11 });
});

describe("kandidatactions", () => {
  it("hver action avviser uinnlogget kall", async () => {
    mocks.getServerSession.mockResolvedValue(null);
    const kall = [
      () => opprettManuellKandidatAction("Testveien 1"),
      () => oppdaterKandidatAction(1, { kjopesum: 1 }),
      () => settStatusAction(1, "vurderes"),
      () => slettKandidatAction(1),
      () => opprettScenarioAction(1, "Total"),
      () => oppdaterScenarioAction(1, { byggetidMnd: 2 }),
      () => slettScenarioAction(1),
      () => settScenarioPostAction(1, 2, { mengde: 1, enhetspris: 1 }),
      () => slettScenarioPostAction(1),
      () => leggTilFraFinnAction("481806339"),
      () => leggTilFraTekstAction("tekst"),
      () => oppdaterFraFinnAction(1),
      () => gjorOmTilEiendomAction(1, { scenarioId: 2, type: "leie" }),
    ];
    for (const k of kall) await expect(k()).rejects.toThrow("Ikke autorisert.");
    for (const f of libFunksjoner) expect(f).not.toHaveBeenCalled();
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("oppretter manuell kandidat på innlogget bruker og oppfrisker liste og detaljside", async () => {
    expect(await opprettManuellKandidatAction("  Testveien 1 ")).toEqual({ ok: true, id: 3 });
    expect(mocks.opprettKandidat).toHaveBeenCalledWith(expect.anything(), {
      utkast: { finnkode: null, fakta: { adresse: "Testveien 1" }, mangler: [] },
      kilde: "manuell",
      brukerId: 7,
    });
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/admin/kandidater");
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/admin/kandidater/[id]", "page");
  });

  it("avviser tom adresse uten å skrive", async () => {
    expect(await opprettManuellKandidatAction("   ")).toEqual({ ok: false, feilmelding: ADRESSE_FEIL });
    expect(mocks.opprettKandidat).not.toHaveBeenCalled();
  });

  it("returnerer valideringsfeil fra lib som feilmelding, og skjuler uventede feil", async () => {
    mocks.oppdaterKandidat.mockRejectedValueOnce(new Error(PROSENT_FEIL));
    expect(await oppdaterKandidatAction(1, { rente: 200 })).toEqual({ ok: false, feilmelding: PROSENT_FEIL });

    mocks.slettScenario.mockRejectedValueOnce(new Error(SISTE_SCENARIO_FEIL));
    expect(await slettScenarioAction(1)).toEqual({ ok: false, feilmelding: SISTE_SCENARIO_FEIL });

    const konsoll = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.slettKandidat.mockRejectedValueOnce(new Error("database nede"));
    expect(await slettKandidatAction(1)).toEqual({ ok: false, feilmelding: "Noe gikk galt. Prøv igjen." });
    konsoll.mockRestore();
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("returnerer feilen når status «Kjøpt» settes for hånd", async () => {
    mocks.settKandidatStatus.mockRejectedValueOnce(new Error(KJOPT_STATUS_FEIL));
    expect(await settStatusAction(1, "kjopt")).toEqual({ ok: false, feilmelding: KJOPT_STATUS_FEIL });
  });

  it("gjør om til eiendom med innlogging, ren input og dagens dato, og oppfrisker eiendomssidene", async () => {
    mocks.gjorOmTilEiendom.mockResolvedValueOnce({ eiendomId: 42 });
    expect(await gjorOmTilEiendomAction(3, { scenarioId: 5, type: "salg", ekstra: 1 } as never)).toEqual({ ok: true, eiendomId: 42 });
    expect(mocks.gjorOmTilEiendom).toHaveBeenCalledWith(
      expect.anything(), 3, { scenarioId: 5, type: "salg" }, expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/)
    );
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/admin/boliger");
  });

  it("viser kjente omgjøringsfeil som melding", async () => {
    mocks.gjorOmTilEiendom.mockRejectedValueOnce(new Error(ALLEREDE_EIENDOM_FEIL));
    expect(await gjorOmTilEiendomAction(3, { scenarioId: 5, type: "leie" })).toEqual({ ok: false, feilmelding: ALLEREDE_EIENDOM_FEIL });
    mocks.gjorOmTilEiendom.mockRejectedValueOnce(new Error(MANGLER_KJOPESUM_FEIL));
    expect(await gjorOmTilEiendomAction(3, { scenarioId: 5, type: "leie" })).toEqual({ ok: false, feilmelding: MANGLER_KJOPESUM_FEIL });
    mocks.gjorOmTilEiendom.mockRejectedValueOnce(new Error(UGYLDIG_VALG_FEIL));
    expect(await gjorOmTilEiendomAction(3, { scenarioId: 5, type: "x" as never })).toEqual({ ok: false, feilmelding: UGYLDIG_VALG_FEIL });
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("sender bare kjente felt videre for scenario og kryss", async () => {
    expect(await opprettScenarioAction(1, "Kopi", 4)).toEqual({ ok: true, id: 11 });
    expect(mocks.opprettScenario).toHaveBeenCalledWith(expect.anything(), 1, "Kopi", 4);

    await oppdaterScenarioAction(5, { leieMnd: null, kandidatId: 9 } as never);
    expect(mocks.oppdaterScenario).toHaveBeenCalledWith(expect.anything(), 5, {
      navn: undefined, byggetidMnd: undefined, verdiEtter: undefined, leieMnd: null,
    });

    expect(await settScenarioPostAction(5, 2, { mengde: 3, enhetspris: 900, scenarioId: 8 } as never)).toEqual({ ok: true });
    expect(mocks.settScenarioPost).toHaveBeenCalledWith(expect.anything(), 5, 2, { mengde: 3, enhetspris: 900 });
    await settScenarioPostAction(5, 2, null);
    expect(mocks.settScenarioPost).toHaveBeenLastCalledWith(expect.anything(), 5, 2, null);
  });
});

const fixtur = (navn: string) => readFileSync(join(process.cwd(), "tests/fixtures/finn", navn), "utf8");

describe("FINN-actions", () => {
  it("oppretter kandidat fra innlimt annonse, og gir fantes ved gjentatt innliming", async () => {
    const tekst = fixtur("481806339.txt");
    expect(await leggTilFraTekstAction(tekst)).toEqual({ ok: true, id: 3, fantes: false });
    expect(mocks.opprettKandidat).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      kilde: "finn",
      brukerId: 7,
      utkast: expect.objectContaining({
        finnkode: "481806339",
        fakta: expect.objectContaining({ adresse: "Kvernhusåkeren 13", prisantydning: 2490000 }),
      }),
    }));
    mocks.opprettKandidat.mockResolvedValueOnce({ id: 3, fantes: true });
    expect(await leggTilFraTekstAction(tekst)).toEqual({ ok: true, id: 3, fantes: true });
    expect(mocks.hentFinnAnnonse).not.toHaveBeenCalled();
  });

  it("avviser for lang tekst og tekst uten adresse og pris uten å skrive", async () => {
    const lang = await leggTilFraTekstAction("a".repeat(500_001));
    expect(lang).toMatchObject({ ok: false, grunn: "feil" });
    expect(await leggTilFraTekstAction("bare noe tilfeldig")).toEqual({
      ok: false, grunn: "feil",
      feilmelding: "Fant verken adresse eller pris i teksten. Sjekk at hele annonsen ble kopiert, eller legg inn manuelt.",
    });
    expect(mocks.opprettKandidat).not.toHaveBeenCalled();
  });

  it("henter, tolker og oppretter fra lenke", async () => {
    mocks.hentFinnAnnonse.mockResolvedValue({ ok: true, finnkode: "481806339", html: fixtur("481806339.html") });
    expect(await leggTilFraFinnAction("https://www.finn.no/realestate/homes/ad.html?finnkode=481806339"))
      .toEqual({ ok: true, id: 3, fantes: false });
    expect(mocks.opprettKandidat).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      kilde: "finn",
      utkast: expect.objectContaining({ finnkode: "481806339", fakta: expect.objectContaining({ adresse: "Kvernhusåkeren 13" }) }),
    }));
  });

  it("gir norske feilmeldinger for hentefeil og tomme utkast", async () => {
    const hentingFeilet = "Fikk ikke hentet annonsen. Lim inn hele annonsen under i stedet.";
    mocks.hentFinnAnnonse.mockResolvedValueOnce({ ok: false, grunn: "ugyldig_lenke" });
    expect(await leggTilFraFinnAction("x")).toEqual({ ok: false, grunn: "ugyldig_lenke", feilmelding: "Det ser ikke ut som en FINN-lenke." });
    mocks.hentFinnAnnonse.mockResolvedValueOnce({ ok: false, grunn: "ikke_funnet" });
    expect(await leggTilFraFinnAction("481806339")).toEqual({ ok: false, grunn: "ikke_funnet", feilmelding: "Fant ikke annonsen. Den kan være fjernet." });
    mocks.hentFinnAnnonse.mockResolvedValueOnce({ ok: false, grunn: "blokkert" });
    expect(await leggTilFraFinnAction("481806339")).toEqual({ ok: false, grunn: "blokkert", feilmelding: hentingFeilet });
    mocks.hentFinnAnnonse.mockResolvedValueOnce({ ok: false, grunn: "feil" });
    expect(await leggTilFraFinnAction("481806339")).toEqual({ ok: false, grunn: "feil", feilmelding: hentingFeilet });
    mocks.hentFinnAnnonse.mockResolvedValueOnce({ ok: true, finnkode: "481806339", html: "<html><body>Ingen annonse her</body></html>" });
    expect(await leggTilFraFinnAction("481806339")).toMatchObject({ ok: false, grunn: "feil" });
    expect(mocks.opprettKandidat).not.toHaveBeenCalled();
  });

  it("oppdaterer fra FINN og gir endrede felt", async () => {
    mocks.findUnique.mockResolvedValue({ finnkode: "481806339" });
    mocks.hentFinnAnnonse.mockResolvedValue({ ok: true, finnkode: "481806339", html: fixtur("481806339.html") });
    mocks.oppdaterFraUtkast.mockResolvedValue({ endret: ["prisantydning"] });
    expect(await oppdaterFraFinnAction(5)).toEqual({ ok: true, endret: ["prisantydning"] });
    expect(mocks.hentFinnAnnonse).toHaveBeenCalledWith("481806339");
    expect(mocks.oppdaterFraUtkast).toHaveBeenCalledWith(expect.anything(), 5, expect.objectContaining({ finnkode: "481806339" }));
  });

  it("oppdaterFraFinnAction endrer ingenting når siden har en annen finnkode", async () => {
    mocks.findUnique.mockResolvedValue({ finnkode: "123456789" });
    mocks.hentFinnAnnonse.mockResolvedValue({ ok: true, finnkode: "123456789", html: fixtur("481806339.html") });
    expect(await oppdaterFraFinnAction(5)).toEqual({
      ok: false, grunn: "feil", feilmelding: "Den hentede annonsen har en annen FINN-kode enn kandidaten. Ingenting er endret.",
    });
    expect(mocks.oppdaterFraUtkast).not.toHaveBeenCalled();
    expect(mocks.revalidatePath).not.toHaveBeenCalled();
  });

  it("oppdaterFraFinnAction uten finnkode henter ingenting", async () => {
    mocks.findUnique.mockResolvedValue({ finnkode: null });
    expect(await oppdaterFraFinnAction(5)).toEqual({ ok: false, grunn: "ugyldig_lenke", feilmelding: "Det ser ikke ut som en FINN-lenke." });
    expect(mocks.hentFinnAnnonse).not.toHaveBeenCalled();
    expect(mocks.oppdaterFraUtkast).not.toHaveBeenCalled();
  });
});
