import { describe, it, expect } from "vitest";
import { createTestDb } from "../tests/helpers/testDb";
import { hentLogo, hentLogoOppdatert, lagreLogo, slettLogo, LOGO_FOR_STOR, LOGO_MAKS_BYTES, LOGO_UGYLDIG_FORMAT } from "./logo";

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 9, 9]);

describe("logo", () => {
  it("har ingen lagret logo før noen har lastet opp", async () => {
    const prisma = await createTestDb();
    expect(await hentLogo(prisma)).toBeNull();
    expect(await hentLogoOppdatert(prisma)).toBeNull();
  });

  it("lagrer, erstatter og fjerner logoen", async () => {
    const prisma = await createTestDb();

    await lagreLogo(prisma, PNG);
    const forste = await hentLogo(prisma);
    expect(forste?.mimeType).toBe("image/png");
    expect(forste?.bytes.equals(PNG)).toBe(true);

    await lagreLogo(prisma, JPEG);
    const andre = await hentLogo(prisma);
    expect(andre?.mimeType).toBe("image/jpeg");
    expect(andre?.bytes.equals(JPEG)).toBe(true);
    expect(await prisma.logo.count()).toBe(1);

    await slettLogo(prisma);
    expect(await hentLogo(prisma)).toBeNull();
    await slettLogo(prisma); // tåler at det ikke finnes noen logo
  });

  it("avviser filer som ikke er bilder, og for store filer", async () => {
    const prisma = await createTestDb();
    await expect(lagreLogo(prisma, Buffer.from("<svg onload=alert(1)>"))).rejects.toThrow(LOGO_UGYLDIG_FORMAT);
    await expect(lagreLogo(prisma, Buffer.concat([PNG, Buffer.alloc(LOGO_MAKS_BYTES)]))).rejects.toThrow(LOGO_FOR_STOR);
    expect(await hentLogo(prisma)).toBeNull();
  });
});
