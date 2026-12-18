import { describe, it, expect, vi, beforeEach } from "vitest";
import { createTestDb } from "../../tests/helpers/testDb";
import { mottaEpost, type InnkommendeEpost } from "./mottak";
import { flyttTrad, hentTrad, hentTrader, opprettPostkasse, sikreFelleskasse, tellUlest, UGYLDIG_MAPPE } from "./postkasse";
import {
  fyllInnMessageIder, sendNyEpost, tolkMottakere, Sendefeil, MANGLER_INNHOLD, MANGLER_MOTTAKER, FOR_MANGE_MOTTAKERE,
  type Avsender, type UtgaaendeEpost,
} from "./sending";

function lagAvsender(messageId: string | null = "<ut1@resend.test>") {
  const sendt: UtgaaendeEpost[] = [];
  const idPerNokkel = new Map<string, string>();
  const avsender: Avsender = {
    async send(epost) {
      sendt.push(epost);
      // Som hos tjenesten: samme nøkkel gir samme e-post.
      if (!idPerNokkel.has(epost.idempotensNokkel)) idPerNokkel.set(epost.idempotensNokkel, `re_ut_${idPerNokkel.size + 1}`);
      return { id: idPerNokkel.get(epost.idempotensNokkel)! };
    },
    hentMessageId: vi.fn(async () => messageId),
  };
  return { avsender, sendt };
}

function svar(felter: Partial<InnkommendeEpost> = {}): InnkommendeEpost {
  return {
    resendId: "re_inn_1", fra: "Kari Megler <kari@example.com>", til: ["magnus@yappucci.no"], kopi: [], blindkopi: [], mottattFor: [],
    svarTil: null, emne: "Re: Visning", tekst: "Torsdag passer.", html: null, messageId: "<svar1@example.com>",
    inReplyTo: "<ut1@resend.test>", referanser: "<ut1@resend.test>", autentisering: null,
    tidspunkt: new Date("2026-12-16T12:00:00Z"), vedlegg: [], ...felter,
  };
}

async function oppsett() {
  const prisma = await createTestDb();
  const magnus = await prisma.adminUser.create({ data: { brukernavn: "magnus", passord: "x", navn: "Magnus Nordmo" } });
  const simen = await prisma.adminUser.create({ data: { brukernavn: "simen", passord: "x", navn: "Simen" } });
  await opprettPostkasse(prisma, { adresse: "magnus", navn: "Magnus Nordmo", brukerId: magnus.id });
  await opprettPostkasse(prisma, { adresse: "simen", navn: "Simen", brukerId: simen.id });
  await sikreFelleskasse(prisma);
  const kasse = async (adresse: string) => (await prisma.postkasse.findUniqueOrThrow({ where: { adresse } })).id;
  return { prisma, magnus, simen, magnusKasse: await kasse("magnus"), simenKasse: await kasse("simen"), fellesKasse: await kasse("post") };
}

const ny = (felter: Partial<{ postkasseId: number; til: string; kopi: string; emne: string; tekst: string; nokkel: string }>) => ({
  postkasseId: 0, til: "kari@example.com", kopi: "", emne: "Visning", tekst: "Hei, kan vi se boligen torsdag?", nokkel: "nokkel-1234", ...felter,
});

beforeEach(() => {
  delete process.env.EPOST_DOMENER;
});

describe("mottakere", () => {
  it("tolker komma, semikolon, linjeskift og navn, og fjerner duplikater", () => {
    expect(tolkMottakere("Kari@Example.com, Ola <ola@example.com>;\n kari@example.com ,")).toEqual(["kari@example.com", "ola@example.com"]);
    expect(tolkMottakere("  ")).toEqual([]);
  });

  it("peker på adressen som er feil", () => {
    expect(() => tolkMottakere("kari@example.com, ola")).toThrow("«ola» er ikke en gyldig e-postadresse.");
    expect(() => tolkMottakere("kari@example")).toThrow(Sendefeil);
    expect(() => tolkMottakere("kari @example.com")).toThrow(Sendefeil);
  });
});

