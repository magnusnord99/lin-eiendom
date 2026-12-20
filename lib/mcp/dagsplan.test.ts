import { describe, it, expect } from "vitest";
import { mcpOppsett } from "../../tests/helpers/mcp";

const dato = "2026-12-21";

async function medOppgave() {
  const o = await mcpOppsett();
  const svar = await o.magnus.kall("opprett_oppgave", { eiendomId: o.eiendomId, tittel: "Maling", estimerteTimer: 8 });
  const oppgaveId: number = svar.data.id;
  const rader = () => o.prisma.planlagtArbeid.findMany({ orderBy: { id: "asc" }, select: { brukerId: true, gjorFerdig: true, timer: true } });
  return { ...o, oppgaveId, rader };
}

describe("MCP: dagsplan", () => {
  it("legger til, viser og fjerner", async () => {
    const { magnus, oskar, oppgaveId, rader } = await medOppgave();
    const { radId } = (await magnus.kall("legg_til_i_dagsplan", { dato, oppgaveId, person: "oskar", timer: 4 })).data;
    expect(await rader()).toEqual([{ brukerId: oskar.id, gjorFerdig: false, timer: 4 }]);

    const plan = (await magnus.kall("hent_dagsplan", { dato })).data;
    expect(plan.personer.find((p: { person: string }) => p.person === "Oskar")).toMatchObject({
      planlagteTimer: 4, rader: [{ radId, oppgave: "Maling", hus: "KJV12", gjorFerdig: false, timer: 4 }],
    });

    const igjen = (await magnus.kall("legg_til_i_dagsplan", { dato, oppgaveId, person: "Oskar", gjorFerdig: true })).data;
    expect(igjen).toMatchObject({ radId, merknad: expect.stringContaining("allerede") });
    expect(await rader()).toEqual([{ brukerId: oskar.id, gjorFerdig: false, timer: 4 }]);

    expect((await magnus.kall("fjern_fra_dagsplan", { radId })).feil).toBe(false);
    expect((await magnus.kall("fjern_fra_dagsplan", { radId })).feil).toBe(true);
    expect((await magnus.kall("hent_dagsplan", { dato: "2026-02-31" })).tekst).toContain("Ugyldig dato");
    expect((await magnus.kall("legg_til_i_dagsplan", { dato, oppgaveId: 999, person: "Oskar" })).tekst).toContain("Fant ikke oppgaven");
  }, 60000);

  it("endrer aldri valget for andre uten at det er sagt uttrykkelig", async () => {
    const { magnus, oskar, oppgaveId, rader } = await medOppgave();
    const oskarRad = (await magnus.kall("legg_til_i_dagsplan", { dato, oppgaveId, person: "Oskar" })).data.radId;
    const bareOskar = [{ brukerId: oskar.id, gjorFerdig: true, timer: null }];

    for (const valg of [{ timer: 4 }, { gjorFerdig: false }]) {
      expect((await magnus.kall("legg_til_i_dagsplan", { dato, oppgaveId, person: "Magnus", ...valg })).tekst).toContain("Oskar står allerede");
      expect(await rader()).toEqual(bareOskar);
    }
    expect((await magnus.kall("legg_til_i_dagsplan", { dato, oppgaveId, person: "Magnus", gjorFerdig: true, timer: 2 })).tekst).toContain("jobbes videre");

    // Uten valg følger den nye raden de andre.
    const magnusRad = (await magnus.kall("legg_til_i_dagsplan", { dato, oppgaveId, person: "Magnus" })).data.radId;
    const begge = [...bareOskar, { brukerId: magnus.id, gjorFerdig: true, timer: null }];
    expect(await rader()).toEqual(begge);

    expect((await magnus.kall("oppdater_dagsplan", { radId: magnusRad, timer: 3 })).tekst).toContain("Oskar står allerede");
    expect((await magnus.kall("oppdater_dagsplan", { radId: magnusRad, person: "Oskar", gjorFerdig: false })).feil).toBe(true);
    expect((await magnus.kall("oppdater_dagsplan", { radId: magnusRad })).feil).toBe(true);
    expect(await rader()).toEqual(begge);

    // Uttrykkelig valg gjelder alle. Timene gjelder bare raden.
    expect((await magnus.kall("oppdater_dagsplan", { radId: magnusRad, gjorFerdig: false, timer: 3 })).feil).toBe(false);
    const etter = await rader();
    expect(etter.map((r) => r.gjorFerdig)).toEqual([false, false]);
    expect(etter[1].timer).toBe(3);
    expect(etter[0].timer).not.toBe(3);

    // Er man alene på oppgaven, holder det med timer, og raden kan flyttes samtidig.
    await magnus.kall("fjern_fra_dagsplan", { radId: magnusRad });
    await magnus.kall("oppdater_dagsplan", { radId: oskarRad, gjorFerdig: true });
    expect((await magnus.kall("oppdater_dagsplan", { radId: oskarRad, person: "Magnus", timer: 5 })).feil).toBe(false);
    expect(await rader()).toEqual([{ brukerId: magnus.id, gjorFerdig: false, timer: 5 }]);
  }, 60000);
});
