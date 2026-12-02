import { describe, it, expect, vi, beforeEach } from "vitest";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  finnDelprosjekt: vi.fn(),
  opprettTimeregistrering: vi.fn(),
}));

vi.mock("next-auth", () => ({ getServerSession: mocks.getServerSession }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/prisma", () => ({ prisma: { delprosjekt: { findUnique: mocks.finnDelprosjekt } } }));
vi.mock("@/lib/timeregistrering", async (original) => ({
  ...(await original<typeof import("@/lib/timeregistrering")>()),
  opprettTimeregistrering: mocks.opprettTimeregistrering,
}));

import { forTimerAction } from "./actions";

const gyldig = { delprosjektId: 10, dato: "2026-12-01", antallTimer: 4 };

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getServerSession.mockResolvedValue({ user: { id: "7" } });
  mocks.finnDelprosjekt.mockResolvedValue({ id: 10 });
  mocks.opprettTimeregistrering.mockResolvedValue({ id: 99 });
});

describe("forTimerAction", () => {
  it("avviser når det ikke finnes en innlogget sesjon", async () => {
    mocks.getServerSession.mockResolvedValue(null);
    await expect(forTimerAction(gyldig)).rejects.toThrow("Ikke autorisert.");
    expect(mocks.opprettTimeregistrering).not.toHaveBeenCalled();
  });

  it("fører timene på den innloggede brukeren, med trimmet beskrivelse", async () => {
    expect(await forTimerAction({ ...gyldig, beskrivelse: "  Fliser " })).toEqual({ ok: true, id: 99 });
    expect(mocks.opprettTimeregistrering).toHaveBeenCalledWith(expect.anything(), {
      delprosjektId: 10, brukerId: 7, dato: new Date("2026-12-01T00:00:00.000Z"), antallTimer: 4, beskrivelse: "Fliser",
    });
  });

  it("avviser ugyldig dato, timer utenfor 0–24 og ukjent prosjekt uten å lagre", async () => {
    expect(await forTimerAction({ ...gyldig, dato: "2026-02-30" })).toEqual({ ok: false, feilmelding: "Ugyldig dato." });
    expect((await forTimerAction({ ...gyldig, antallTimer: 0 })).ok).toBe(false);
    expect((await forTimerAction({ ...gyldig, antallTimer: 25 })).ok).toBe(false);
    mocks.finnDelprosjekt.mockResolvedValue(null);
    expect(await forTimerAction(gyldig)).toEqual({ ok: false, feilmelding: "Fant ikke prosjektet." });
    expect(mocks.opprettTimeregistrering).not.toHaveBeenCalled();
  });
});
