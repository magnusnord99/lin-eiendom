import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  revalidatePath: vi.fn(),
  opprettKandidat: vi.fn(),
  oppdaterKandidat: vi.fn(),
  settKandidatStatus: vi.fn(),
  slettKandidat: vi.fn(),
  opprettScenario: vi.fn(),
  oppdaterScenario: vi.fn(),
  slettScenario: vi.fn(),
  settScenarioPost: vi.fn(),
  slettScenarioPost: vi.fn(),
}));

vi.mock("next-auth", () => ({ getServerSession: mocks.getServerSession }));
vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/kandidat/kandidat", async (original) => ({
  ...(await original<typeof import("@/lib/kandidat/kandidat")>()),
  opprettKandidat: mocks.opprettKandidat,
  oppdaterKandidat: mocks.oppdaterKandidat,
  settKandidatStatus: mocks.settKandidatStatus,
  slettKandidat: mocks.slettKandidat,
  opprettScenario: mocks.opprettScenario,
  oppdaterScenario: mocks.oppdaterScenario,
  slettScenario: mocks.slettScenario,
  settScenarioPost: mocks.settScenarioPost,
  slettScenarioPost: mocks.slettScenarioPost,
}));

import { ADRESSE_FEIL, PROSENT_FEIL, SISTE_SCENARIO_FEIL } from "@/lib/kandidat/kandidat";
import {
  opprettManuellKandidatAction, oppdaterKandidatAction, settStatusAction, slettKandidatAction,
  opprettScenarioAction, oppdaterScenarioAction, slettScenarioAction, settScenarioPostAction, slettScenarioPostAction,
} from "./actions";

const libFunksjoner = [
  mocks.opprettKandidat, mocks.oppdaterKandidat, mocks.settKandidatStatus, mocks.slettKandidat, mocks.opprettScenario,
  mocks.oppdaterScenario, mocks.slettScenario, mocks.settScenarioPost, mocks.slettScenarioPost,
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
