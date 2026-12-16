import { describe, it, expect } from "vitest";
import { createTestDb } from "../tests/helpers/testDb";
import {
  erGyldigTilgjengelighetStatus,
  erGyldigKlokkeslett,
  validerKlStartSlutt,
  settTilgjengelighet,
  hentTilgjengelighetForPeriode,
  tellLedigePerDag,
  slettTilgjengelighet,
  TILGJENGELIGHET_EIER_FEIL,
  TILGJENGELIGHET_STRIPE_FEIL,
  flyttTilgjengelighetKant,
  gjenopprettTilgjengelighet,
} from "./tilgjengelighet";

describe("erGyldigTilgjengelighetStatus", () => {
  it("returnerer true for gyldige statuser", () => {
    expect(erGyldigTilgjengelighetStatus("ledig")).toBe(true);
    expect(erGyldigTilgjengelighetStatus("ikke_ledig")).toBe(true);
  });

  it("returnerer false for ugyldige verdier", () => {
    expect(erGyldigTilgjengelighetStatus("")).toBe(false);
    expect(erGyldigTilgjengelighetStatus("ukjent")).toBe(false);
    expect(erGyldigTilgjengelighetStatus(null)).toBe(false);
    expect(erGyldigTilgjengelighetStatus(undefined)).toBe(false);
  });
});

describe("erGyldigKlokkeslett", () => {
  it("returnerer true for gyldige klokkeslett", () => {
    expect(erGyldigKlokkeslett("00:00")).toBe(true);
    expect(erGyldigKlokkeslett("23:59")).toBe(true);
    expect(erGyldigKlokkeslett("09:30")).toBe(true);
  });

  it("returnerer false for ugyldige klokkeslett", () => {
    expect(erGyldigKlokkeslett("24:00")).toBe(false);
    expect(erGyldigKlokkeslett("9:30")).toBe(false);
    expect(erGyldigKlokkeslett("9:3")).toBe(false);
    expect(erGyldigKlokkeslett("")).toBe(false);
    expect(erGyldigKlokkeslett(null)).toBe(false);
  });
});

describe("validerKlStartSlutt", () => {
  it("returnerer null når begge er udefinert", () => {
    expect(validerKlStartSlutt(undefined, undefined)).toBeNull();
  });

  it("returnerer null for et gyldig par", () => {
    expect(validerKlStartSlutt("09:00", "15:00")).toBeNull();
  });

  it("returnerer en feilmelding når kun fraKl er satt", () => {
    expect(validerKlStartSlutt("09:00", undefined)).toEqual(expect.any(String));
  });

  it("returnerer en feilmelding når kun tilKl er satt", () => {
    expect(validerKlStartSlutt(undefined, "15:00")).toEqual(expect.any(String));
  });

  it("returnerer en feilmelding når fraKl er etter tilKl", () => {
    expect(validerKlStartSlutt("15:00", "09:00")).toEqual(expect.any(String));
  });

  it("returnerer en feilmelding når fraKl og tilKl er like", () => {
    expect(validerKlStartSlutt("09:00", "09:00")).toEqual(expect.any(String));
  });
});

