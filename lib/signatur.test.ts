import { describe, it, expect } from "vitest";
import { createTestDb } from "../tests/helpers/testDb";
import {
  TELEFON_FEIL, TITTEL_FEIL, hentSignaturinfo, lagSignatur, medSignatur, normaliserTelefon, normaliserTittel, oppdaterSignatur,
} from "./signatur";

describe("telefonnummer", () => {
  it("gir norske nummer fast form uansett hvordan de skrives", () => {
    for (const raa of ["91234567", "912 34 567", "+47 91234567", "0047 912 34 567", "+47 (912) 34-567"]) {
      expect(normaliserTelefon(raa)).toBe("+47 912 34 567");
    }
    expect(normaliserTelefon("22 33 44 55")).toBe("+47 22 33 44 55");
    expect(normaliserTelefon("  ")).toBeNull();
    expect(normaliserTelefon(null)).toBeNull();
  });

  it("godtar utenlandske nummer med landskode", () => {
    expect(normaliserTelefon("+46 70 123 45 67")).toBe("+46 701234567");
    expect(normaliserTelefon("+4915112345678")).toBe("+4915112345678");
  });

  it("avviser noe som ikke er et telefonnummer", () => {
    for (const raa of ["1234", "912 34 56", "+47 012 34 567", "ring meg", "912345678", "<b>91234567</b>", 91234567]) {
      expect(() => normaliserTelefon(raa)).toThrow(TELEFON_FEIL);
    }
  });
});

describe("rolle", () => {
  it("ryddes, og tom rolle betyr ingen", () => {
    expect(normaliserTittel("  Daglig   leder ")).toBe("Daglig leder");
    expect(normaliserTittel("")).toBeNull();
    expect(() => normaliserTittel("x".repeat(61))).toThrow(TITTEL_FEIL);
    expect(() => normaliserTittel("Leder\nBcc: a@b.no")).toThrow(TITTEL_FEIL);
  });
});

describe("malen", () => {
  it("har navn, rolle og firma, telefon og adresse, og hopper over det som mangler", () => {
    expect(lagSignatur({ navn: "Simen", tittel: "Daglig leder", telefon: "+47 912 34 567" }, "simen@yappucci.no")).toBe(
      "Simen\nDaglig leder | Yappuccino AS\nTlf: +47 912 34 567\nsimen@yappucci.no | yappucci.no"
    );
    expect(lagSignatur({ navn: "Simen", tittel: null, telefon: null }, "post@yappucci.no")).toBe("Simen\nYappuccino AS\npost@yappucci.no | yappucci.no");
    expect(medSignatur("Hei\n\n", "S")).toBe("Hei\n\nS");
    expect(medSignatur("", "S")).toBe("S");
  });

  it("lagres per bruker", async () => {
    const prisma = await createTestDb();
    const bruker = await prisma.adminUser.create({ data: { brukernavn: "simen", passord: "x", navn: "Simen" } });
    await oppdaterSignatur(prisma, bruker.id, { tittel: "Partner", telefon: "91234567" });
    expect(await hentSignaturinfo(prisma, bruker.id)).toEqual({ navn: "Simen", tittel: "Partner", telefon: "+47 912 34 567" });
    await expect(oppdaterSignatur(prisma, bruker.id, { tittel: "Partner", telefon: "123" })).rejects.toThrow(TELEFON_FEIL);
    // Et ugyldig nummer endrer ingenting.
    expect((await hentSignaturinfo(prisma, bruker.id))!.telefon).toBe("+47 912 34 567");
    await oppdaterSignatur(prisma, bruker.id, { tittel: "", telefon: "" });
    expect(await hentSignaturinfo(prisma, bruker.id)).toEqual({ navn: "Simen", tittel: null, telefon: null });
  });
});
