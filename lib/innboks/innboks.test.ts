import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createTestDb } from "../../tests/helpers/testDb";
import { lokalDel, tolkAdresse } from "./adresse";
import { finnHeader, htmlTilTekst, lagUtdrag, normaliserMessageId, tolkReferanser } from "./tekst";
import { mottaEpost, type InnkommendeEpost } from "./mottak";
import {
  flyttTrad, foreslaaAdresse, harEgenPostkasse, opprettEgenPostkasse, sikreFelleskasse, hentPostkasser, hentTrad, hentTrader, hentVedlegg, hentVedleggPaaNytt, opprettPostkasse, settUlest, tellUlest,
  POSTKASSE_BRUKER_HAR, POSTKASSE_OPPTATT, POSTKASSE_RESERVERT, POSTKASSE_UGYLDIG_ADRESSE, TRAD_FEIL,
} from "./postkasse";
import { byggEpostDokument, harEksterneBilder } from "./visning";

function epost(felter: Partial<InnkommendeEpost> = {}): InnkommendeEpost {
  return {
    resendId: "re_1",
    fra: "Kari Nordmann <kari@example.com>",
    til: ["magnus@yappucci.no"],
    kopi: [],
    blindkopi: [],
    mottattFor: [],
    svarTil: null,
    emne: "Tilbud på bad",
    tekst: "Hei, her er tilbudet.",
    html: null,
    messageId: "<m1@example.com>",
    inReplyTo: null,
    referanser: null,
    autentisering: null,
    tidspunkt: new Date("2026-12-10T10:00:00Z"),
    vedlegg: [],
    ...felter,
  };
}

const ingenVedlegg = vi.fn().mockResolvedValue(null);

async function oppsett() {
  const prisma = await createTestDb();
  const magnus = await prisma.adminUser.create({ data: { brukernavn: "magnus", passord: "x", navn: "Magnus" } });
  const simen = await prisma.adminUser.create({ data: { brukernavn: "simen", passord: "x", navn: "Simen" } });
  await opprettPostkasse(prisma, { adresse: "magnus", navn: "Magnus", brukerId: magnus.id });
  await opprettPostkasse(prisma, { adresse: "simen", navn: "Simen", brukerId: simen.id });
  return { prisma, magnus, simen };
}

beforeEach(() => {
  delete process.env.EPOST_DOMENER;
  ingenVedlegg.mockClear();
});
afterEach(() => vi.restoreAllMocks());

describe("adresser og tekst", () => {
  it("tolker navn og adresse", () => {
    expect(tolkAdresse('"Nordmann, Kari" <Kari@Example.com>')).toEqual({ navn: "Nordmann, Kari", adresse: "kari@example.com" });
    expect(tolkAdresse("Kari <kari@example.com>")).toEqual({ navn: "Kari", adresse: "kari@example.com" });
    expect(tolkAdresse(" kari@example.com ")).toEqual({ navn: null, adresse: "kari@example.com" });
  });

  it("finner lokal del bare for egne domener", () => {
    expect(lokalDel("Magnus <Magnus+tilbud@yappucci.no>")).toBe("magnus");
    expect(lokalDel("magnus@gmail.com")).toBeNull();
    expect(lokalDel("magnus@evil-yappucci.no")).toBeNull();
    process.env.EPOST_DOMENER = "test.yappucci.no, yappucci.no";
    expect(lokalDel("oskar@test.yappucci.no")).toBe("oskar");
  });

  it("lager utdrag og tolker topptekster", () => {
    expect(htmlTilTekst("<style>p{}</style><p>Hei &amp; h&#229;</p>").trim()).toBe("Hei & hå");
    expect(lagUtdrag(null, "<p>Hei</p>\n<p>der</p>")).toBe("Hei der");
    expect(lagUtdrag("a".repeat(300), null)).toHaveLength(140);
    expect(normaliserMessageId(" <a@b> ")).toBe("a@b");
    expect(tolkReferanser("<a@b>\n <c@d>")).toEqual(["a@b", "c@d"]);
    expect(finnHeader({ "In-Reply-To": "<a@b>" }, "in-reply-to")).toBe("<a@b>");
  });
});

