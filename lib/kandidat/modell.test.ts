import { describe, it, expect } from "vitest";
import { createTestDb } from "../../tests/helpers/testDb";

describe("kandidatmodell", () => {
  it("oppretter kandidat med scenario og post, og sletting av kandidaten fjerner begge", async () => {
    const prisma = await createTestDb();

    const kandidat = await prisma.kandidat.create({
      data: {
        adresse: "Testveien 1",
        scenarier: {
          create: {
            navn: "Standard",
            poster: { create: { navn: "Maling", enhet: "m2", mengde: 10, enhetspris: 500 } },
          },
        },
      },
    });
    expect(await prisma.scenario.count()).toBe(1);
    expect(await prisma.scenarioPost.count()).toBe(1);

    await prisma.kandidat.delete({ where: { id: kandidat.id } });

    expect(await prisma.scenario.count()).toBe(0);
    expect(await prisma.scenarioPost.count()).toBe(0);
  });

  it("to kandidater kan ikke ha samme finnkode", async () => {
    const prisma = await createTestDb();

    await prisma.kandidat.create({ data: { adresse: "A", finnkode: "123" } });

    await expect(
      prisma.kandidat.create({ data: { adresse: "B", finnkode: "123" } })
    ).rejects.toMatchObject({ code: "P2002" });
  });

  it("Innstilling får kalkylestandarder", async () => {
    const prisma = await createTestDb();

    const innstilling = await prisma.innstilling.create({ data: { id: 1 } });

    expect(innstilling.kalkyleRente).toBe(5.5);
    expect(innstilling.kalkyleBelaaningsgrad).toBe(85);
    expect(innstilling.kalkyleSkattProsent).toBe(22);
    expect(innstilling.kalkyleLeiePerM2).toBe(200);
  });
});
