import { describe, it, expect, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("./actions", () => ({
  opprettOnskeAction: vi.fn(),
  byttStemmeAction: vi.fn(),
  settOnskeStatusAction: vi.fn(),
  slettOnskeAction: vi.fn(),
}));

import OnskePanel, { type OnskeKort } from "./OnskePanel";

function onske(id: number, felter: Partial<OnskeKort>): OnskeKort {
  return {
    id, tittel: `Ønske ${id}`, beskrivelse: null, type: "onske", status: "ny", svar: null, opprettet: "2026-12-10T09:00:00.000Z",
    forfatter: { id: 2, navn: "Ola" }, stemmer: 1, harStemt: false, erMitt: false, ...felter,
  };
}

const onsker = [
  onske(1, { tittel: "Eksport til Excel", beskrivelse: "Av timelisten", stemmer: 2, harStemt: true }),
  onske(2, { tittel: "Knappen virker ikke", type: "feil", status: "planlagt", svar: "Kommer i januar", erMitt: true }),
  onske(3, { tittel: "Mørk modus", status: "ferdig", forfatter: null }),
];

const tegn = (erEier: boolean) => renderToStaticMarkup(createElement(OnskePanel, { onsker, erEier }));

describe("OnskePanel", () => {
  it("har skjema for å sende inn, og viser ønskene med hvem, støtte og status", () => {
    const html = tegn(false);
    expect(html).toContain("Hva ønsker du deg?");
    expect(html).toContain("Send inn");
    expect(html).toContain("Eksport til Excel");
    expect(html).toContain("Av timelisten");
    expect(html).toContain("Ola · 10.12.2026");
    expect(html).toContain('aria-label="Fjern støtten fra «Eksport til Excel»"');
    expect(html).toContain('aria-label="Støtt «Knappen virker ikke»"');
    expect(html).toContain("Planlagt");
    expect(html).toContain("Kommer i januar");
    expect(html).toContain("Feil");
  });

  it("legger ferdige og avviste i en egen del", () => {
    const html = tegn(false);
    expect(html.indexOf("Ferdig og avsluttet")).toBeGreaterThan(html.indexOf("Knappen virker ikke"));
    expect(html.indexOf("Mørk modus")).toBeGreaterThan(html.indexOf("Ferdig og avsluttet"));
  });

  it("lar bare eiere sette status, og lar deg slette dine egne", () => {
    const ansatt = tegn(false);
    expect(ansatt).not.toContain("Status for «");
    expect(ansatt).toContain('aria-label="Slett «Knappen virker ikke»"');
    expect(ansatt).not.toContain('aria-label="Slett «Eksport til Excel»"');
    const eier = tegn(true);
    expect(eier).toContain('aria-label="Status for «Eksport til Excel»"');
    expect(eier).toContain('aria-label="Slett «Eksport til Excel»"');
  });

  it("sier fra når ingen har sendt inn noe", () => {
    expect(renderToStaticMarkup(createElement(OnskePanel, { onsker: [], erEier: false }))).toContain("Ingen ønsker ennå.");
  });
});
