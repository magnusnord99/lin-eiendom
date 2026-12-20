import { describe, it, expect, vi, beforeEach } from "vitest";
import { createTestDb } from "../../tests/helpers/testDb";
import { mottaEpost, type InnkommendeEpost, type LagreVedlegg } from "./mottak";
import { flyttTrad, hentListe, hentNaboer, hentTrad, opprettPostkasse, sikreFelleskasse } from "./postkasse";
import { Sendefeil, type Avsender, type UtgaaendeEpost } from "./sending";
import {
  foreslaaMottakere, lagSitat, lagVideresending, sendSvar, svarEmne, videresendEmne, VEDLEGG_FOR_STORE, VEDLEGG_MANGLER,
} from "./svar";

function lagAvsender() {
  const sendt: UtgaaendeEpost[] = [];
  const avsender: Avsender = {
    async send(epost) {
      sendt.push(epost);
      return { id: `re_ut_${sendt.length}` };
    },
    hentMessageId: vi.fn(async (id: string) => `<${id}@resend.test>`),
  };
  return { avsender, sendt };
}

function innkommende(felter: Partial<InnkommendeEpost> = {}): InnkommendeEpost {
  return {
    resendId: "re_inn_1", fra: "Kari Megler <kari@example.com>", til: ["magnus@yappucci.no", "ola@example.com"], kopi: ["post@yappucci.no", "per@example.com"],
    blindkopi: [], mottattFor: ["magnus@yappucci.no"], svarTil: null, emne: "Visning", tekst: "Hei!\n\nPasser torsdag?\n", html: null,
    messageId: "<inn1@example.com>", inReplyTo: null, referanser: "<eldre@example.com>", autentisering: null,
    tidspunkt: new Date("2026-12-16T09:30:00Z"), vedlegg: [], ...felter,
  };
}

async function oppsett(felter: Partial<InnkommendeEpost> = {}, lagre: LagreVedlegg = vi.fn(async () => "epost/fil.pdf")) {
  const prisma = await createTestDb();
  const magnus = await prisma.adminUser.create({ data: { brukernavn: "magnus", passord: "x", navn: "Magnus Nordmo" } });
  const simen = await prisma.adminUser.create({ data: { brukernavn: "simen", passord: "x", navn: "Simen" } });
  await opprettPostkasse(prisma, { adresse: "magnus", navn: "Magnus Nordmo", brukerId: magnus.id });
  await opprettPostkasse(prisma, { adresse: "simen", navn: "Simen", brukerId: simen.id });
  await sikreFelleskasse(prisma);
  await mottaEpost(prisma, innkommende(felter), lagre);
  const epost = await prisma.epost.findFirstOrThrow({ include: { trad: true } });
  return { prisma, magnus, simen, epost };
}

const svar = (epostId: number, felter: Record<string, unknown> = {}) => ({
  epostId, type: "svar" as const, til: "kari@example.com", kopi: "", emne: "", tekst: "Torsdag passer fint.", nokkel: "nokkel-1234", medSignatur: false, ...felter,
});
const ingenFiler = vi.fn(async () => Buffer.from(""));

beforeEach(() => {
  delete process.env.EPOST_DOMENER;
});

describe("emne og sitat", () => {
  it("setter Re: og Fwd: bare én gang", () => {
    expect(svarEmne("Visning")).toBe("Re: Visning");
    expect(svarEmne("SV: Visning")).toBe("SV: Visning");
    expect(svarEmne("re:Visning")).toBe("re:Visning");
    expect(videresendEmne("Visning")).toBe("Fwd: Visning");
    expect(videresendEmne("VS: Visning")).toBe("VS: Visning");
  });

  it("siterer originalen linje for linje, også når den bare kom som HTML", () => {
    const o = { fraNavn: "Kari", fraAdresse: "kari@example.com", til: '["a@b.no"]', kopi: "[]", svarTil: null, emne: "Visning", tidspunkt: new Date("2026-12-16T09:30:00Z"), retning: "inn" };
    expect(lagSitat({ ...o, tekst: "Hei!\n\nPasser torsdag?", html: null })).toBe("16. desember 2026 kl. 10:30 skrev Kari <kari@example.com>:\n> Hei!\n>\n> Passer torsdag?");
    expect(lagSitat({ ...o, tekst: null, html: "<p>Hei <b>du</b></p>" })).toContain("> Hei  du");
    expect(lagVideresending({ ...o, tekst: "Hei!", html: null })).toBe(
      "---------- Videresendt e-post ----------\nFra: Kari <kari@example.com>\nDato: 16. desember 2026 kl. 10:30\nEmne: Visning\nTil: a@b.no\n\nHei!"
    );
  });
});