describe("settTilgjengelighet", () => {
  it("oppretter én rad uten gjentaUkerAntall", async () => {
    const prisma = await createTestDb();
    const bruker = await prisma.adminUser.create({ data: { brukernavn: "magnus", passord: "x", navn: "Magnus", rolle: "eier" } });

    const rader = await settTilgjengelighet(prisma, {
      brukerId: bruker.id,
      dato: new Date("2026-11-02T00:00:00.000Z"),
      status: "ledig",
    });

    expect(rader).toHaveLength(1);
    expect(rader[0].brukerId).toBe(bruker.id);
    expect(rader[0].status).toBe("ledig");
    expect(await prisma.tilgjengelighet.count()).toBe(1);
  });

  it("konvergerer til én rad per dag ved gjentatt kall for samme (brukerId, dato)", async () => {
    const prisma = await createTestDb();
    const bruker = await prisma.adminUser.create({ data: { brukernavn: "magnus", passord: "x", navn: "Magnus", rolle: "eier" } });
    const dato = new Date("2026-11-02T00:00:00.000Z");

    await settTilgjengelighet(prisma, { brukerId: bruker.id, dato, status: "ledig" });
    await settTilgjengelighet(prisma, { brukerId: bruker.id, dato, status: "ikke_ledig" });

    const rader = await prisma.tilgjengelighet.findMany({ where: { brukerId: bruker.id } });
    expect(rader).toHaveLength(1);
    expect(rader[0].status).toBe("ikke_ledig");
  });

  it("fjerner tidsrom fra forrige registrering når ny registrering ikke har fraKl/tilKl", async () => {
    const prisma = await createTestDb();
    const bruker = await prisma.adminUser.create({ data: { brukernavn: "magnus", passord: "x", navn: "Magnus", rolle: "eier" } });
    const dato = new Date("2026-11-02T00:00:00.000Z");

    await settTilgjengelighet(prisma, { brukerId: bruker.id, dato, status: "ledig", fraKl: "09:00", tilKl: "15:00" });
    await settTilgjengelighet(prisma, { brukerId: bruker.id, dato, status: "ikke_ledig" });

    const rader = await prisma.tilgjengelighet.findMany({ where: { brukerId: bruker.id } });
    expect(rader).toHaveLength(1);
    expect(rader[0].status).toBe("ikke_ledig");
    expect(rader[0].fraKl).toBeNull();
    expect(rader[0].tilKl).toBeNull();
  });

  it("oppretter 4 rader, én per uke, med samme gjentakelseId", async () => {
    const prisma = await createTestDb();
    const bruker = await prisma.adminUser.create({ data: { brukernavn: "magnus", passord: "x", navn: "Magnus", rolle: "eier" } });

    const rader = await settTilgjengelighet(prisma, {
      brukerId: bruker.id,
      dato: new Date("2026-11-02T00:00:00.000Z"),
      status: "ledig",
      gjentaUkerAntall: 4,
    });

    expect(rader).toHaveLength(4);
    const gjentakelseIder = new Set(rader.map((r) => r.gjentakelseId));
    expect(gjentakelseIder.size).toBe(1);
    expect(rader[0].gjentakelseId).not.toBeNull();
    expect(await prisma.tilgjengelighet.count({ where: { brukerId: bruker.id } })).toBe(4);
  });
});

describe("hentTilgjengelighetForPeriode", () => {
  it("returnerer kun rader innenfor perioden, med brukernavn", async () => {
    const prisma = await createTestDb();
    const bruker1 = await prisma.adminUser.create({ data: { brukernavn: "magnus", passord: "x", navn: "Magnus", rolle: "eier" } });
    const bruker2 = await prisma.adminUser.create({ data: { brukernavn: "oystein", passord: "x", navn: "Øystein", rolle: "eier" } });

    await settTilgjengelighet(prisma, { brukerId: bruker1.id, dato: new Date("2026-11-02T00:00:00.000Z"), status: "ledig" });
    await settTilgjengelighet(prisma, { brukerId: bruker2.id, dato: new Date("2026-11-05T00:00:00.000Z"), status: "ikke_ledig" });
    await settTilgjengelighet(prisma, { brukerId: bruker1.id, dato: new Date("2026-12-01T00:00:00.000Z"), status: "ledig" });

    const rader = await hentTilgjengelighetForPeriode(
      prisma,
      new Date("2026-11-01T00:00:00.000Z"),
      new Date("2026-11-30T00:00:00.000Z")
    );

    expect(rader).toHaveLength(2);
    expect(rader.map((r) => r.brukerNavn).sort()).toEqual(["Magnus", "Øystein"]);
  });
});

describe("tellLedigePerDag", () => {
  it("grupperer etter dato og teller status 'ledig'", () => {
    const rader = [
      { dato: "2026-11-02", status: "ledig" },
      { dato: "2026-11-02", status: "ledig" },
      { dato: "2026-11-02", status: "ikke_ledig" },
      { dato: "2026-11-03", status: "ledig" },
    ];

    expect(tellLedigePerDag(rader)).toEqual({ "2026-11-02": 2, "2026-11-03": 1 });
  });

  it("returnerer tomt objekt for tom liste", () => {
    expect(tellLedigePerDag([])).toEqual({});
  });
});

