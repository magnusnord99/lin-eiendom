import { describe, it, expect, vi, beforeEach } from "vitest";

const m = vi.hoisted(() => ({
  bolig: vi.fn(), delprosjekt: vi.fn(), antall: vi.fn(), opprett: vi.fn(), head: vi.fn(), del: vi.fn(), mappe: vi.fn(), sesjon: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({
  prisma: { bolig: { findUnique: m.bolig }, delprosjekt: { findUnique: m.delprosjekt }, dokument: { count: m.antall, create: m.opprett }, dokumentmappe: { upsert: m.mappe } },
}));
vi.mock("next-auth", () => ({ getServerSession: m.sesjon }));
vi.mock("@vercel/blob", () => ({ head: m.head, del: m.del }));

import { POST } from "./route";

const sti = "dokumenter/eiendom-3/1-abc-rapport.pdf";
const gyldig = { eiendomId: 3, pathname: sti, navn: "Tilstandsrapport.pdf", kategori: "annet", mappe: "Boligmappe/Rapporter" };
const send = (body: unknown) => POST(new Request("http://localhost/api/dokumenter/registrer", { method: "POST", body: JSON.stringify(body) }) as never);

beforeEach(() => {
  vi.clearAllMocks();
  m.sesjon.mockResolvedValue({ user: { id: "7", role: "eier" }, expires: "" });
  m.bolig.mockResolvedValue({ id: 3 });
  m.antall.mockResolvedValue(0);
  m.head.mockResolvedValue({ size: 12_000_000 });
  m.opprett.mockResolvedValue({ id: 55 });
});

describe("POST /api/dokumenter/registrer", () => {
  it("krever innlogging", async () => {
    m.sesjon.mockResolvedValue(null);
    expect((await send(gyldig)).status).toBe(401);
    expect(m.opprett).not.toHaveBeenCalled();
  });

  it("registrerer en stor fil med mappe, og leser størrelsen fra lagringen", async () => {
    const res = await send({ ...gyldig, storrelse: 1 });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ id: 55 });
    expect(m.head).toHaveBeenCalledWith(sti);
    expect(m.opprett.mock.calls[0][0].data).toMatchObject({
      eiendomId: 3, kategori: "annet", navn: "Tilstandsrapport.pdf", blobPathname: sti, mimeType: "application/pdf",
      storrelse: 12_000_000, mappe: "Boligmappe/Rapporter", opplastetAvBrukerId: 7, rom: null, miniatyrPathname: null,
    });
    expect(m.mappe.mock.calls.map(([a]) => a.create.sti)).toEqual(["Boligmappe", "Boligmappe/Rapporter"]);
  });

  it("avviser stier utenfor boligens mappe, ukjente filtyper og ugyldige mapper", async () => {
    for (const body of [
      { ...gyldig, pathname: "dokumenter/eiendom-4/1-rapport.pdf" },
      { ...gyldig, pathname: "dokumenter/eiendom-3/../eiendom-4/x.pdf" },
      { ...gyldig, pathname: "dokumenter/eiendom-3/under/x.pdf" },
      { ...gyldig, pathname: "dokumenter/eiendom-3/1-skript.html", navn: "skript.html" },
      { ...gyldig, navn: "rapport.exe" },
      { ...gyldig, mappe: "../ut" },
      { ...gyldig, kategori: "tull" },
      { ...gyldig, miniatyrPathname: "dokumenter/eiendom-3/mini.jpg" },
    ]) {
      expect((await send(body)).status).toBe(400);
    }
    expect(m.head).not.toHaveBeenCalled();
    expect(m.opprett).not.toHaveBeenCalled();
  });

  it("avviser en fil som alt er registrert, og en som ikke finnes i lagringen", async () => {
    m.antall.mockResolvedValueOnce(1);
    expect((await send(gyldig)).status).toBe(409);
    m.head.mockRejectedValueOnce(new Error("finnes ikke"));
    expect((await send(gyldig)).status).toBe(404);
    expect(m.opprett).not.toHaveBeenCalled();
  });

  it("registrerer et dokumentasjonsbilde med rom, temaer og forhåndsbilde", async () => {
    const bilde = {
      eiendomId: 3, pathname: "dokumenter/eiendom-3/1-bad.jpg", miniatyrPathname: "dokumenter/eiendom-3/2-mini-bad.jpg", navn: "bad.jpg",
      kategori: "dokumentasjon", rom: " Bad ", temaer: ["vannror", "elektrisk"], beskrivelse: "Vegg mot gang", mappe: "skal ignoreres",
    };
    expect((await send(bilde)).status).toBe(201);
    expect(m.opprett.mock.calls[0][0].data).toMatchObject({
      kategori: "dokumentasjon", mimeType: "image/jpeg", rom: "Bad", tema: "elektrisk,vannror", beskrivelse: "Vegg mot gang",
      miniatyrPathname: "dokumenter/eiendom-3/2-mini-bad.jpg", mappe: null,
    });

    expect((await send({ ...bilde, pathname: "dokumenter/eiendom-3/1-x.pdf", navn: "x.pdf" })).status).toBe(400);
    expect((await send({ ...bilde, temaer: ["tull"] })).status).toBe(400);
  });

  it("tar vare på forhåndsbildet til et vanlig bilde i dokumentene", async () => {
    const miniatyrPathname = "dokumenter/eiendom-3/2-mini-fasade.jpg";
    const res = await send({ ...gyldig, pathname: "dokumenter/eiendom-3/1-fasade.jpg", navn: "fasade.jpg", kategori: "bilde", miniatyrPathname });
    expect(res.status).toBe(201);
    expect(m.opprett.mock.calls[0][0].data).toMatchObject({ kategori: "bilde", mappe: "Boligmappe/Rapporter", miniatyrPathname });
  });

  it("rydder opp filen når lagringen i databasen feiler", async () => {
    m.opprett.mockRejectedValueOnce(new Error("db nede"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await send(gyldig)).status).toBe(500);
    expect(m.del).toHaveBeenCalledWith(sti);
  });
});
