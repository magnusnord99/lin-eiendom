import { describe, it, expect, vi, beforeEach } from "vitest";
import { createTestDb } from "../../tests/helpers/testDb";
import { mottaEpost, type InnkommendeEpost, type LagreVedlegg } from "./mottak";
import { hentTrad, opprettPostkasse, sikreFelleskasse } from "./postkasse";
import { sendNyEpost, Sendefeil, type Avsender, type UtgaaendeEpost } from "./sending";
import { sendSvar } from "./svar";
import { lesNyeVedlegg, tolkNyeVedlegg, FARLIG_FILTYPE, UGYLDIG_VEDLEGG, VEDLEGG_FOR_STORE } from "./egneVedlegg";
import { harLenker, lagKropp, lenkemarkering, normaliserLenke, somHtml, somRenTekst } from "./lenker";
import { foreslaaBolig, gjettKategori, hentBoligvalg, hentLagringer, lagreVedleggIDokumenter, BOLIG_IKKE_FUNNET, VEDLEGG_IKKE_FUNNET, type KopierFil } from "./tilDokumenter";
import { hentKontakter } from "./kontakter";
import { finnForslag, somMottaker } from "./kontaktforslag";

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
    resendId: "re_inn_1", fra: "Rørlegger Hansen <post@hansen.no>", til: ["magnus@yappucci.no"], kopi: [],
    blindkopi: [], mottattFor: ["magnus@yappucci.no"], svarTil: null, emne: "Faktura KJV12 bad", tekst: "Hei, vedlagt faktura og bilder.", html: null,
    messageId: "<inn1@hansen.no>", inReplyTo: null, referanser: null, autentisering: null,
    tidspunkt: new Date("2026-12-16T09:30:00Z"),
    vedlegg: [
      { id: "v1", filnavn: "Faktura 1187.pdf", mimeType: "application/pdf", storrelse: 1200, contentId: null, innebygd: false },
      { id: "v2", filnavn: "IMG_0042.JPG", mimeType: "image/jpeg", storrelse: 3000, contentId: null, innebygd: false },
      { id: "v3", filnavn: "logo.png", mimeType: "image/png", storrelse: 50, contentId: "logo", innebygd: true },
    ],
    ...felter,
  };
}

async function oppsett(lagre: LagreVedlegg = vi.fn(async (_e, v) => `epost/re_inn_1/${v.id}`)) {
  const prisma = await createTestDb();
  const magnus = await prisma.adminUser.create({ data: { brukernavn: "magnus", passord: "x", navn: "Magnus" } });
  const simen = await prisma.adminUser.create({ data: { brukernavn: "simen", passord: "x", navn: "Simen" } });
  await opprettPostkasse(prisma, { adresse: "magnus", navn: "Magnus", brukerId: magnus.id });
  await opprettPostkasse(prisma, { adresse: "simen", navn: "Simen", brukerId: simen.id });
  await sikreFelleskasse(prisma);
  await mottaEpost(prisma, innkommende(), lagre);
  const kjv = await prisma.bolig.create({ data: { tittel: "KJV12", adresse: "Kjeldsundvegen 12", by: "Ålesund", type: "salg", beskrivelse: "" } });
  const annen = await prisma.bolig.create({ data: { tittel: "Testleilighet", adresse: "Testveien 1", by: "Ålesund", type: "salg", beskrivelse: "" } });
  const vedlegg = await prisma.epostVedlegg.findMany({ orderBy: { id: "asc" } });
  const epost = await prisma.epost.findFirstOrThrow();
  return { prisma, magnus, simen, kjv, annen, vedlegg, epost };
}

beforeEach(() => {
  delete process.env.EPOST_DOMENER;
});