describe("slettTilgjengelighet", () => {
  it("sletter raden når eieren ber om det", async () => {
    const prisma = await createTestDb();
    const bruker = await prisma.adminUser.create({ data: { brukernavn: "magnus", passord: "x", navn: "Magnus", rolle: "eier" } });
    const [rad] = await settTilgjengelighet(prisma, { brukerId: bruker.id, dato: new Date("2026-11-02T00:00:00.000Z"), status: "ledig" });

    await slettTilgjengelighet(prisma, rad.id, bruker.id);

    const rader = await hentTilgjengelighetForPeriode(
      prisma,
      new Date("2026-11-01T00:00:00.000Z"),
      new Date("2026-11-30T00:00:00.000Z")
    );
    expect(rader).toHaveLength(0);
  });

  it("kaster feil når en annen bruker enn eieren prøver å slette", async () => {
    const prisma = await createTestDb();
    const eier = await prisma.adminUser.create({ data: { brukernavn: "magnus", passord: "x", navn: "Magnus", rolle: "eier" } });
    const annen = await prisma.adminUser.create({ data: { brukernavn: "oystein", passord: "x", navn: "Øystein", rolle: "eier" } });
    const [rad] = await settTilgjengelighet(prisma, { brukerId: eier.id, dato: new Date("2026-11-02T00:00:00.000Z"), status: "ledig" });

    await expect(slettTilgjengelighet(prisma, rad.id, annen.id)).rejects.toThrow(TILGJENGELIGHET_EIER_FEIL);

    expect(await prisma.tilgjengelighet.count()).toBe(1);
  });

  it("kaster feil for en ikke-eksisterende id", async () => {
    const prisma = await createTestDb();
    const bruker = await prisma.adminUser.create({ data: { brukernavn: "magnus", passord: "x", navn: "Magnus", rolle: "eier" } });

    await expect(slettTilgjengelighet(prisma, 999999, bruker.id)).rejects.toThrow(TILGJENGELIGHET_EIER_FEIL);
  });
});

const d = (iso: string) => new Date(`${iso}T00:00:00.000Z`);

// Bruker A har ledig 14.–16. desember (hele dagen). Bruker B har ledig 17. desember.
async function stripeOppsett() {
  const prisma = await createTestDb();
  const a = (await prisma.adminUser.create({ data: { brukernavn: "a", passord: "x", navn: "A", rolle: "eier" } })).id;
  const b = (await prisma.adminUser.create({ data: { brukernavn: "b", passord: "x", navn: "B", rolle: "eier" } })).id;
  for (const dato of ["2026-12-14", "2026-12-15", "2026-12-16"]) {
    await prisma.tilgjengelighet.create({ data: { brukerId: a, dato: d(dato), status: "ledig" } });
  }
  await prisma.tilgjengelighet.create({ data: { brukerId: b, dato: d("2026-12-17"), status: "ledig" } });
  const raderFor = async (brukerId: number) =>
    (await prisma.tilgjengelighet.findMany({ where: { brukerId }, orderBy: { dato: "asc" } })).map((r) => ({
      dato: r.dato.toISOString().slice(0, 10), status: r.status, fraKl: r.fraKl, tilKl: r.tilKl, gjentakelseId: r.gjentakelseId,
    }));
  const datoerFor = async (brukerId: number) => (await raderFor(brukerId)).map((r) => r.dato);
  return { prisma, a, b, raderFor, datoerFor };
}

