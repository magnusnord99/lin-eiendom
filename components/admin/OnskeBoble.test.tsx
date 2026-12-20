import { describe, it, expect, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }), usePathname: () => "/admin/oppgaver" }));
vi.mock("@/app/admin/(protected)/onsker/actions", () => ({ opprettOnskeAction: vi.fn() }));

import OnskeBoble, { medSide } from "./OnskeBoble";

describe("OnskeBoble", () => {
  it("er en fast knapp nederst som er lukket til den trykkes på", () => {
    const html = renderToStaticMarkup(createElement(OnskeBoble));
    expect(html).toContain('aria-label="Gi tilbakemelding"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain("fixed");
    expect(html).not.toContain("Hva ønsker du deg?");
  });

  it("viser skjemaet og lenke til alle ønsker når den er åpen", () => {
    const html = renderToStaticMarkup(createElement(OnskeBoble, { apenFraStart: true }));
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain("Hva ønsker du deg?");
    expect(html).toContain("Noe virker ikke");
    expect(html).toContain("Send inn");
    expect(html).toContain('href="/admin/onsker"');
  });

  it("legger ved hvilken side tilbakemeldingen ble sendt fra", () => {
    expect(medSide("Knappen virker ikke", "/admin/oppgaver")).toBe("Knappen virker ikke\n\nSendt fra /admin/oppgaver");
    expect(medSide("  ", "/admin/timer")).toBe("Sendt fra /admin/timer");
  });
});