describe("ny e-post", () => {
  it("sendes fra brukerens adresse og legges som egen samtale under Sendt, lest", async () => {
    const { prisma, magnus, magnusKasse } = await oppsett();
    const { avsender, sendt } = lagAvsender();
    const naa = new Date("2026-12-16T10:00:00Z");

    const { tradId } = await sendNyEpost(prisma, magnus.id, ny({ postkasseId: magnusKasse, til: "Kari <kari@example.com>", kopi: "ola@example.com, kari@example.com" }), avsender, naa);

    expect(sendt).toEqual([
      expect.objectContaining({ fra: "Magnus Nordmo <magnus@yappucci.no>", til: ["kari@example.com"], kopi: ["ola@example.com"], emne: "Visning", tekst: "Hei, kan vi se boligen torsdag?\n\nMagnus Nordmo\nYappuccino AS\nmagnus@yappucci.no | yappucci.no" }),
    ]);

    const trad = (await hentTrad(prisma, magnus.id, tradId))!;
    expect(trad).toMatchObject({ postkasseId: magnusKasse, mappe: "sendt", ulest: false, emne: "Visning", antall: 1, sisteFra: "Til: kari@example.com", utdrag: "Hei, kan vi se boligen torsdag?" });
    expect(trad.eposter).toEqual([
      expect.objectContaining({ retning: "ut", resendId: "re_ut_1", messageId: "ut1@resend.test", fraAdresse: "magnus@yappucci.no", fraNavn: "Magnus Nordmo", til: '["kari@example.com"]', kopi: '["ola@example.com"]', tidspunkt: naa }),
    ]);
    expect((await hentTrader(prisma, magnus.id, magnusKasse, "sendt", 1)).totalt).toBe(1);
    expect((await hentTrader(prisma, magnus.id, magnusKasse, "innboks", 1)).totalt).toBe(0);
    expect(await tellUlest(prisma, magnus.id)).toBe(0);
  }, 30000);

  it("et svar havner i samme samtale, som flyttes til innboksen som ulest", async () => {
    const { prisma, magnus, magnusKasse } = await oppsett();
    const { tradId } = await sendNyEpost(prisma, magnus.id, ny({ postkasseId: magnusKasse }), lagAvsender().avsender, new Date("2026-12-16T10:00:00Z"));

    await mottaEpost(prisma, svar(), vi.fn());

    const trad = (await hentTrad(prisma, magnus.id, tradId))!;
    expect(trad).toMatchObject({ mappe: "innboks", ulest: true, antall: 2, sisteFra: "Kari Megler" });
    expect(trad.eposter.map((e) => e.retning)).toEqual(["ut", "inn"]);
    expect(await prisma.epostTrad.count()).toBe(1);
  }, 30000);

  it("mangler Message-ID ved sending, hentes den før svaret tas imot", async () => {
    const { prisma, magnus, magnusKasse } = await oppsett();
    const naa = new Date("2026-12-16T10:00:00Z");
    const { tradId } = await sendNyEpost(prisma, magnus.id, ny({ postkasseId: magnusKasse }), lagAvsender(null).avsender, naa);
    expect((await hentTrad(prisma, magnus.id, tradId))!.eposter[0].messageId).toBeNull();

    const hent = vi.fn(async () => "<ut1@resend.test>");
    expect(await fyllInnMessageIder(prisma, hent, naa)).toBe(1);
    expect(hent).toHaveBeenCalledWith("re_ut_1");
    expect(await fyllInnMessageIder(prisma, hent, naa)).toBe(0);

    await mottaEpost(prisma, svar(), vi.fn());
    expect((await hentTrad(prisma, magnus.id, tradId))!.antall).toBe(2);
  }, 30000);

  it("felleskassen sender som selskapet, og test-domenet brukes når det er satt", async () => {
    const { prisma, simen, fellesKasse } = await oppsett();
    process.env.EPOST_DOMENER = "test.yappucci.no, yappucci.no";
    const { avsender, sendt } = lagAvsender();
    await sendNyEpost(prisma, simen.id, ny({ postkasseId: fellesKasse }), avsender);
    expect(sendt[0].fra).toBe("Yappuccino AS <post@test.yappucci.no>");
  }, 30000);

  it("sender ikke fra andres postkasse, og ikke uten mottaker eller innhold", async () => {
    const { prisma, magnus, magnusKasse, simenKasse } = await oppsett();
    const { avsender, sendt } = lagAvsender();

    await expect(sendNyEpost(prisma, magnus.id, ny({ postkasseId: simenKasse }), avsender)).rejects.toThrow("Fant ikke postkassen.");
    await expect(sendNyEpost(prisma, magnus.id, ny({ postkasseId: magnusKasse, til: " " }), avsender)).rejects.toThrow(MANGLER_MOTTAKER);
    await expect(sendNyEpost(prisma, magnus.id, ny({ postkasseId: magnusKasse, til: "ikke-en-adresse" }), avsender)).rejects.toThrow(Sendefeil);
    await expect(sendNyEpost(prisma, magnus.id, ny({ postkasseId: magnusKasse, emne: " ", tekst: " \n" }), avsender)).rejects.toThrow(MANGLER_INNHOLD);
    const mange = Array.from({ length: 51 }, (_, i) => `m${i}@example.com`).join(",");
    await expect(sendNyEpost(prisma, magnus.id, ny({ postkasseId: magnusKasse, til: mange }), avsender)).rejects.toThrow(FOR_MANGE_MOTTAKERE);

    expect(sendt).toEqual([]);
    expect(await prisma.epost.count()).toBe(0);
  }, 30000);

  it("uten emne sendes e-posten som «(uten emne)»", async () => {
    const { prisma, magnus, magnusKasse } = await oppsett();
    const { avsender, sendt } = lagAvsender();
    await sendNyEpost(prisma, magnus.id, ny({ postkasseId: magnusKasse, emne: "" }), avsender);
    expect(sendt[0].emne).toBe("(uten emne)");
  }, 30000);

  it("samme skjema sendt to ganger gir én e-post og én samtale", async () => {
    const { prisma, magnus, magnusKasse } = await oppsett();
    const { avsender } = lagAvsender();
    const forste = await sendNyEpost(prisma, magnus.id, ny({ postkasseId: magnusKasse }), avsender);
    const andre = await sendNyEpost(prisma, magnus.id, ny({ postkasseId: magnusKasse }), avsender);
    expect(andre.tradId).toBe(forste.tradId);
    expect(await prisma.epost.count()).toBe(1);
    expect(await prisma.epostTrad.count()).toBe(1);
  }, 30000);

  it("feiler sendingen, lagres ingenting", async () => {
    const { prisma, magnus, magnusKasse } = await oppsett();
    const avsender: Avsender = { send: async () => { throw new Sendefeil("E-posten ble ikke sendt."); }, hentMessageId: async () => null };
    await expect(sendNyEpost(prisma, magnus.id, ny({ postkasseId: magnusKasse }), avsender)).rejects.toThrow("E-posten ble ikke sendt.");
    expect(await prisma.epostTrad.count()).toBe(0);
  }, 30000);

  it("ingenting kan flyttes til Sendt for hånd", async () => {
    const { prisma, magnus, magnusKasse } = await oppsett();
    const { tradId } = await sendNyEpost(prisma, magnus.id, ny({ postkasseId: magnusKasse }), lagAvsender().avsender);
    await flyttTrad(prisma, magnus.id, tradId, "arkiv");
    await expect(flyttTrad(prisma, magnus.id, tradId, "sendt")).rejects.toThrow(UGYLDIG_MAPPE);
  }, 30000);
});