describe("lenker (Cmd+K)", () => {
  it("gjør det som skrives om til trygge adresser", () => {
    expect(normaliserLenke("vg.no")).toBe("https://vg.no");
    expect(normaliserLenke("https://finn.no/a?b=1")).toBe("https://finn.no/a?b=1");
    expect(normaliserLenke("kari@firma.no")).toBe("mailto:kari@firma.no");
    expect(normaliserLenke("javascript:alert(1)")).toBeNull();
    expect(normaliserLenke("ikke en lenke")).toBeNull();
    expect(normaliserLenke("localhost")).toBeNull();
  });

  it("lager HTML med lenker og en tekstversjon med adressen i parentes", () => {
    const melding = `Se ${lenkemarkering("tegningen", "https://example.com/t.pdf")} og ${lenkemarkering("https://vg.no", "https://vg.no")}.\nHilsen <Magnus>`;
    expect(harLenker(melding)).toBe(true);
    expect(somRenTekst(melding)).toBe("Se tegningen (https://example.com/t.pdf) og https://vg.no.\nHilsen <Magnus>");
    const html = somHtml(melding, "Magnus\nTlf: 1");
    expect(html).toContain('Se <a href="https://example.com/t.pdf">tegningen</a> og <a href="https://vg.no">https://vg.no</a>.<br>');
    expect(html).toContain("Hilsen &lt;Magnus&gt;");
    expect(html).toContain("Magnus<br>\nTlf: 1");
    expect(html).not.toContain("<script");
  });

  it("lenketekst kan ikke bryte ut av HTML-en, og falske lenker blir tekst", () => {
    const html = somHtml(`${lenkemarkering('"><img src=x>', "https://a.no")} [klikk](javascript:alert(1))`);
    expect(html).toContain('<a href="https://a.no">&quot;&gt;&lt;img src=x&gt;</a>');
    expect(html).not.toContain('href="javascript');
  });

  it("uten lenker sendes ren tekst som før", () => {
    expect(lagKropp("Hei", ["Signatur", "", null])).toEqual({ tekst: "Hei\n\nSignatur", html: null, ren: "Hei" });
  });

  it("sendes som HTML og lagres med begge versjonene", async () => {
    const { prisma, magnus } = await oppsett();
    const { avsender, sendt } = lagAvsender();
    const postkasse = await prisma.postkasse.findFirstOrThrow({ where: { adresse: "magnus" } });
    const tekst = `Her er ${lenkemarkering("annonsen", "https://finn.no/123")}.`;
    const { tradId } = await sendNyEpost(prisma, magnus.id, { postkasseId: postkasse.id, til: "a@b.no", kopi: "", emne: "Annonse", tekst, nokkel: "nokkel-lenke-1", medSignatur: false }, avsender);
    expect(sendt[0].tekst).toBe("Her er annonsen (https://finn.no/123).");
    expect(sendt[0].html).toContain('<a href="https://finn.no/123">annonsen</a>');
    const trad = (await hentTrad(prisma, magnus.id, tradId))!;
    expect(trad.utdrag).toBe("Her er annonsen (https://finn.no/123).");
    expect(trad.eposter[0].html).toContain("finn.no/123");
  }, 30000);
});