describe("mottaEpost", () => {
  it("legger e-posten i mottakerens postkasse som en ulest samtale", async () => {
    const { prisma, magnus, simen } = await oppsett();
    expect(await mottaEpost(prisma, epost(), ingenVedlegg)).toEqual({ lagret: 1 });

    const [kasse] = (await hentPostkasser(prisma, magnus.id)).filter((p) => p.personlig);
    expect(kasse.ulest).toBe(1);
    const { trader } = await hentTrader(prisma, magnus.id, kasse.id, "innboks", 1);
    expect(trader).toHaveLength(1);
    expect(trader[0]).toMatchObject({ emne: "Tilbud på bad", sisteFra: "Kari Nordmann", utdrag: "Hei, her er tilbudet.", antall: 1, ulest: true });

    expect(await tellUlest(prisma, magnus.id)).toBe(1);
    expect(await tellUlest(prisma, simen.id)).toBe(0);
  });

  it("lagrer ikke samme e-post to ganger", async () => {
    const { prisma } = await oppsett();
    await mottaEpost(prisma, epost(), ingenVedlegg);
    expect(await mottaEpost(prisma, epost(), ingenVedlegg)).toEqual({ lagret: 0 });
    expect(await prisma.epost.count()).toBe(1);
  });

  it("legger et svar i samme samtale og henter den fram fra arkivet", async () => {
    const { prisma, magnus } = await oppsett();
    await mottaEpost(prisma, epost(), ingenVedlegg);
    const trad = await prisma.epostTrad.findFirstOrThrow();
    await flyttTrad(prisma, magnus.id, trad.id, "arkiv");
    await settUlest(prisma, magnus.id, trad.id, false);

    await mottaEpost(
      prisma,
      epost({ resendId: "re_2", messageId: "<m2@example.com>", referanser: "<m0@example.com> <m1@example.com>", emne: "SV: Tilbud på bad", tekst: "Glemte vedlegget.", tidspunkt: new Date("2026-12-10T11:00:00Z") }),
      ingenVedlegg
    );

    expect(await prisma.epostTrad.count()).toBe(1);
    const etter = await prisma.epostTrad.findFirstOrThrow();
    expect(etter).toMatchObject({ mappe: "innboks", ulest: true, antall: 2, utdrag: "Glemte vedlegget.", emne: "Tilbud på bad" });
  });

  it("lar en samtale i spam bli i spam, og tråder ikke på tvers av postkasser", async () => {
    const { prisma, magnus } = await oppsett();
    await mottaEpost(prisma, epost(), ingenVedlegg);
    const trad = await prisma.epostTrad.findFirstOrThrow();
    await flyttTrad(prisma, magnus.id, trad.id, "spam");

    await mottaEpost(prisma, epost({ resendId: "re_2", messageId: "<m2@example.com>", inReplyTo: "<m1@example.com>" }), ingenVedlegg);
    expect((await prisma.epostTrad.findUniqueOrThrow({ where: { id: trad.id } })).mappe).toBe("spam");

    await mottaEpost(prisma, epost({ resendId: "re_3", messageId: "<m3@example.com>", inReplyTo: "<m1@example.com>", til: ["simen@yappucci.no"] }), ingenVedlegg);
    expect(await prisma.epostTrad.count()).toBe(2);
  });

  it("leverer til flere postkasser, og ukjente adresser til felleskassen", async () => {
    const { prisma, magnus, simen } = await oppsett();
    await mottaEpost(prisma, epost({ til: ["magnus@yappucci.no", "andre@gmail.com"], kopi: ["Simen <simen@yappucci.no>"] }), ingenVedlegg);
    expect(await prisma.epost.count()).toBe(2);
    expect(await prisma.postkasse.count()).toBe(2);

    await mottaEpost(prisma, epost({ resendId: "re_2", til: ["faktura@yappucci.no"] }), ingenVedlegg);
    const felles = await prisma.postkasse.findUniqueOrThrow({ where: { adresse: "post" } });
    expect(felles.brukerId).toBeNull();
    // Felleskassen vises for alle.
    expect((await hentPostkasser(prisma, magnus.id)).map((p) => p.adresse)).toEqual(["magnus", "post"]);
    expect((await hentPostkasser(prisma, simen.id)).map((p) => p.adresse)).toEqual(["simen", "post"]);
  });

  it("bruker leveringsadressen når den er oppgitt, for eksempel ved blindkopi", async () => {
    const { prisma } = await oppsett();
    await mottaEpost(prisma, epost({ til: ["noen@example.com"], mottattFor: ["simen@yappucci.no"] }), ingenVedlegg);
    const lagret = await prisma.epost.findFirstOrThrow({ include: { postkasse: true } });
    expect(lagret.postkasse.adresse).toBe("simen");
  });

  it("tar imot e-posten selv om et vedlegg ikke lar seg lagre, og kan hente det senere", async () => {
    const { prisma, magnus, simen } = await oppsett();
    vi.spyOn(console, "error").mockImplementation(() => {});
    const vedlegg = [
      { id: "v1", filnavn: "tilbud.pdf", mimeType: "application/pdf", storrelse: 1200, contentId: null, innebygd: false },
      { id: "v2", filnavn: "logo.png", mimeType: "image/png", storrelse: 300, contentId: "logo", innebygd: true },
    ];
    const lagre = vi.fn().mockRejectedValueOnce(new Error("lager nede")).mockResolvedValueOnce("epost/re_1/v2-logo.png");
    await mottaEpost(prisma, epost({ vedlegg }), lagre);

    const trad = await prisma.epostTrad.findFirstOrThrow();
    expect(trad.harVedlegg).toBe(true);
    const lagret = await prisma.epostVedlegg.findMany({ orderBy: { id: "asc" } });
    expect(lagret.map((v) => v.blobPathname)).toEqual([null, "epost/re_1/v2-logo.png"]);

    // En annen bruker når ikke vedlegget.
    expect(await hentVedlegg(prisma, simen.id, lagret[0].id)).toBeNull();
    await expect(hentVedleggPaaNytt(prisma, simen.id, lagret[0].id, lagre)).rejects.toThrow(TRAD_FEIL);

    const paaNytt = vi.fn().mockResolvedValue("epost/re_1/v1-tilbud.pdf");
    expect(await hentVedleggPaaNytt(prisma, magnus.id, lagret[0].id, paaNytt)).toBe(true);
    expect(paaNytt).toHaveBeenCalledWith({ resendId: "re_1" }, expect.objectContaining({ id: "v1", filnavn: "tilbud.pdf" }));
    expect((await hentVedlegg(prisma, magnus.id, lagret[0].id))?.blobPathname).toBe("epost/re_1/v1-tilbud.pdf");
  });
});