describe("signatur", () => {
  it("legges under meldingen etter malen, med rolle, telefon og adressen det sendes fra", async () => {
    const { prisma, magnus, fellesKasse } = await oppsett();
    await prisma.adminUser.update({ where: { id: magnus.id }, data: { signaturTittel: "Prosjektleder", signaturTelefon: "+47 912 34 567" } });
    const { avsender, sendt } = lagAvsender();
    const { tradId } = await sendNyEpost(prisma, magnus.id, ny({ postkasseId: fellesKasse, tekst: "Hei Kari,\n\nSe vedlagt.\n\n" }), avsender);
    const forventet = "Hei Kari,\n\nSe vedlagt.\n\nMagnus Nordmo\nProsjektleder | Yappuccino AS\nTlf: +47 912 34 567\npost@yappucci.no | yappucci.no";
    expect(sendt[0].tekst).toBe(forventet);
    // Det som lagres under Sendt, er det mottakeren fikk.
    expect((await hentTrad(prisma, magnus.id, tradId))!.eposter[0].tekst).toBe(forventet);
  }, 30000);

  it("kan droppes for en enkelt e-post", async () => {
    const { prisma, magnus, magnusKasse } = await oppsett();
    const { avsender, sendt } = lagAvsender();
    await sendNyEpost(prisma, magnus.id, { ...ny({ postkasseId: magnusKasse }), medSignatur: false }, avsender);
    expect(sendt[0].tekst).toBe("Hei, kan vi se boligen torsdag?");
  }, 30000);
});