describe("flyttTilgjengelighetKant", () => {
  it("forlenger slutten med samme status og klokkeslett, og rører ikke andres rader", async () => {
    const { prisma, a, b, datoerFor, raderFor } = await stripeOppsett();
    const r = await flyttTilgjengelighetKant(prisma, { brukerId: a, kant: "slutt", kantDato: d("2026-12-16"), nyDato: d("2026-12-18") });
    expect(r).toEqual({ fra: "2026-12-17", til: "2026-12-18", bilde: [] });
    expect(await datoerFor(a)).toEqual(["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18"]);
    expect((await raderFor(a))[4]).toMatchObject({ status: "ledig", fraKl: null, tilKl: null });
    expect(await datoerFor(b)).toEqual(["2026-12-17"]);
  });

  it("kopierer klokkeslett fra kantdagen", async () => {
    const { prisma, a, raderFor } = await stripeOppsett();
    await prisma.tilgjengelighet.updateMany({ where: { brukerId: a }, data: { fraKl: "16:00", tilKl: "20:00" } });
    await flyttTilgjengelighetKant(prisma, { brukerId: a, kant: "slutt", kantDato: d("2026-12-16"), nyDato: d("2026-12-17") });
    expect((await raderFor(a))[3]).toMatchObject({ dato: "2026-12-17", fraKl: "16:00", tilKl: "20:00" });
  });

  it("forlenger starten bakover", async () => {
    const { prisma, a, datoerFor } = await stripeOppsett();
    const r = await flyttTilgjengelighetKant(prisma, { brukerId: a, kant: "start", kantDato: d("2026-12-14"), nyDato: d("2026-12-12") });
    expect(r).toMatchObject({ fra: "2026-12-12", til: "2026-12-13" });
    expect(await datoerFor(a)).toHaveLength(5);
  });

  it("overskriver egne avvikende dager og husker dem i bildet", async () => {
    const { prisma, a, raderFor } = await stripeOppsett();
    await prisma.tilgjengelighet.create({ data: { brukerId: a, dato: d("2026-12-17"), status: "ikke_ledig", fraKl: "08:00", tilKl: "12:00" } });
    const r = await flyttTilgjengelighetKant(prisma, { brukerId: a, kant: "slutt", kantDato: d("2026-12-16"), nyDato: d("2026-12-17") });
    expect(r!.bilde).toEqual([{ dato: "2026-12-17", status: "ikke_ledig", fraKl: "08:00", tilKl: "12:00", gjentakelseId: null }]);
    expect((await raderFor(a))[3]).toMatchObject({ dato: "2026-12-17", status: "ledig", fraKl: null, tilKl: null });
  });

  it("forkorter ved å fjerne dager, men lar dagen kanten dras til stå", async () => {
    const { prisma, a, datoerFor } = await stripeOppsett();
    const r = await flyttTilgjengelighetKant(prisma, { brukerId: a, kant: "slutt", kantDato: d("2026-12-16"), nyDato: d("2026-12-14") });
    expect(r).toMatchObject({ fra: "2026-12-15", til: "2026-12-16" });
    expect(r!.bilde).toHaveLength(2);
    expect(await datoerFor(a)).toEqual(["2026-12-14"]);
  });

  it("forkorter fra starten", async () => {
    const { prisma, a, datoerFor } = await stripeOppsett();
    const r = await flyttTilgjengelighetKant(prisma, { brukerId: a, kant: "start", kantDato: d("2026-12-14"), nyDato: d("2026-12-15") });
    expect(r).toMatchObject({ fra: "2026-12-14", til: "2026-12-14" });
    expect(await datoerFor(a)).toEqual(["2026-12-15", "2026-12-16"]);
  });

  it("nekter å forkorte forbi stripen og sletter ingenting", async () => {
    const { prisma, a, datoerFor } = await stripeOppsett();
    await expect(
      flyttTilgjengelighetKant(prisma, { brukerId: a, kant: "slutt", kantDato: d("2026-12-16"), nyDato: d("2026-12-10") })
    ).rejects.toThrow(TILGJENGELIGHET_STRIPE_FEIL);
    expect(await datoerFor(a)).toHaveLength(3);
  });

  it("nekter å forkorte over en dag med annen status", async () => {
    const { prisma, a, datoerFor } = await stripeOppsett();
    await prisma.tilgjengelighet.updateMany({ where: { brukerId: a, dato: d("2026-12-15") }, data: { status: "ikke_ledig" } });
    await expect(
      flyttTilgjengelighetKant(prisma, { brukerId: a, kant: "slutt", kantDato: d("2026-12-16"), nyDato: d("2026-12-14") })
    ).rejects.toThrow(TILGJENGELIGHET_STRIPE_FEIL);
    expect(await datoerFor(a)).toHaveLength(3);
  });

  it("nekter når dagen som dras ikke er en kant på stripen", async () => {
    const { prisma, a, datoerFor } = await stripeOppsett();
    // 15. ligger midt i 14.–16. En utdatert eller klippet visning kan tro det er en kant.
    await expect(
      flyttTilgjengelighetKant(prisma, { brukerId: a, kant: "slutt", kantDato: d("2026-12-15"), nyDato: d("2026-12-14") })
    ).rejects.toThrow(TILGJENGELIGHET_STRIPE_FEIL);
    await expect(
      flyttTilgjengelighetKant(prisma, { brukerId: a, kant: "start", kantDato: d("2026-12-15"), nyDato: d("2026-12-16") })
    ).rejects.toThrow(TILGJENGELIGHET_STRIPE_FEIL);
    expect(await datoerFor(a)).toEqual(["2026-12-14", "2026-12-15", "2026-12-16"]);
  });

  it("nekter når kantdagen ikke er brukerens egen", async () => {
    const { prisma, a, b, datoerFor } = await stripeOppsett();
    await expect(
      flyttTilgjengelighetKant(prisma, { brukerId: a, kant: "slutt", kantDato: d("2026-12-17"), nyDato: d("2026-12-18") })
    ).rejects.toThrow(TILGJENGELIGHET_STRIPE_FEIL);
    expect(await datoerFor(b)).toEqual(["2026-12-17"]);
  });

  it("gjør ingenting når kanten ikke flyttes, og avviser mer enn 92 dager", async () => {
    const { prisma, a, datoerFor } = await stripeOppsett();
    expect(await flyttTilgjengelighetKant(prisma, { brukerId: a, kant: "slutt", kantDato: d("2026-12-16"), nyDato: d("2026-12-16") })).toBeNull();
    await expect(
      flyttTilgjengelighetKant(prisma, { brukerId: a, kant: "slutt", kantDato: d("2026-12-16"), nyDato: d("2027-06-01") })
    ).rejects.toThrow("høyst 92 dager");
    expect(await datoerFor(a)).toHaveLength(3);
  });
});