describe("egne vedlegg", () => {
  it("godtar bare filer under brukerens egen mappe, og ikke programfiler", () => {
    expect(tolkNyeVedlegg([{ sti: "epost-ut/bruker-7/1-a-tilbud.pdf", filnavn: "Tilbud.pdf" }], 7)).toEqual([{ sti: "epost-ut/bruker-7/1-a-tilbud.pdf", filnavn: "Tilbud.pdf" }]);
    expect(() => tolkNyeVedlegg([{ sti: "epost-ut/bruker-8/1-a-tilbud.pdf", filnavn: "Tilbud.pdf" }], 7)).toThrow(UGYLDIG_VEDLEGG);
    expect(() => tolkNyeVedlegg([{ sti: "dokumenter/eiendom-1/x.pdf", filnavn: "x.pdf" }], 7)).toThrow(UGYLDIG_VEDLEGG);
    expect(() => tolkNyeVedlegg([{ sti: "epost-ut/bruker-7/../bruker-8/x.pdf", filnavn: "x.pdf" }], 7)).toThrow(UGYLDIG_VEDLEGG);
    expect(() => tolkNyeVedlegg([{ sti: "epost-ut/bruker-7/1-a-virus.exe", filnavn: "virus.exe" }], 7)).toThrow(FARLIG_FILTYPE);
  });

  it("stopper når vedleggene til sammen er over 25 MB", async () => {
    const stor = vi.fn(async () => Buffer.alloc(13_000_000));
    const to = [{ sti: "a", filnavn: "a.pdf" }, { sti: "b", filnavn: "b.pdf" }];
    await expect(lesNyeVedlegg(to, stor)).rejects.toThrow(VEDLEGG_FOR_STORE);
    await expect(lesNyeVedlegg(to.slice(0, 1), stor, 13_000_000)).rejects.toThrow(VEDLEGG_FOR_STORE);
    expect((await lesNyeVedlegg(to.slice(0, 1), stor))[0]).toMatchObject({ filnavn: "a.pdf", mimeType: "application/pdf", storrelse: 13_000_000 });
  });

  it("følger med en ny e-post og et svar, og en videresending kan droppe vedlegg", async () => {
    const { prisma, magnus, epost, vedlegg } = await oppsett();
    const { avsender, sendt } = lagAvsender();
    const postkasse = await prisma.postkasse.findFirstOrThrow({ where: { adresse: "magnus" } });
    const egne = await lesNyeVedlegg([{ sti: "epost-ut/bruker-1/1-x-tilbud.pdf", filnavn: "Tilbud.pdf" }], async () => Buffer.from("TILBUD"));

    const ny = await sendNyEpost(prisma, magnus.id, { postkasseId: postkasse.id, til: "a@b.no", kopi: "", emne: "", tekst: "", nokkel: "nokkel-ny-vedlegg", medSignatur: false, vedlegg: egne }, avsender);
    expect(sendt[0].vedlegg).toEqual([{ filnavn: "Tilbud.pdf", mimeType: "application/pdf", innhold: Buffer.from("TILBUD") }]);
    const nyTrad = (await hentTrad(prisma, magnus.id, ny.tradId))!;
    expect(nyTrad.harVedlegg).toBe(true);
    expect(nyTrad.eposter[0].vedlegg.map((v) => v.blobPathname)).toEqual(["epost-ut/bruker-1/1-x-tilbud.pdf"]);

    await sendSvar(prisma, magnus.id, { epostId: epost.id, type: "svar", til: "post@hansen.no", kopi: "", emne: "", tekst: "Se vedlagt.", nokkel: "nokkel-svar-vedlegg", medSignatur: false, vedlegg: egne }, avsender, vi.fn());
    expect(sendt[1].vedlegg).toHaveLength(1);

    const les = vi.fn(async () => Buffer.from("FIL"));
    await sendSvar(
      prisma, magnus.id,
      { epostId: epost.id, type: "videresend", til: "bank@b.no", kopi: "", emne: "", tekst: "", nokkel: "nokkel-fwd-vedlegg", medSignatur: false, vedlegg: egne, utenVedlegg: [vedlegg[1].id] },
      avsender, les
    );
    expect(sendt[2].vedlegg!.map((v) => v.filnavn)).toEqual(["Faktura 1187.pdf", "Tilbud.pdf"]);
  }, 30000);

  it("en e-post med bare et vedlegg og uten tekst kan sendes", async () => {
    const { prisma, magnus } = await oppsett();
    const { avsender } = lagAvsender();
    const postkasse = await prisma.postkasse.findFirstOrThrow({ where: { adresse: "magnus" } });
    await expect(sendNyEpost(prisma, magnus.id, { postkasseId: postkasse.id, til: "a@b.no", kopi: "", emne: "", tekst: "", nokkel: "nokkel-tom-1", medSignatur: false }, avsender)).rejects.toThrow(Sendefeil);
  }, 30000);
});

