import { describe, it, expect, vi } from "vitest";

vi.mock("next-auth", () => ({ getServerSession: vi.fn().mockResolvedValue(null) }));

import { NextRequest } from "next/server";
import { POST, DELETE } from "./route";

describe("/api/logo", () => {
  it("krever innlogging for å bytte logo", async () => {
    const res = await POST(new NextRequest("http://localhost/api/logo", { method: "POST" }));
    expect(res.status).toBe(401);
  });

  it("krever innlogging for å fjerne logoen", async () => {
    const res = await DELETE();
    expect(res.status).toBe(401);
  });
});