describe("mottakere", () => {
  const o = {
    fraNavn: "Kari", fraAdresse: "kari@example.com", til: JSON.stringify(["magnus@yappucci.no", "Ola@example.com"]),
    kopi: JSON.stringify(["post@yappucci.no", "per@example.com", "kari@example.com"]), svarTil: null, emne: "", tekst: "", html: null, tidspunkt: new Date(), retning: "inn",
  };
  it("svar går til avsenderen, svar alle til alle unntatt våre egne adresser", () => {
    expect(foreslaaMottakere(o, "svar")).toEqual({ til: ["kari@example.com"], kopi: [] });
    expect(foreslaaMottakere(o, "svarAlle")).toEqual({ til: ["kari@example.com", "ola@example.com"], kopi: ["per@example.com"] });
    expect(foreslaaMottakere(o, "videresend")).toEqual({ til: [], kopi: [] });
  });
  it("bruker Svar til når den er satt, og svarer mottakerne på noe vi selv sendte", () => {
    expect(foreslaaMottakere({ ...o, svarTil: "booking@example.com" }, "svar").til).toEqual(["booking@example.com"]);
    expect(foreslaaMottakere({ ...o, retning: "ut", til: JSON.stringify(["kari@example.com"]) }, "svar").til).toEqual(["kari@example.com"]);
  });
});

