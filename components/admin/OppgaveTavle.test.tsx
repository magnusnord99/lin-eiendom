import { describe, it, expect, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { OppgaveKort } from "@/lib/oppgave";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/app/admin/(protected)/oppgaver/actions", () => ({
  opprettOppgaveAction: vi.fn(),
  oppdaterOppgaveAction: vi.fn(),
  settOppgaveStatusAction: vi.fn(),
  slettOppgaveAction: vi.fn(),
}));

import OppgaveTavle from "./OppgaveTavle";

function oppgave(id: number, felter: Partial<OppgaveKort>): OppgaveKort {
  return {
    id, eiendomId: 1, eiendomTittel: "Spjelkavika", tittel: `Oppgave ${id}`, beskrivelse: null, delprosjektId: null,
    delprosjektNavn: null, ansvarlige: [], estimerteTimer: null, estimertKostnad: null, start: null, frist: null, status: "apen", ...felter,
  };
}

const eiendommer = [
  { id: 1, tittel: "Spjelkavika", delprosjekter: [{ id: 10, navn: "Bad" }, { id: 11, navn: "Kjøkken" }] },
  { id: 2, tittel: "Moa", delprosjekter: [] },
];
const oppgaver = [
  oppgave(1, { tittel: "Flislegge", delprosjektId: 10, delprosjektNavn: "Bad", status: "ferdig" }),
  oppgave(2, { tittel: "Fuge", delprosjektId: 10, delprosjektNavn: "Bad", start: "2025-12-28", frist: "2026-01-01" }),
  oppgave(3, { tittel: "Montere benk", delprosjektId: 11, delprosjektNavn: "Kjøkken", status: "pagar" }),
  oppgave(4, { tittel: "Male stue", eiendomId: 2, eiendomTittel: "Moa" }),
];

function tegn(props: Partial<Parameters<typeof OppgaveTavle>[0]>) {
  return renderToStaticMarkup(createElement(OppgaveTavle, { eiendommer, brukere: [{ id: 1, navn: "Magnus" }], oppgaver, iDag: "2026-12-01", ...props }));
}

describe("OppgaveTavle", () => {
  it("viser fremdrift per hus og alle oppgaver i tre kolonner når alle hus er valgt", () => {
    const html = tegn({});
    expect(html).toContain("Fremdrift per hus");
    expect(html).toContain("1 av 3 ferdig · 1 pågår");
    expect(html).toContain("1 forfalt");
    for (const farge of ["bg-slate-50", "bg-blue-50", "bg-green-50", "!border-l-red-500"]) expect(html).toContain(farge);
    expect(html).toContain("Start 28.12.2025");
    expect(html).toContain("Forfalt 01.01.2026");
    for (const tittel of ["Flislegge", "Fuge", "Montere benk", "Male stue"]) expect(html).toContain(tittel);
    for (const kolonne of ["Ikke startet", "Pågår", "Ferdig"]) expect(html).toContain(`<section aria-label="${kolonne}"`);
  });

  it("viser bare oppgavene i valgt hus og prosjekt, med fremdrift per prosjekt", () => {
    const html = tegn({ start: { hus: "1", prosjekt: "10" } });
    expect(html).toContain("Fremdrift per prosjekt i Spjelkavika");
    expect(html).toContain("1 av 2 ferdig");
    expect(html).toContain("Fuge");
    expect(html).not.toContain("Montere benk");
    expect(html).not.toContain("Male stue");
  });

  it("grupperer listevisningen og skjuler ferdige oppgaver til de bes om", () => {
    const html = tegn({ start: { visning: "liste" }, laastEiendomId: 1, eiendommer: [eiendommer[0]], oppgaver: oppgaver.slice(0, 3) });
    expect(html).toContain("Vis ferdige oppgaver");
    expect(html).toContain("Fremdrift per prosjekt");
    expect(html).not.toContain('aria-label="Hus"');
    expect(html).toContain("Fuge");
    expect(html).not.toContain(">Flislegge<");
  });

  it("faller tilbake til alle hus når adressen peker på et hus som ikke finnes", () => {
    expect(tegn({ start: { hus: "999", prosjekt: "10" } })).toContain("Fremdrift per hus");
  });

  it("har husvelger i filteret bare på siden for alle hus", () => {
    expect(tegn({})).toContain('aria-label="Hus"');
    expect(tegn({ laastEiendomId: 1, eiendommer: [eiendommer[0]] })).not.toContain('aria-label="Hus"');
  });
});