describe("lagre vedlegg i dokumenter", () => {
  const kopier = () => vi.fn<KopierFil>(async () => 4242);

  it("kopierer filen til boligen med kategori og mappe, og husker hvor den kom fra", async () => {
    const { prisma, magnus, kjv, vedlegg } = await oppsett();
    const k = kopier();
    const res = await lagreVedleggIDokumenter(prisma, magnus.id, { vedleggIder: [vedlegg[0].id], eiendomId: kjv.id, som: "dokument", kategori: "faktura", mappe: " Boligmappe / Faktura " }, k, null, () => "abc");
    expect(k).toHaveBeenCalledWith("epost/re_inn_1/v1", expect.stringMatching(new RegExp(`^dokumenter/eiendom-${kjv.id}/\\d+-abc-Faktura1187\\.pdf$`)), "application/pdf");
    const dok = await prisma.dokument.findUniqueOrThrow({ where: { id: res[0].dokumentId } });
    expect(dok).toMatchObject({ eiendomId: kjv.id, kategori: "faktura", navn: "Faktura 1187.pdf", mappe: "Boligmappe/Faktura", storrelse: 4242, epostVedleggId: vedlegg[0].id, opplastetAvBrukerId: magnus.id });

    expect(await hentLagringer(prisma, [vedlegg[0].id, vedlegg[1].id])).toEqual({
      [vedlegg[0].id]: [{ eiendomId: kjv.id, tittel: "KJV12", mappe: "Boligmappe/Faktura", bilde: false }],
    });
    const valg = await hentBoligvalg(prisma);
    expect(valg.find((b) => b.id === kjv.id)!.mapper).toEqual(["Boligmappe", "Boligmappe/Faktura"]);
  }, 30000);

  it("bilder kan lagres som dokumentasjon med rom og tema, men ikke PDF-er", async () => {
    const { prisma, magnus, kjv, vedlegg } = await oppsett();
    const res = await lagreVedleggIDokumenter(prisma, magnus.id, { vedleggIder: [vedlegg[1].id], eiendomId: kjv.id, som: "bilde", rom: "Bad", temaer: ["vannror", "for"] }, kopier(), null);
    expect(await prisma.dokument.findUniqueOrThrow({ where: { id: res[0].dokumentId } })).toMatchObject({ kategori: "dokumentasjon", rom: "Bad", tema: "vannror,for", mappe: null, mimeType: "image/jpeg" });
    await expect(lagreVedleggIDokumenter(prisma, magnus.id, { vedleggIder: [vedlegg[0].id], eiendomId: kjv.id, som: "bilde", rom: "Bad" }, kopier(), null)).rejects.toThrow(/ikke et bilde/);
  }, 30000);

  it("et dobbeltklikk lagrer ikke to ganger, og ingenting lagres halvveis", async () => {
    const { prisma, magnus, kjv, vedlegg } = await oppsett();
    const input = { vedleggIder: [vedlegg[0].id, vedlegg[1].id], eiendomId: kjv.id, som: "dokument" as const, kategori: "annet" };
    const k = kopier();
    await lagreVedleggIDokumenter(prisma, magnus.id, input, k, null);
    await lagreVedleggIDokumenter(prisma, magnus.id, input, k, null);
    expect(k).toHaveBeenCalledTimes(2);
    expect(await prisma.dokument.count()).toBe(2);

    // Et innebygd bilde (logo) i listen stopper alt før noe kopieres.
    await expect(lagreVedleggIDokumenter(prisma, magnus.id, { ...input, eiendomId: kjv.id + 1, vedleggIder: [vedlegg[0].id, vedlegg[2].id] }, k, null)).rejects.toThrow(VEDLEGG_IKKE_FUNNET);
    expect(k).toHaveBeenCalledTimes(2);
  }, 30000);

  it("andre brukere når ikke vedlegg i en annens postkasse, og boligen må finnes", async () => {
    const { prisma, simen, magnus, kjv, vedlegg } = await oppsett();
    await expect(lagreVedleggIDokumenter(prisma, simen.id, { vedleggIder: [vedlegg[0].id], eiendomId: kjv.id, som: "dokument", kategori: "annet" }, kopier(), null)).rejects.toThrow(VEDLEGG_IKKE_FUNNET);
    await expect(lagreVedleggIDokumenter(prisma, magnus.id, { vedleggIder: [vedlegg[0].id], eiendomId: 999, som: "dokument", kategori: "annet" }, kopier(), null)).rejects.toThrow(BOLIG_IKKE_FUNNET);
    await expect(lagreVedleggIDokumenter(prisma, magnus.id, { vedleggIder: [vedlegg[0].id], eiendomId: kjv.id, som: "dokument", kategori: "tull" }, kopier(), null)).rejects.toThrow("Ugyldig kategori.");
  }, 30000);

  it("et vedlegg som ikke ble lagret ved mottak, hentes først", async () => {
    const { prisma, magnus, kjv } = await oppsett(vi.fn(async () => null));
    const v = await prisma.epostVedlegg.findFirstOrThrow({ where: { innebygd: false } });
    const hent = vi.fn(async (id: number) => {
      await prisma.epostVedlegg.update({ where: { id }, data: { blobPathname: "epost/hentet.pdf" } });
      return true;
    });
    const k = kopier();
    await lagreVedleggIDokumenter(prisma, magnus.id, { vedleggIder: [v.id], eiendomId: kjv.id, som: "dokument", kategori: "annet" }, k, hent);
    expect(k.mock.calls[0][0]).toBe("epost/hentet.pdf");
    await expect(lagreVedleggIDokumenter(prisma, magnus.id, { vedleggIder: [v.id + 1], eiendomId: kjv.id, som: "dokument", kategori: "annet" }, k, vi.fn(async () => false))).rejects.toThrow(/kunne ikke hentes/);
  }, 30000);

  it("foreslår boligen og kategorien", () => {
    const boliger = [{ id: 1, tittel: "KJV12", adresse: "Kjeldsundvegen 12" }, { id: 2, tittel: "Testleilighet", adresse: "Testveien 1" }];
    expect(foreslaaBolig(boliger, "Faktura KJV 12 bad")).toBe(1);
    expect(foreslaaBolig(boliger, "Ang. kjeldsundvegen 12")).toBe(1);
    expect(foreslaaBolig(boliger, "Hei")).toBeNull();
    expect(gjettKategori("Faktura 1187.pdf", "application/pdf")).toBe("faktura");
    expect(gjettKategori("Kjøpekontrakt.pdf", "application/pdf")).toBe("kontrakt");
    expect(gjettKategori("plantegning.pdf", "application/pdf")).toBe("tegning");
    expect(gjettKategori("IMG_1.jpg", "image/jpeg")).toBe("bilde");
    expect(gjettKategori("notat.docx", "x")).toBe("annet");
  });
});

