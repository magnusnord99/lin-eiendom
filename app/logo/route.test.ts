import { describe, it, expect, vi } from "vitest";
import { readFile } from "fs/promises";
import path from "path";
import { NextRequest } from "next/server";
import type { PrismaClient } from "@/app/generated/prisma/client";
import { createTestDb } from "@/tests/helpers/testDb";

const holder = vi.hoisted(() => ({ prisma: undefined as unknown }));
vi.mock("@/lib/prisma", () => ({
  get prisma() {
    return holder.prisma;
  },
}));
vi.mock("next-auth", () => ({
  getServerSession: vi.fn().mockResolvedValue({ user: { id: "7", role: "eier" }, expires: "" }),
}));

import { GET } from "./route";
import { POST, DELETE } from "../api/logo/route";

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3, 4]);

function lastOpp(bytes: Uint8Array, navn: string) {
  const formData = new FormData();
  formData.append("file", new File([bytes as BlobPart], navn));
  return POST(new NextRequest("http://localhost/api/logo", { method: "POST", body: formData }));
}

const hent = (etag?: string) =>
  GET(new Request("http://localhost/logo", { headers: etag ? { "if-none-match": etag } : {} }));

describe("GET /logo", () => {
  it("viser standardlogoen til en ny er lastet opp, og igjen når den fjernes", async () => {
    holder.prisma = (await createTestDb()) as PrismaClient;
    const standard = await readFile(path.join(process.cwd(), "public", "logo-standard.png"));

    const forst = await hent();
    expect(forst.headers.get("content-type")).toBe("image/png");
    expect(Buffer.from(await forst.arrayBuffer()).equals(standard)).toBe(true);

    expect((await lastOpp(JPEG, "ny.jpg")).status).toBe(200);

    const ny = await hent();
    expect(ny.status).toBe(200);
    expect(ny.headers.get("content-type")).toBe("image/jpeg");
    expect(Buffer.from(await ny.arrayBuffer()).equals(Buffer.from(JPEG))).toBe(true);

    // Uendret logo gir 304, og standardlogoens ETag treffer ikke lenger.
    const etag = ny.headers.get("etag")!;
    expect((await hent(etag)).status).toBe(304);
    expect((await hent(forst.headers.get("etag")!)).status).toBe(200);

    expect((await DELETE()).status).toBe(200);
    const etter = await hent(etag);
    expect(etter.status).toBe(200);
    expect(Buffer.from(await etter.arrayBuffer()).equals(standard)).toBe(true);
  });

  it("avviser en fil som ikke er et bilde og beholder gjeldende logo", async () => {
    holder.prisma = (await createTestDb()) as PrismaClient;
    const res = await lastOpp(new TextEncoder().encode("<svg onload=alert(1)>"), "x.svg");
    expect(res.status).toBe(400);
    expect((await hent()).headers.get("etag")).toBe('"standard"');
  });

  it("faller tilbake til standardlogoen når databasen feiler", async () => {
    holder.prisma = { logo: { findUnique: vi.fn().mockRejectedValue(new Error("no such table: Logo")) } };
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    const res = await hent();
    expect(res.status).toBe(200);
    expect(res.headers.get("etag")).toBe('"standard"');
  });
});
