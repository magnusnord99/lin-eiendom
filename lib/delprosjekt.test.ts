import { describe, it, expect } from "vitest";
import { createTestDb } from "../tests/helpers/testDb";
import { opprettDelprosjekt, harDelprosjekter } from "./delprosjekt";

describe("opprettDelprosjekt", () => {
  it("knytter delprosjektet til riktig eiendom med status planlagt som default", async () => {
    const prisma = await createTestDb();
    const eiendom = await prisma.bolig.create({ data: { tittel: "Karl Johns Veg", adresse: "A", by: "Ålesund", type: "salg", beskrivelse: "" } });

    const delprosjekt = await opprettDelprosjekt(prisma, { eiendomId: eiendom.id, navn: "Kjøkken", budsjett: 147500 });

    expect(delprosjekt.eiendomId).toBe(eiendom.id);
    expect(delprosjekt.navn).toBe("Kjøkken");
    expect(delprosjekt.status).toBe("planlagt");
  });

  it("tillater samme delprosjektnavn på to forskjellige eiendommer", async () => {
    const prisma = await createTestDb();
    const a = await prisma.bolig.create({ data: { tittel: "A", adresse: "A", by: "Ålesund", type: "salg", beskrivelse: "" } });
    const b = await prisma.bolig.create({ data: { tittel: "B", adresse: "B", by: "Ålesund", type: "salg", beskrivelse: "" } });

    await opprettDelprosjekt(prisma, { eiendomId: a.id, navn: "Kjøkken" });
    await opprettDelprosjekt(prisma, { eiendomId: b.id, navn: "Kjøkken" });

    const antall = await prisma.delprosjekt.count({ where: { navn: "Kjøkken" } });
    expect(antall).toBe(2);
  });
});

describe("harDelprosjekter", () => {
  it("er true når eiendommen har minst ett delprosjekt", async () => {
    const prisma = await createTestDb();
    const eiendom = await prisma.bolig.create({ data: { tittel: "A", adresse: "A", by: "Ålesund", type: "salg", beskrivelse: "" } });
    await opprettDelprosjekt(prisma, { eiendomId: eiendom.id, navn: "Kjøkken" });

    expect(await harDelprosjekter(prisma, eiendom.id)).toBe(true);
  });

  it("er false når eiendommen ikke har noen delprosjekter", async () => {
    const prisma = await createTestDb();
    const eiendom = await prisma.bolig.create({ data: { tittel: "A", adresse: "A", by: "Ålesund", type: "salg", beskrivelse: "" } });

    expect(await harDelprosjekter(prisma, eiendom.id)).toBe(false);
  });
});

describe("oppdaterDelprosjekt", () => {
  it("endrer navn, status og manuelt budsjett, men lar budsjettet være når det finnes poster", async () => {
    const { oppdaterDelprosjekt, DELPROSJEKT_FEIL, erGyldigDelprosjektStatus, delprosjektStatusLabel } = await import("./delprosjekt");
    const prisma = await createTestDb();
    const eiendom = await prisma.bolig.create({ data: { tittel: "A", adresse: "A", by: "Ålesund", type: "salg", beskrivelse: "" } });
    const d = await opprettDelprosjekt(prisma, { eiendomId: eiendom.id, navn: "Bad", budsjett: 1000 });

    await oppdaterDelprosjekt(prisma, d.id, { navn: " Bad nede ", status: "pagar", budsjett: 2000 });
    expect(await prisma.delprosjekt.findUnique({ where: { id: d.id } })).toMatchObject({ navn: "Bad nede", status: "pagar", budsjett: 2000 });

    await prisma.budsjettpost.create({ data: { delprosjektId: d.id, kategori: "Fliser", beskrivelse: "Fliser", pris: 500, antall: 1 } });
    await oppdaterDelprosjekt(prisma, d.id, { navn: "Bad nede", status: "ferdig", budsjett: 9999 });
    expect(await prisma.delprosjekt.findUnique({ where: { id: d.id } })).toMatchObject({ status: "ferdig", budsjett: 2000 });

    await expect(oppdaterDelprosjekt(prisma, 999, { navn: "x", status: "ferdig" })).rejects.toThrow(DELPROSJEKT_FEIL);
    expect(erGyldigDelprosjektStatus("pagar")).toBe(true);
    expect(erGyldigDelprosjektStatus("avlyst")).toBe(false);
    expect(delprosjektStatusLabel("pagar")).toBe("Pågår");
  });
});
