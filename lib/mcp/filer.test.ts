import { describe, it, expect, vi, beforeEach } from "vitest";

// Fillagring i minnet, med de samme kallene som @vercel/blob.
const lager = vi.hoisted(() => ({ filer: new Map<string, Buffer>(), delFeiler: false, token: vi.fn(), presign: vi.fn() }));
vi.mock("@vercel/blob", () => ({
  head: async (sti: string) => {
    if (!lager.filer.has(sti)) throw new Error("finnes ikke");
    return { size: lager.filer.get(sti)!.length };
  },
  get: async (sti: string) => (lager.filer.has(sti) ? { stream: new Response(new Uint8Array(lager.filer.get(sti)!)).body } : null),
  del: async (sti: string) => {
    if (lager.delFeiler) throw new Error("lagringen svarer ikke");
    lager.filer.delete(sti);
  },
  issueSignedToken: lager.token,
  presignUrl: lager.presign,
}));

import { mcpOppsett } from "../../tests/helpers/mcp";

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3]);

beforeEach(() => {
  lager.filer.clear();
  lager.delFeiler = false;
  lager.token.mockReset().mockResolvedValue({});
  lager.presign.mockReset().mockImplementation(async (_t, o: { operation: string; pathname: string }) => ({ presignedUrl: `https://lager.test/${o.operation}/${o.pathname}` }));
});

