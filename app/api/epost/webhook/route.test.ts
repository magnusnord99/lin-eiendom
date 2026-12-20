import { describe, it, expect, vi, beforeEach } from "vitest";
import { Webhook } from "svix";

const { mottaMock, hentMock } = vi.hoisted(() => ({ mottaMock: vi.fn(), hentMock: vi.fn() }));
vi.mock("@/lib/prisma", () => ({ prisma: {} }));
vi.mock("@/lib/innboks/mottak", () => ({ mottaEpost: mottaMock }));
vi.mock("@/lib/innboks/resend", () => ({ hentInnkommendeEpost: hentMock, lagVedleggLagring: () => vi.fn(), lagAvsender: () => ({ hentMessageId: vi.fn() }) }));
vi.mock("@/lib/innboks/sending", () => ({ fyllInnMessageIder: vi.fn().mockResolvedValue(0) }));

import { POST } from "./route";

const HEMMELIGHET = "whsec_" + Buffer.from("en-test-hemmelighet-som-er-lang").toString("base64");

function kall(body: string, signer = true, hemmelighet = HEMMELIGHET) {
  const id = "msg_1";
  const tid = new Date();
  const headers: Record<string, string> = { "content-type": "application/json" };
  if (signer) {
    headers["svix-id"] = id;
    headers["svix-timestamp"] = String(Math.floor(tid.getTime() / 1000));
    headers["svix-signature"] = new Webhook(hemmelighet).sign(id, tid, body);
  }
  return POST(new Request("http://localhost/api/epost/webhook", { method: "POST", headers, body }));
}

const MOTTATT = JSON.stringify({ type: "email.received", created_at: "2026-12-10T10:00:00Z", data: { email_id: "re_1", to: ["magnus@yappucci.no"] } });

beforeEach(() => {
  process.env.RESEND_API_KEY = "re_test";
  process.env.RESEND_WEBHOOK_SECRET = HEMMELIGHET;
  mottaMock.mockReset().mockResolvedValue({ lagret: 1 });
  hentMock.mockReset().mockResolvedValue({ resendId: "re_1" });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("POST /api/epost/webhook", () => {
  it("tar imot en signert e-posthendelse", async () => {
    const res = await kall(MOTTATT);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, lagret: 1 });
    expect(hentMock).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ email_id: "re_1" }));
    expect(mottaMock).toHaveBeenCalledTimes(1);
  });

  it("avviser kall uten signatur, med feil signatur og med endret innhold", async () => {
    expect((await kall(MOTTATT, false)).status).toBe(401);
    expect((await kall(MOTTATT, true, "whsec_" + Buffer.from("en-helt-annen-hemmelighet-her").toString("base64"))).status).toBe(401);

    const id = "msg_1";
    const tid = new Date();
    const signatur = new Webhook(HEMMELIGHET).sign(id, tid, MOTTATT);
    const res = await POST(
      new Request("http://localhost/api/epost/webhook", {
        method: "POST",
        headers: { "svix-id": id, "svix-timestamp": String(Math.floor(tid.getTime() / 1000)), "svix-signature": signatur },
        body: MOTTATT.replace("re_1", "re_2"),
      })
    );
    expect(res.status).toBe(401);
    expect(mottaMock).not.toHaveBeenCalled();
  });

  it("hopper over andre hendelser enn mottatt e-post", async () => {
    const res = await kall(JSON.stringify({ type: "email.delivered", created_at: "x", data: { email_id: "re_9" } }));
    expect(res.status).toBe(200);
    expect(mottaMock).not.toHaveBeenCalled();
  });

  it("svarer 500 når mottaket feiler, så Resend prøver igjen", async () => {
    mottaMock.mockRejectedValue(new Error("database nede"));
    expect((await kall(MOTTATT)).status).toBe(500);
  });

  it("svarer 503 når mottak ikke er satt opp", async () => {
    delete process.env.RESEND_WEBHOOK_SECRET;
    expect((await kall(MOTTATT)).status).toBe(503);
    expect(mottaMock).not.toHaveBeenCalled();
  });
});