describe("tilgang", () => {
  it("slipper ingen inn i en annens personlige postkasse", async () => {
    const { prisma, magnus, simen } = await oppsett();
    await mottaEpost(prisma, epost(), ingenVedlegg);
    const trad = await prisma.epostTrad.findFirstOrThrow();

    expect(await hentTrad(prisma, magnus.id, trad.id)).not.toBeNull();
    expect(await hentTrad(prisma, simen.id, trad.id)).toBeNull();
    expect((await hentTrader(prisma, simen.id, trad.postkasseId, "innboks", 1)).trader).toEqual([]);
    await expect(flyttTrad(prisma, simen.id, trad.id, "papirkurv")).rejects.toThrow(TRAD_FEIL);
    await expect(settUlest(prisma, simen.id, trad.id, false)).rejects.toThrow(TRAD_FEIL);
    expect((await prisma.epostTrad.findUniqueOrThrow({ where: { id: trad.id } })).mappe).toBe("innboks");
  });

  it("validerer nye postkasser", async () => {
    const { prisma, magnus } = await oppsett();
    await expect(opprettPostkasse(prisma, { adresse: "Stor Adresse", navn: "X", brukerId: null })).rejects.toThrow(POSTKASSE_UGYLDIG_ADRESSE);
    await expect(opprettPostkasse(prisma, { adresse: "magnus", navn: "X", brukerId: null })).rejects.toThrow(POSTKASSE_OPPTATT);
    await expect(opprettPostkasse(prisma, { adresse: "magnus2", navn: "X", brukerId: magnus.id })).rejects.toThrow(POSTKASSE_BRUKER_HAR);
    await opprettPostkasse(prisma, { adresse: " Post ", navn: "Felles", brukerId: null });
    expect(await prisma.postkasse.count()).toBe(3);
  });
});