describe("svar", () => {
  it("sendes fra postkassen e-posten kom til, med tråd-topptekster og sitat, og legges i samme samtale", async () => {
    const { prisma, magnus, epost } = await oppsett();
    const { avsender, sendt } = lagAvsender();
    const naa = new Date("2026-12-16T11:00:00Z");
    const { tradId } = await sendSvar(prisma, magnus.id, svar(epost.id), avsender, ingenFiler, naa);

    expect(tradId).toBe(epost.tradId);
    expect(sendt[0]).toMatchObject({
      fra: "Magnus Nordmo <magnus@yappucci.no>",
      til: ["kari@example.com"],
      emne: "Re: Visning",
      headers: { "In-Reply-To": "<inn1@example.com>", References: "<eldre@example.com> <inn1@example.com>" },
    });
    expect(sendt[0].tekst).toBe("Torsdag passer fint.\n\n16. desember 2026 kl. 10:30 skrev Kari Megler <kari@example.com>:\n> Hei!\n>\n> Passer torsdag?");

    const trad = (await hentTrad(prisma, magnus.id, tradId))!;
    expect(trad).toMatchObject({ mappe: "innboks", antall: 2, ulest: false, utdrag: "Torsdag passer fint.", sistAktivitet: naa, sisteFra: "Kari Megler" });
    expect(trad.eposter.map((e) => [e.retning, e.inReplyTo, e.messageId])).toEqual([
      ["inn", null, "inn1@example.com"],
      ["ut", "inn1@example.com", "re_ut_1@resend.test"],
    ]);
  }, 30000);

  it("et nytt svar fra Kari på vårt svar havner i samme samtale", async () => {
    const { prisma, magnus, epost } = await oppsett();
    const { avsender } = lagAvsender();
    await sendSvar(prisma, magnus.id, svar(epost.id), avsender, ingenFiler);
    await mottaEpost(prisma, innkommende({ resendId: "re_inn_2", messageId: "<inn2@example.com>", inReplyTo: "<re_ut_1@resend.test>", referanser: null, tidspunkt: new Date("2026-12-16T12:00:00Z") }), vi.fn());
    expect((await hentTrad(prisma, magnus.id, epost.tradId))!.antall).toBe(3);
  }, 30000);

  it("svar alle tar med de andre, og signatur og sitat kan droppes", async () => {
    const { prisma, magnus, epost } = await oppsett();
    await prisma.adminUser.update({ where: { id: magnus.id }, data: { signaturTittel: "Partner" } });
    const { avsender, sendt } = lagAvsender();
    await sendSvar(prisma, magnus.id, svar(epost.id, { type: "svarAlle", til: "kari@example.com, ola@example.com", kopi: "per@example.com", medSignatur: true, medOriginal: false }), avsender, ingenFiler);
    expect(sendt[0]).toMatchObject({ til: ["kari@example.com", "ola@example.com"], kopi: ["per@example.com"] });
    expect(sendt[0].tekst).toBe("Torsdag passer fint.\n\nMagnus Nordmo\nPartner | Yappuccino AS\nmagnus@yappucci.no | yappucci.no");
  }, 30000);

  it("andre brukere kan ikke svare på e-post i en annens postkasse", async () => {
    const { prisma, simen, epost } = await oppsett();
    const { avsender, sendt } = lagAvsender();
    await expect(sendSvar(prisma, simen.id, svar(epost.id), avsender, ingenFiler)).rejects.toThrow(Sendefeil);
    expect(sendt).toHaveLength(0);
  }, 30000);

  it("et dobbeltklikk gir én e-post og én rad", async () => {
    const { prisma, magnus, epost } = await oppsett();
    const ids = new Map<string, string>();
    const sendt: UtgaaendeEpost[] = [];
    const avsender: Avsender = {
      async send(e) {
        sendt.push(e);
        if (!ids.has(e.idempotensNokkel)) ids.set(e.idempotensNokkel, `re_ut_${ids.size + 1}`);
        return { id: ids.get(e.idempotensNokkel)! };
      },
      hentMessageId: vi.fn(async () => null),
    };
    const [a, b] = await Promise.all([
      sendSvar(prisma, magnus.id, svar(epost.id), avsender, ingenFiler),
      sendSvar(prisma, magnus.id, svar(epost.id), avsender, ingenFiler),
    ]);
    expect(a.tradId).toBe(b.tradId);
    expect(new Set(sendt.map((s) => s.idempotensNokkel)).size).toBe(1);
    expect(await prisma.epost.count({ where: { retning: "ut" } })).toBe(1);
  }, 30000);
});