describe("gjenopprettTilgjengelighet", () => {
  it("angrer en forlengelse nøyaktig, også markeringen som ble overskrevet", async () => {
    const { prisma, a, raderFor } = await stripeOppsett();
    await prisma.tilgjengelighet.create({ data: { brukerId: a, dato: d("2026-12-17"), status: "ikke_ledig", fraKl: "08:00", tilKl: "12:00" } });
    const for_ = await raderFor(a);
    const r = await flyttTilgjengelighetKant(prisma, { brukerId: a, kant: "slutt", kantDato: d("2026-12-16"), nyDato: d("2026-12-19") });
    await gjenopprettTilgjengelighet(prisma, { brukerId: a, fra: d(r!.fra), til: d(r!.til), bilde: r!.bilde });
    expect(await raderFor(a)).toEqual(for_);
  });

  it("angrer en forkortelse nøyaktig", async () => {
    const { prisma, a, b, raderFor, datoerFor } = await stripeOppsett();
    const for_ = await raderFor(a);
    const r = await flyttTilgjengelighetKant(prisma, { brukerId: a, kant: "slutt", kantDato: d("2026-12-16"), nyDato: d("2026-12-14") });
    await gjenopprettTilgjengelighet(prisma, { brukerId: a, fra: d(r!.fra), til: d(r!.til), bilde: r!.bilde });
    expect(await raderFor(a)).toEqual(for_);
    expect(await datoerFor(b)).toEqual(["2026-12-17"]);
  });

  it("avviser bilde med dato utenfor perioden, duplikat dato eller ugyldig status, uten å skrive", async () => {
    const { prisma, a, datoerFor } = await stripeOppsett();
    const rad = { dato: "2026-12-17", status: "ledig" as const, fraKl: null, tilKl: null, gjentakelseId: null };
    const grunn = { brukerId: a, fra: d("2026-12-15"), til: d("2026-12-18") };
    await expect(gjenopprettTilgjengelighet(prisma, { ...grunn, bilde: [{ ...rad, dato: "2026-12-25" }] })).rejects.toThrow("Ugyldig angring.");
    await expect(gjenopprettTilgjengelighet(prisma, { ...grunn, bilde: [rad, rad] })).rejects.toThrow("Ugyldig angring.");
    await expect(gjenopprettTilgjengelighet(prisma, { ...grunn, bilde: [{ ...rad, status: "syk" as never }] })).rejects.toThrow("Ugyldig angring.");
    await expect(gjenopprettTilgjengelighet(prisma, { ...grunn, bilde: [{ ...rad, fraKl: "25:00", tilKl: "26:00" }] })).rejects.toThrow("Ugyldig angring.");
    await expect(gjenopprettTilgjengelighet(prisma, { ...grunn, bilde: [{ ...rad, dato: "2026-02-31" }] })).rejects.toThrow("Ugyldig angring.");
    expect(await datoerFor(a)).toEqual(["2026-12-14", "2026-12-15", "2026-12-16"]);
  });
});
