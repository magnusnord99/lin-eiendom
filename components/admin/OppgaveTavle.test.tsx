import { describe, it, expect, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { OppgaveKort } from "@/lib/oppgave";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/app/admin/(protected)/oppgaver/actions", () => ({
  opprettOppgaveAction: vi.fn(),
  oppdaterOppgaveAction: vi.fn(),
  settOppgaveStatusAction: vi.fn(),
  settOppgavePauseAction: vi.fn(),
  settOppgaveFremdriftAction: vi.fn(),
  slettOppgaveAction: vi.fn(),
}));

vi.mock("@/app/admin/(protected)/kalender/actions", () => ({
  settTilgjengelighetAction: vi.fn(),
  fjernTilgjengelighetAction: vi.fn(),
  slettTilgjengelighetAction: vi.fn(),
  opprettArbeidshendelseAction: vi.fn(),
  slettArbeidshendelseAction: vi.fn(),
  settOppgaveDatoerAction: vi.fn(),
  settPauseAction: vi.fn(),
  flyttTilgjengelighetKantAction: vi.fn(),
  gjenopprettTilgjengelighetAction: vi.fn(),
}));

import OppgaveTavle from "./OppgaveTavle";
import { manedsRutenett } from "@/app/admin/(protected)/kalender/kalenderOppgaver";