describe("egen postkasse", () => {
  it("foreslår adresse ut fra fornavnet", () => {
    expect(foreslaaAdresse("Øystein Hansen")).toBe("oystein");
    expect(foreslaaAdresse(" Kåre-Åge ")).toBe("kareage");
    expect(foreslaaAdresse("Renée")).toBe("renee");
    expect(foreslaaAdresse("")).toBe("");
  });

  it("lar brukeren opprette sin egen postkasse, én gang, og ikke på reserverte adresser", async () => {
    const { prisma } = await oppsett();
    const oskar = await prisma.adminUser.create({ data: { brukernavn: "oskar", passord: "x", navn: "Oskar" } });
    await sikreFelleskasse(prisma);
    await sikreFelleskasse(prisma);
    expect(await prisma.postkasse.count({ where: { adresse: "post" } })).toBe(1);

    expect(await harEgenPostkasse(prisma, oskar.id)).toBe(false);
    await expect(opprettEgenPostkasse(prisma, oskar.id, "post")).rejects.toThrow(POSTKASSE_RESERVERT);
    await expect(opprettEgenPostkasse(prisma, oskar.id, "Postmaster")).rejects.toThrow(POSTKASSE_RESERVERT);
    await expect(opprettEgenPostkasse(prisma, oskar.id, "magnus")).rejects.toThrow(POSTKASSE_OPPTATT);

    await opprettEgenPostkasse(prisma, oskar.id, " Oskar ");
    expect(await harEgenPostkasse(prisma, oskar.id)).toBe(true);
    expect((await hentPostkasser(prisma, oskar.id)).map((p) => [p.adresse, p.navn, p.personlig])).toEqual([
      ["oskar", "Oskar", true],
      ["post", "Felles", false],
    ]);
    await expect(opprettEgenPostkasse(prisma, oskar.id, "oskar2")).rejects.toThrow(POSTKASSE_BRUKER_HAR);
  });

  it("henter e-post som kom til adressen før postkassen fantes, ut av felleskassen", async () => {
    const { prisma, magnus } = await oppsett();
    const oskar = await prisma.adminUser.create({ data: { brukernavn: "oskar", passord: "x", navn: "Oskar" } });
    await mottaEpost(prisma, epost({ resendId: "re_a", messageId: "<a@x>", til: ["Oskar <oskar@yappucci.no>"] }), ingenVedlegg);
    await mottaEpost(prisma, epost({ resendId: "re_b", messageId: "<b@x>", inReplyTo: "<a@x>", til: ["oskar@yappucci.no"] }), ingenVedlegg);
    await mottaEpost(prisma, epost({ resendId: "re_c", messageId: "<c@x>", til: ["oskarsen@yappucci.no"] }), ingenVedlegg);
    await mottaEpost(prisma, epost({ resendId: "re_d", messageId: "<d@x>", til: ["faktura@yappucci.no"], kopi: ["oskar@gmail.com"] }), ingenVedlegg);
    expect(await tellUlest(prisma, magnus.id)).toBe(3);

    await opprettEgenPostkasse(prisma, oskar.id, "oskar");

    const kasse = await prisma.postkasse.findUniqueOrThrow({ where: { adresse: "oskar" }, include: { trader: true, eposter: true } });
    expect(kasse.trader).toHaveLength(1);
    expect(kasse.eposter.map((e) => e.resendId).sort()).toEqual(["re_a", "re_b"]);
    // De andre ser ikke lenger Oskars e-post i felleskassen.
    expect(await tellUlest(prisma, magnus.id)).toBe(2);
    expect(await tellUlest(prisma, oskar.id)).toBe(3);
  });
});

describe("visning av HTML-e-post", () => {
  const felles = { vedleggAdresse: "https://yappucci.no/api/epost/vedlegg/", innebygde: [{ id: 7, contentId: "logo" }] };

  it("stenger for alt utenfra til brukeren ber om bilder", () => {
    const html = '<meta http-equiv="refresh" content="0;url=https://evil.example"><base href="https://evil.example"><img src="https://sporing.example/p.gif"><img src="cid:logo">';
    const skjult = byggEpostDokument({ html, visBilder: false, ...felles });
    expect(skjult).toContain("default-src 'none'; style-src 'unsafe-inline'; img-src data: https://yappucci.no/api/epost/vedlegg/; font-src data:");
    expect(skjult).not.toContain("refresh");
    expect(skjult).not.toContain('base href');
    expect(skjult).toContain('src="https://yappucci.no/api/epost/vedlegg/7?visning=1"');
    // Reglene våre står før innholdet i e-posten.
    expect(skjult.indexOf("Content-Security-Policy")).toBeLessThan(skjult.indexOf("sporing.example"));

    const vist = byggEpostDokument({ html, visBilder: true, ...felles });
    expect(vist).toContain("img-src data: https://yappucci.no/api/epost/vedlegg/ https: http:;");
    expect(vist).not.toContain("script-src");
  });

  it("oppdager eksterne bilder", () => {
    expect(harEksterneBilder('<img alt="" src="https://a.example/b.png">')).toBe(true);
    expect(harEksterneBilder('<div style="background:url(//a.example/b.png)">')).toBe(true);
    expect(harEksterneBilder('<img src="cid:logo"><a href="https://a.example">x</a>')).toBe(false);
  });
});