describe("videresending", () => {
  const medVedlegg = {
    vedlegg: [
      { id: "v1", filnavn: "Salgsoppgave.pdf", mimeType: "application/pdf", storrelse: 1200, contentId: null, innebygd: false },
      { id: "v2", filnavn: "logo.png", mimeType: "image/png", storrelse: 50, contentId: "logo", innebygd: true },
    ],
  };

  it("lager en ny samtale under Sendt med originalen og vedleggene, uten tråd-topptekster", async () => {
    const { prisma, magnus, epost } = await oppsett(medVedlegg);
    const { avsender, sendt } = lagAvsender();
    const les = vi.fn(async () => Buffer.from("PDF-innhold"));
    const { tradId } = await sendSvar(prisma, magnus.id, svar(epost.id, { type: "videresend", til: "bank@example.com", tekst: "Se under." }), avsender, les);

    expect(tradId).not.toBe(epost.tradId);
    expect(sendt[0]).toMatchObject({ til: ["bank@example.com"], emne: "Fwd: Visning", headers: undefined });
    expect(sendt[0].tekst).toMatch(/^Se under\.\n\n---------- Videresendt e-post ----------\nFra: Kari Megler <kari@example.com>/);
    // Bare vanlige vedlegg, ikke bilder som er bakt inn i e-posten.
    expect(sendt[0].vedlegg).toEqual([{ filnavn: "Salgsoppgave.pdf", mimeType: "application/pdf", innhold: Buffer.from("PDF-innhold") }]);
    expect(les).toHaveBeenCalledWith("epost/fil.pdf");

    const trad = (await hentTrad(prisma, magnus.id, tradId))!;
    expect(trad).toMatchObject({ mappe: "sendt", harVedlegg: true, emne: "Fwd: Visning" });
    expect(trad.eposter[0].vedlegg.map((v) => [v.filnavn, v.blobPathname])).toEqual([["Salgsoppgave.pdf", "epost/fil.pdf"]]);
    // Originalen er urørt.
    expect((await hentTrad(prisma, magnus.id, epost.tradId))!.antall).toBe(1);
  }, 30000);

  it("stopper når et vedlegg mangler eller vedleggene er for store", async () => {
    const mangler = await oppsett(medVedlegg, vi.fn(async () => null));
    const { avsender, sendt } = lagAvsender();
    await expect(sendSvar(mangler.prisma, mangler.magnus.id, svar(mangler.epost.id, { type: "videresend", til: "a@b.no" }), avsender, ingenFiler)).rejects.toThrow(VEDLEGG_MANGLER);

    const stor = await oppsett({ vedlegg: [{ ...medVedlegg.vedlegg[0], storrelse: 30_000_000 }] });
    await expect(sendSvar(stor.prisma, stor.magnus.id, svar(stor.epost.id, { type: "videresend", til: "a@b.no" }), avsender, ingenFiler)).rejects.toThrow(VEDLEGG_FOR_STORE);
    expect(sendt).toHaveLength(0);
  }, 30000);
});

describe("søk og naboer", () => {
  it("søker i hele postkassen uansett mappe og store eller små bokstaver, også æøå", async () => {
    const { prisma, magnus, epost } = await oppsett({ emne: "Ørsta-tomten" });
    await mottaEpost(prisma, innkommende({ resendId: "re_inn_2", messageId: "<b@x>", referanser: null, emne: "Faktura", fra: "Bank <bank@example.com>", tekst: "Beløp: 4 000" }), vi.fn());
    const kasse = epost.postkasseId;
    await flyttTrad(prisma, magnus.id, epost.tradId, "arkiv");

    const sok = async (ord: string) => (await hentListe(prisma, magnus.id, { postkasseId: kasse, mappe: "innboks", sok: ord, antall: 50 })).trader.map((t) => t.emne);
    expect(await sok("ørsta")).toEqual(["Ørsta-tomten"]);
    expect(await sok("BANK")).toEqual(["Faktura"]);
    expect(await sok("beløp")).toEqual(["Faktura"]);
    expect(await sok("finnes ikke")).toEqual([]);
    expect((await hentListe(prisma, magnus.id, { postkasseId: kasse, mappe: "innboks", sok: "", antall: 50 })).trader.map((t) => t.emne)).toEqual(["Faktura"]);
  }, 30000);

  it("finner samtalen over og under i samme mappe", async () => {
    const { prisma, magnus } = await oppsett();
    for (let i = 2; i <= 3; i++) {
      await mottaEpost(prisma, innkommende({ resendId: `re_inn_${i}`, messageId: `<m${i}@x>`, referanser: null, emne: `E${i}`, tidspunkt: new Date(`2026-12-1${6 + i}T09:00:00Z`) }), vi.fn());
    }
    const trader = await prisma.epostTrad.findMany({ orderBy: { sistAktivitet: "desc" } });
    expect(trader.map((t) => t.emne)).toEqual(["E3", "E2", "Visning"]);
    expect(await hentNaboer(prisma, magnus.id, trader[1])).toEqual({ nyere: trader[0].id, eldre: trader[2].id });
    expect(await hentNaboer(prisma, magnus.id, trader[0])).toEqual({ nyere: null, eldre: trader[1].id });
  }, 30000);
});