describe("mottakerforslag", () => {
  it("foreslår folk vi har skrevet til og fått e-post fra, uten oss selv og automatiske avsendere", async () => {
    const { prisma, magnus } = await oppsett();
    const { avsender } = lagAvsender();
    const postkasse = await prisma.postkasse.findFirstOrThrow({ where: { adresse: "magnus" } });
    await sendNyEpost(prisma, magnus.id, { postkasseId: postkasse.id, til: "Øyvind Ås <oyvind@as.no>, simen@yappucci.no", kopi: "", emne: "Hei", tekst: "x", nokkel: "nokkel-kontakt-1", medSignatur: false }, avsender);
    await mottaEpost(prisma, innkommende({ resendId: "re_inn_2", messageId: "<2@x>", fra: "noreply@finn.no", vedlegg: [] }), vi.fn());

    const kontakter = await hentKontakter(prisma, magnus.id);
    expect(kontakter.map((k) => k.adresse)).toEqual(["oyvind@as.no", "post@hansen.no"]);
    expect(kontakter[1].navn).toBe("Rørlegger Hansen");
    // Simen ser ikke Magnus sin postkasse.
    const simen = await prisma.adminUser.findFirstOrThrow({ where: { brukernavn: "simen" } });
    expect(await hentKontakter(prisma, simen.id)).toEqual([]);
  }, 30000);

  it("finner treff på navn og adresse, også med æøå, og hopper over de som alt står i feltet", () => {
    const k = [
      { navn: "Øyvind Ærlig-Åsen", adresse: "oyvind@as.no" },
      { navn: "Rørlegger Hansen", adresse: "post@hansen.no" },
      { navn: null, adresse: "kari.nordmann@firma.no" },
    ];
    expect(finnForslag(k, "øy").map((x) => x.adresse)).toEqual(["oyvind@as.no"]);
    expect(finnForslag(k, "oy").map((x) => x.adresse)).toEqual(["oyvind@as.no"]);
    expect(finnForslag(k, "han").map((x) => x.adresse)).toEqual(["post@hansen.no"]);
    expect(finnForslag(k, "nordm").map((x) => x.adresse)).toEqual(["kari.nordmann@firma.no"]);
    expect(finnForslag(k, "åsen").map((x) => x.adresse)).toEqual(["oyvind@as.no"]);
    expect(finnForslag(k, "o", ["oyvind@as.no"]).map((x) => x.adresse)).toEqual([]);
    expect(somMottaker(k[0])).toBe("Øyvind Ærlig-Åsen <oyvind@as.no>");
    expect(somMottaker(k[2])).toBe("kari.nordmann@firma.no");
  });
});
