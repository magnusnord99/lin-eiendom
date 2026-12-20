import { describe, it, expect, vi } from "vitest";
import { finnkodeFra, hentFinnAnnonse } from "./finnHent";

const GYLDIG = "https://www.finn.no/realestate/homes/ad.html?finnkode=481806339&ci=12";
const UGYLDIGE = [
  "https://finn.no.evil.com/?finnkode=481806339",
  "http://localhost/?finnkode=481806339",
  "http://www.finn.no/?finnkode=481806339",
  "javascript:alert(1)",
  "https://www.finn.no/?finnkode=1;rm",
  "abc",
  "",
  "https://www.finn.no@evil.com/?finnkode=481806339",
  "https://www.finn.no./?finnkode=481806339",
  "４８１８０６３３９",
];

function svar(over: { url?: string; status?: number; tekst?: string } = {}) {
  return {
    url: over.url ?? "https://www.finn.no/realestate/homes/ad.html?finnkode=481806339",
    status: over.status ?? 200,
    text: async () => over.tekst ?? "<html><body>Hei</body></html>",
  } as unknown as Response;
}
const fake = (r: Response | Error) => vi.fn(async () => { if (r instanceof Error) throw r; return r; });

describe("finnkodeFra", () => {
  it("godtar finnkode og FINN-lenke", () => {
    expect(finnkodeFra("481806339")).toBe("481806339");
    expect(finnkodeFra(`  ${GYLDIG} `)).toBe("481806339");
    expect(finnkodeFra("https://finn.no/realestate/homes/ad.html?finnkode=481806339")).toBe("481806339");
  });

  it("avviser alt annet", () => {
    for (const inn of UGYLDIGE) expect(finnkodeFra(inn), inn).toBeNull();
    expect(finnkodeFra("12345")).toBeNull();
    expect(finnkodeFra("1234567890123")).toBeNull();
    expect(finnkodeFra("https://user@www.finn.no:8080/?finnkode=481806339")).toBeNull();
  });
});

describe("hentFinnAnnonse", () => {
  it("henter aldri en ugyldig lenke", async () => {
    const hent = fake(svar());
    for (const inn of UGYLDIGE) expect(await hentFinnAnnonse(inn, hent as unknown as typeof fetch)).toEqual({ ok: false, grunn: "ugyldig_lenke" });
    expect(hent).not.toHaveBeenCalled();
  });

  it("bygger adressen selv", async () => {
    const hent = fake(svar());
    const r = await hentFinnAnnonse(GYLDIG, hent as unknown as typeof fetch);
    expect(r).toMatchObject({ ok: true, finnkode: "481806339" });
    expect(hent).toHaveBeenCalledTimes(1);
    expect((hent.mock.calls[0] as unknown[])[0]).toBe("https://www.finn.no/realestate/homes/ad.html?finnkode=481806339");
  });

  it("godtar store bokstaver i protokoll og vertsnavn og henter den kanoniske adressen", async () => {
    const hent = fake(svar());
    const r = await hentFinnAnnonse("HTTPS://WWW.FINN.NO/realestate/homes/ad.html?finnkode=481806339", hent as unknown as typeof fetch);
    expect(r).toMatchObject({ ok: true, finnkode: "481806339" });
    expect(hent).toHaveBeenCalledTimes(1);
    expect((hent.mock.calls[0] as unknown[])[0]).toBe("https://www.finn.no/realestate/homes/ad.html?finnkode=481806339");
  });

  it("tolker statuser", async () => {
    const kjor = (r: Response | Error) => hentFinnAnnonse("481806339", fake(r) as unknown as typeof fetch);
    expect(await kjor(svar({ status: 404 }))).toEqual({ ok: false, grunn: "ikke_funnet" });
    expect(await kjor(svar({ status: 410 }))).toEqual({ ok: false, grunn: "ikke_funnet" });
    expect(await kjor(svar({ status: 403 }))).toEqual({ ok: false, grunn: "blokkert" });
    expect(await kjor(svar({ status: 429 }))).toEqual({ ok: false, grunn: "blokkert" });
    expect(await kjor(svar({ tekst: '<iframe src="https://geo.captcha-delivery.com/x">' }))).toEqual({ ok: false, grunn: "blokkert" });
    expect(await kjor(svar({ status: 500 }))).toEqual({ ok: false, grunn: "feil" });
    expect(await kjor(new Error("nett nede"))).toEqual({ ok: false, grunn: "feil" });
    expect(await kjor(svar({ url: "https://evil.example.com/x" }))).toEqual({ ok: false, grunn: "feil" });
    expect(await kjor(svar({ url: "https://www.finn.no.evil.com/x" }))).toEqual({ ok: false, grunn: "feil" });
    expect(await kjor(svar({ tekst: "x".repeat(5_000_001) }))).toEqual({ ok: false, grunn: "feil" });
    expect(await kjor(svar())).toMatchObject({ ok: true, html: "<html><body>Hei</body></html>" });
  });
});
