import { describe, it, expect, vi } from "vitest";

vi.mock("next-auth", () => ({ getServerSession: vi.fn().mockResolvedValue(null) }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));

import { getServerSession } from "next-auth";
import { oppdaterInnstilling, INNSTILLING_FEIL } from "@/lib/innstilling";
import { oppdaterKalkyleStandard } from "@/lib/innstilling";
import { lagrePakke, slettPakke, PAKKE_FEIL, type PakkeInput } from "@/lib/oppussingspakke";
import { oppdaterInnstillingAction, lagreKalkyleStandardAction, lagrePakkeAction, slettPakkeAction } from "./actions";

vi.mock("@/lib/innstilling", async () => {
  const faktisk = await vi.importActual<typeof import("@/lib/innstilling")>("@/lib/innstilling");
  return { ...faktisk, oppdaterInnstilling: vi.fn(), oppdaterKalkyleStandard: vi.fn() };
});

vi.mock("@/lib/oppussingspakke", async () => {
  const faktisk = await vi.importActual<typeof import("@/lib/oppussingspakke")>("@/lib/oppussingspakke");
  return { ...faktisk, lagrePakke: vi.fn(), slettPakke: vi.fn() };
});

describe("oppdaterInnstillingAction", () => {
  it("avviser når det ikke finnes en innlogget sesjon", async () => {
    await expect(
      oppdaterInnstillingAction({ arbeidstimerAndelProsent: 15, kapitalAndelProsent: 5 })
    ).rejects.toThrow(/ikke autorisert/i);
  });

  it("kaller lib-funksjonen og returnerer ok:true for gyldig input med innlogget sesjon", async () => {
    vi.mocked(getServerSession).mockResolvedValueOnce({ user: { id: "1", role: "eier" } } as never);
    vi.mocked(oppdaterInnstilling).mockResolvedValueOnce(undefined);

    const resultat = await oppdaterInnstillingAction({ arbeidstimerAndelProsent: 15, kapitalAndelProsent: 5 });

    expect(oppdaterInnstilling).toHaveBeenCalledWith(
      expect.anything(),
      { arbeidstimerAndelProsent: 15, kapitalAndelProsent: 5 }
    );
    expect(resultat).toEqual({ ok: true, data: null });
  });

  it("oversetter INNSTILLING_FEIL fra lib-funksjonen til et avvist resultat", async () => {
    vi.mocked(getServerSession).mockResolvedValueOnce({ user: { id: "1", role: "eier" } } as never);
    vi.mocked(oppdaterInnstilling).mockRejectedValueOnce(new Error(INNSTILLING_FEIL));

    const resultat = await oppdaterInnstillingAction({ arbeidstimerAndelProsent: 90, kapitalAndelProsent: 90 });

    expect(resultat).toEqual({ ok: false, feilmelding: INNSTILLING_FEIL });
  });

  it("oversetter en uventet feil fra lib-funksjonen til en generisk feilmelding", async () => {
    vi.mocked(getServerSession).mockResolvedValueOnce({ user: { id: "1", role: "eier" } } as never);
    vi.mocked(oppdaterInnstilling).mockRejectedValueOnce(new Error("boom"));

    const resultat = await oppdaterInnstillingAction({ arbeidstimerAndelProsent: 15, kapitalAndelProsent: 5 });

    expect(resultat.ok).toBe(false);
    if (!resultat.ok) {
      expect(resultat.feilmelding).toBe("Noe gikk galt. Prøv igjen.");
      expect(resultat.feilmelding).not.toBe("boom");
      expect(resultat.feilmelding).not.toBe(INNSTILLING_FEIL);
    }
  });
});

const kalkyle = {
  rente: 5.5, belaaningsgrad: 85, lopetidAar: 25, salgskostnadProsent: 2.5,
  skattProsent: 22, ledighetProsent: 5, vedlikeholdProsent: 5, leiePerM2: 200,
};
const pakke: PakkeInput = { navn: "Tak", enhet: "m2", enhetspris: 1000, standardMengde: null, mengdeFraAreal: true, standardUker: 2, aktiv: true };

describe("kalkyle- og pakkeactions", () => {
  it("krever innlogging", async () => {
    await expect(lagreKalkyleStandardAction(kalkyle)).rejects.toThrow(/ikke autorisert/i);
    await expect(lagrePakkeAction(null, pakke)).rejects.toThrow(/ikke autorisert/i);
    await expect(slettPakkeAction(1)).rejects.toThrow(/ikke autorisert/i);
    expect(oppdaterKalkyleStandard).not.toHaveBeenCalled();
    expect(lagrePakke).not.toHaveBeenCalled();
    expect(slettPakke).not.toHaveBeenCalled();
  });

  it("lagrer kalkylestandard når innlogget", async () => {
    vi.mocked(getServerSession).mockResolvedValueOnce({ user: { id: "1", role: "eier" } } as never);
    expect(await lagreKalkyleStandardAction(kalkyle)).toEqual({ ok: true, data: null });
    expect(oppdaterKalkyleStandard).toHaveBeenCalledWith(expect.anything(), kalkyle);
  });

  it("lagrer og sletter pakke når innlogget", async () => {
    vi.mocked(getServerSession).mockResolvedValueOnce({ user: { id: "1", role: "eier" } } as never);
    expect(await lagrePakkeAction(null, pakke)).toEqual({ ok: true, data: null });
    expect(lagrePakke).toHaveBeenCalledWith(expect.anything(), null, pakke);

    vi.mocked(getServerSession).mockResolvedValueOnce({ user: { id: "1", role: "eier" } } as never);
    expect(await slettPakkeAction(3)).toEqual({ ok: true, data: null });
    expect(slettPakke).toHaveBeenCalledWith(expect.anything(), 3);
  });

  it("avviser ugyldig pakke uten å skrive, og oversetter PAKKE_FEIL", async () => {
    vi.mocked(getServerSession).mockResolvedValueOnce({ user: { id: "1", role: "eier" } } as never);
    vi.mocked(lagrePakke).mockClear();
    const ugyldig = await lagrePakkeAction(null, { ...pakke, navn: "" });
    expect(ugyldig.ok).toBe(false);
    expect(lagrePakke).not.toHaveBeenCalled();

    vi.mocked(getServerSession).mockResolvedValueOnce({ user: { id: "1", role: "eier" } } as never);
    vi.mocked(slettPakke).mockRejectedValueOnce(new Error(PAKKE_FEIL));
    expect(await slettPakkeAction(99)).toEqual({ ok: false, feilmelding: PAKKE_FEIL });
  });
});
