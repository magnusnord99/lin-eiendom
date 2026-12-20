import { describe, it, expect } from "vitest";
import { mcpOppsett } from "../../tests/helpers/mcp";

describe("MCP: timer", () => {
  it("endrer bare det som er nevnt, og bare egne føringer", async () => {
    const { prisma, magnus, oskar, eiendomId, bad } = await mcpOppsett();
    const kjokken = (await magnus.kall("opprett_delprosjekt", { eiendomId, navn: "Kjøkken" })).data.id;
    const { id } = (await magnus.kall("registrer_timer", { timer: 4, delprosjektId: bad, dato: "2026-12-10", beskrivelse: "Riving" })).data;

    expect((await magnus.kall("endre_timer", { timeregistreringId: id, beskrivelse: "Flis" })).data).toEqual({ id, dato: "2026-12-10", timer: 4, beskrivelse: "Flis", prosjekt: "Bad", hus: "KJV12" });
    expect((await magnus.kall("endre_timer", { timeregistreringId: id, timer: 5.5, dato: "2026-12-11" })).data).toMatchObject({ dato: "2026-12-11", timer: 5.5, beskrivelse: "Flis" });

    // Et prosjekt uten hus menes i samme hus, også når et annet hus har et med samme navn.
    const annet = (await magnus.kall("opprett_eiendom", { tittel: "Blikkboksen", adresse: "Vei 2", by: "Ålesund", type: "salg" })).data.id;
    await magnus.kall("opprett_delprosjekt", { eiendomId: annet, navn: "Kjøkken" });
    await magnus.kall("endre_timer", { timeregistreringId: id, prosjekt: "kjøkken" });
    expect((await prisma.timeregistrering.findUniqueOrThrow({ where: { id } })).delprosjektId).toBe(kjokken);

    expect((await oskar.kall("endre_timer", { timeregistreringId: id, timer: 1 })).tekst).toContain("ikke tilgang");
    expect((await magnus.kall("endre_timer", { timeregistreringId: id, timer: 1, dato: "2026-02-31" })).feil).toBe(true);
    expect((await prisma.timeregistrering.findUniqueOrThrow({ where: { id } })).antallTimer).toBe(5.5);
  }, 60000);

  it("stempler inn, ut og avbryter", async () => {
    const { prisma, magnus, eiendomId } = await mcpOppsett();
    await magnus.kall("opprett_delprosjekt", { eiendomId, navn: "Kjøkken" });

    // To mulige prosjekter og ingen tidligere føring: ingen innstempling.
    expect((await magnus.kall("stemple_inn")).feil).toBe(true);
    expect(await prisma.innstempling.count()).toBe(0);

    expect((await magnus.kall("stemple_inn", { prosjekt: "badet" })).data.stempletInn).toMatchObject({ prosjekt: "Bad", hus: "KJV12" });
    expect((await magnus.kall("mine_timer")).data.stempletInn).toMatchObject({ prosjekt: "Bad" });
    expect((await magnus.kall("stemple_inn", { prosjekt: "bad" })).tekst).toContain("allerede klokket inn");
    expect((await magnus.kall("stemple_ut", { timer: 3, beskrivelse: "Membran" })).data).toMatchObject({ timer: 3, prosjekt: "Bad", hus: "KJV12" });
    expect(await prisma.timeregistrering.findFirst()).toMatchObject({ antallTimer: 3, beskrivelse: "Membran" });
    expect((await magnus.kall("stemple_ut")).tekst).toContain("ikke klokket inn");

    await magnus.kall("stemple_inn", { prosjekt: "Bad" });
    expect((await magnus.kall("avbryt_stempling")).feil).toBe(false);
    expect((await magnus.kall("mine_timer")).data.stempletInn).toBeNull();
    expect(await prisma.timeregistrering.count()).toBe(1);
  }, 60000);
});