describe("MCP: filer", () => {
  it("laster opp, lister, leser og sletter et dokument", async () => {
    const { prisma, magnus, eiendomId, bad } = await mcpOppsett();
    const start = (await magnus.kall("start_opplasting", { type: "dokument", eiendomId, filnavn: "Ola's tilbud på bad.pdf" })).data;
    expect(start.sti).toMatch(new RegExp(`^dokumenter/eiendom-${eiendomId}/[0-9a-f-]{36}-[A-Za-z0-9._-]+\\.pdf$`));
    expect(lager.token).toHaveBeenCalledWith(expect.objectContaining({ pathname: start.sti, operations: ["put"], maximumSizeInBytes: 200_000_000 }));
    expect(lager.presign).toHaveBeenCalledWith({}, expect.objectContaining({ operation: "put", access: "private", allowOverwrite: false }));

    const reg = { eiendomId, sti: start.sti, navn: "Ola's tilbud på bad.pdf", mappe: "/Tilbud//Bad/", delprosjektId: bad };
    expect((await magnus.kall("registrer_dokument", reg)).tekst).toContain("Fant ikke den opplastede filen");
    lager.filer.set(start.sti, Buffer.alloc(1234));
    const { dokumentId, kategori } = (await magnus.kall("registrer_dokument", reg)).data;
    expect(kategori).toBe("annet");
    expect((await magnus.kall("registrer_dokument", reg)).tekst).toContain("allerede registrert");

    expect((await magnus.kall("list_dokumenter", { eiendomId })).data).toEqual([
      expect.objectContaining({ id: dokumentId, navn: "Ola's tilbud på bad.pdf", mappe: "Tilbud/Bad", delprosjekt: "Bad", storrelseByte: 1234, opplastetAv: "Magnus" }),
    ]);
    const lest = (await magnus.kall("hent_dokument", { dokumentId })).data;
    expect(lest.adresse).toBe(`https://lager.test/get/${start.sti}`);
    const minutter = (new Date(lest.utloper).getTime() - Date.now()) / 60_000;
    expect(minutter).toBeGreaterThan(9);
    expect(minutter).toBeLessThanOrEqual(10);

    // Feiler slettingen i lagringen, beholdes raden.
    lager.delFeiler = true;
    expect((await magnus.kall("slett_dokument", { dokumentId })).tekst).toContain("Kunne ikke slette");
    expect(await prisma.dokument.count()).toBe(1);
    lager.delFeiler = false;
    expect((await magnus.kall("slett_dokument", { dokumentId })).data.slettet).toBe("Ola's tilbud på bad.pdf");
    expect(await prisma.dokument.count()).toBe(0);
    expect(lager.filer.size).toBe(0);
  }, 60000);

  it("avviser stier utenfor eiendommen, ukjente filtyper og for store filer", async () => {
    const { prisma, magnus, eiendomId } = await mcpOppsett();
    const annen = (await magnus.kall("opprett_eiendom", { tittel: "B", adresse: "Vei 2", by: "Ålesund", type: "salg" })).data.id;
    for (const sti of [`dokumenter/eiendom-${annen}/a.pdf`, `dokumenter/eiendom-${eiendomId}/../x.pdf`, "annet/a.pdf"]) {
      lager.filer.set(sti, Buffer.alloc(5));
      expect((await magnus.kall("registrer_dokument", { eiendomId, sti, navn: "a.pdf" })).feil).toBe(true);
      expect(lager.filer.has(sti)).toBe(true);
    }
    expect((await magnus.kall("start_opplasting", { type: "dokument", eiendomId, filnavn: "virus.exe" })).feil).toBe(true);
    expect((await magnus.kall("start_opplasting", { type: "dokument", filnavn: "a.pdf" })).tekst).toContain("eiendomId");
    expect((await magnus.kall("start_opplasting", { type: "dokument", eiendomId: 9999, filnavn: "a.pdf" })).feil).toBe(true);
    expect(lager.token).not.toHaveBeenCalled();

    const stor = `dokumenter/eiendom-${eiendomId}/stor.pdf`;
    lager.filer.set(stor, { length: 200_000_001 } as Buffer);
    expect((await magnus.kall("registrer_dokument", { eiendomId, sti: stor, navn: "stor.pdf" })).tekst).toContain("for stor");
    expect(lager.filer.has(stor)).toBe(false);
    expect(await prisma.dokument.count()).toBe(0);
  }, 60000);

  it("legger inn og merker bilder, og avviser HEIC", async () => {
    const { magnus, eiendomId } = await mcpOppsett();
    expect((await magnus.kall("start_opplasting", { type: "bilde", eiendomId, filnavn: "IMG_1.HEIC" })).tekst).toContain("JPEG");
    const { sti } = (await magnus.kall("start_opplasting", { type: "bilde", eiendomId, filnavn: "membran.jpg" })).data;
    lager.filer.set(sti, JPEG);
    const { dokumentId } = (await magnus.kall("registrer_bilde", { eiendomId, sti, navn: "membran.jpg", rom: "Bad", temaer: ["membran"], beskrivelse: "Sluk" })).data;
    expect((await magnus.kall("list_dokumenter", { eiendomId })).data).toEqual([]);

    await magnus.kall("oppdater_bilde", { dokumentId, temaer: ["membran", "etter"] });
    expect((await magnus.kall("list_bilder", { eiendomId })).data[0]).toMatchObject({ rom: "Bad", temaer: ["membran", "etter"], beskrivelse: "Sluk" });
    await magnus.kall("oppdater_bilde", { dokumentId, beskrivelse: null });
    expect((await magnus.kall("list_bilder", { eiendomId })).data[0]).toMatchObject({ rom: "Bad", beskrivelse: null });
  }, 60000);

  it("knytter kvittering til utgift, rydder opp og overskriver bare uttrykkelig", async () => {
    const { prisma, magnus, oskar, eiendomId } = await mcpOppsett();
    const utgiftId = (await prisma.utgift.create({ data: { eiendomId, dato: new Date("2026-12-01"), kategori: "Material", belop: 100 } })).id;
    const ny = async (innhold: Buffer) => {
      const { sti, maksByte } = (await magnus.kall("start_opplasting", { type: "kvittering", filnavn: "kvitt.jpg" })).data;
      expect(maksByte).toBe(4_000_000);
      lager.filer.set(sti, innhold);
      return sti as string;
    };
    expect((await magnus.kall("start_opplasting", { type: "kvittering", filnavn: "kvitt.pdf" })).tekst).toContain("last den opp som dokument");

    // En annen bruker kan verken bruke eller slette filen.
    const sti = await ny(JPEG);
    expect((await oskar.kall("lagre_kvittering", { utgiftId, sti })).tekst).toContain("Ugyldig sti");
    expect(lager.filer.has(sti)).toBe(true);

    expect((await magnus.kall("lagre_kvittering", { utgiftId, sti })).feil).toBe(false);
    expect(lager.filer.size).toBe(0);
    expect((await magnus.kall("hent_kvittering", { utgiftId })).innhold).toEqual([{ type: "image", data: JPEG.toString("base64"), mimeType: "image/jpeg" }]);

    const nyJpeg = Buffer.concat([JPEG, Buffer.from([9])]);
    expect((await magnus.kall("lagre_kvittering", { utgiftId, sti: await ny(nyJpeg) })).tekst).toContain("allerede en kvittering");
    expect((await prisma.utgift.findUniqueOrThrow({ where: { id: utgiftId } })).kvitteringBilde!.length).toBe(JPEG.length);
    expect((await magnus.kall("lagre_kvittering", { utgiftId, sti: await ny(nyJpeg), erstatt: true })).feil).toBe(false);
    expect((await magnus.kall("lagre_kvittering", { utgiftId, sti: await ny(Buffer.from("ikke et bilde")), erstatt: true })).tekst).toContain("bildeformat");
    expect(lager.filer.size).toBe(0);

    expect((await magnus.kall("lagre_kvittering", { utgiftId, sti: await ny(Buffer.concat([JPEG, Buffer.alloc(3_100_000)])), erstatt: true })).feil).toBe(false);
    expect((await magnus.kall("hent_kvittering", { utgiftId })).tekst).toContain("Åpne utgiften i admin");
  }, 60000);
});