function oppgave(id: number, felter: Partial<OppgaveKort>): OppgaveKort {
  return {
    id, eiendomId: 1, eiendomTittel: "Spjelkavika", tittel: `Oppgave ${id}`, beskrivelse: null, delprosjektId: null,
    delprosjektNavn: null, ansvarlige: [], estimerteTimer: null, estimertKostnad: null, start: null, frist: null, status: "apen", pauset: false, pauseTil: null, pauseFra: null, prosentFerdig: 0, ekstern: false, firma: null, avhengerAv: [], ...felter,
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

  describe("kalendervisning", () => {
    const kalender = {
      sti: "/admin/oppgaver", anker: "2026-12-02", visning: "maned" as const, modus: "vanlig" as const,
      gridDatoer: manedsRutenett("2026-12-02"), boliger: [], tilgjengelighet: [], arbeidshendelser: [], ledigTelling: {}, naavaerendeBrukerId: 1,
    };
    const iDesember = [
      oppgave(5, { tittel: "Legge gulv", start: "2026-12-01", frist: "2026-12-03" }),
      oppgave(6, { tittel: "Rive vegg", eiendomId: 2, eiendomTittel: "Moa", start: "2026-12-08", frist: "2026-12-09" }),
    ];

    it("tilbyr kalender som tredje visning når siden har kalenderdata", () => {
      expect(tegn({ kalender })).toContain(">Kalender</button>");
      expect(tegn({})).not.toContain(">Kalender</button>");
    });

    it("viser de filtrerte oppgavene som striper i kalenderen i stedet for tavla", () => {
      const html = tegn({ kalender, oppgaver: iDesember, start: { visning: "kalender", hus: "2" } });
      expect(html).toContain('data-stripe="oppgave-6"');
      expect(html).not.toContain('data-stripe="oppgave-5"');
      expect(html).not.toContain('<section aria-label="Pågår"');
    });

    it("blar i kalenderen på samme side, med filtrene i behold", () => {
      const html = tegn({ kalender, oppgaver: iDesember, start: { visning: "kalender", hus: "2" } });
      expect(html).toContain('href="/admin/oppgaver?hus=2&amp;visning=kalender&amp;dato=2027-01-01"');
      expect(html).not.toContain('href="/admin/kalender');
    });
  });

  describe("pause og avhengigheter", () => {
    const lekte = oppgave(10, { tittel: "Lekte", frist: "2026-12-18" });
    const gipse = oppgave(11, { tittel: "Gipse", start: "2026-12-17", avhengerAv: [{ id: 10, tittel: "Lekte", status: "apen", frist: "2026-12-18" }] });
    const liste = oppgave(12, { tittel: "Listverk", status: "pagar", pauset: true, pauseTil: "2026-12-19" });

    it("viser at en oppgave er på pause og til når, med knapp for å ta den opp igjen", () => {
      const html = tegn({ oppgaver: [lekte, liste] });
      expect(html).toContain("På pause til 19.12.2026");
      expect(html).toContain('aria-label="Gjenoppta «Listverk»"');
      expect(html).toContain('aria-label="Sett «Lekte» på pause"');
      expect(tegn({ oppgaver: [{ ...liste, pauseTil: null }] })).toContain(">På pause<");
    });

    it("regner pausen som over når dagen er kommet", () => {
      const html = tegn({ oppgaver: [liste], iDag: "2026-12-19" });
      expect(html).not.toContain("På pause til");
      expect(html).toContain('aria-label="Sett «Listverk» på pause"');
    });

    it("viser hva en oppgave venter på, og varsler når den starter for tidlig", () => {
      const html = tegn({ oppgaver: [lekte, gipse] });
      expect(html).toContain("Venter på: Lekte");
      expect(html).toContain("Starter før «Lekte» er ferdig (18.12.2026)");
      const ferdig = tegn({ oppgaver: [{ ...lekte, status: "ferdig" }, { ...gipse, avhengerAv: [{ id: 10, tittel: "Lekte", status: "ferdig", frist: "2026-12-18" }] }] });
      expect(ferdig).not.toContain("data-venter-merke");
    });

    it("gir oppgaver som venter et eget merke, og ikke oppgavene de venter på", () => {
      const html = tegn({ oppgaver: [lekte, gipse] });
      expect(html.split("data-venter-merke").length - 1).toBe(1);
      expect(html.indexOf("data-venter-merke")).toBeGreaterThan(html.indexOf(">Gipse<"));
    });

    it("legger det som kan gjøres nå øverst, så det som venter, så det som er på pause", () => {
      const html = tegn({ oppgaver: [{ ...liste, status: "apen" }, gipse, lekte] });
      const plass = (tittel: string) => html.indexOf(`>${tittel}</button>`);
      expect(plass("Lekte")).toBeLessThan(plass("Gipse"));
      expect(plass("Gipse")).toBeLessThan(plass("Listverk"));
    });

    it("kan vise bare det som kan gjøres nå, eller bare det som venter", () => {
      const alle = [lekte, gipse, liste];
      expect(tegn({ oppgaver: alle })).toContain('aria-label="Vis"');
      const klare = tegn({ oppgaver: alle, start: { vis: "klare" } });
      expect(klare).toContain(">Lekte</button>");
      expect(klare).not.toContain(">Gipse</button>");
      expect(klare).not.toContain(">Listverk</button>");
      const venter = tegn({ oppgaver: alle, start: { vis: "venter" } });
      expect(venter).toContain(">Gipse</button>");
      expect(venter).not.toContain(">Lekte</button>");
      const pause = tegn({ oppgaver: alle, start: { vis: "pause" } });
      expect(pause).toContain(">Listverk</button>");
      expect(pause).not.toContain(">Gipse</button>");
    });
  });

  it("har en skyver for prosent ferdig på uferdige oppgaver, med timer igjen", () => {
    const html = tegn({
      oppgaver: [
        oppgave(1, { tittel: "Sparkle", status: "pagar", estimerteTimer: 10, prosentFerdig: 40 }),
        oppgave(2, { tittel: "Pusse", estimerteTimer: null, prosentFerdig: 20 }),
        oppgave(3, { tittel: "Rive", status: "ferdig", estimerteTimer: 5, prosentFerdig: 60 }),
      ],
    });
    expect(html).toContain('aria-label="Prosent ferdig for «Sparkle»"');
    expect(html).toContain("40 % ferdig · 6 t igjen");
    expect(html).toContain('aria-label="Prosent ferdig for «Pusse»"');
    expect(html).toContain("20 % ferdig");
    expect(html).not.toContain("Prosent ferdig for «Rive»");
    const liste = tegn({ start: { visning: "liste" }, oppgaver: [oppgave(1, { tittel: "Sparkle", estimerteTimer: 10, prosentFerdig: 40 })] });
    expect(liste).toContain("40 % ferdig · 6 t igjen");
  });

  it("merker oppgaver et eksternt firma gjør med firmanavnet, uten timer", () => {
    const html = tegn({
      oppgaver: [oppgave(1, { tittel: "Bytte rør", ekstern: true, firma: "Rørlegger Hansen AS" }), oppgave(2, { tittel: "Male", estimerteTimer: 8 })],
    });
    expect(html.split("data-ekstern").length - 1).toBe(1);
    expect(html).toContain("Ekstern: Rørlegger Hansen AS");
  });
});
