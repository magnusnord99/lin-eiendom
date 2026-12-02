import { describe, it, expect, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("./actions", () => ({
  settTilgjengelighetAction: vi.fn(),
  fjernTilgjengelighetAction: vi.fn(),
  slettTilgjengelighetAction: vi.fn(),
  opprettArbeidshendelseAction: vi.fn(),
  slettArbeidshendelseAction: vi.fn(),
}));

import KalenderGrid, { type KalenderOppgave } from "./KalenderGrid";

// Uke 49 i 2026: mandag 30. november til søndag 6. desember.
const uke = ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"];

function oppgave(felter: Partial<KalenderOppgave>): KalenderOppgave {
  return {
    id: 1, tittel: "Male stue", eiendomId: 1, eiendomTittel: "KJV12", delprosjektNavn: null, status: "apen",
    start: null, frist: null, fra: "2026-12-01", til: "2026-12-01", forfalt: false, ansvarlige: [], ...felter,
  };
}

type Tilg = { id: number; brukerId: number; brukerNavn: string; dato: string; status: "ledig" | "ikke_ledig"; fraKl: string | null; tilKl: string | null };

function tegn(oppgaver: KalenderOppgave[], tilgjengelighet: Tilg[] = []) {
  return renderToStaticMarkup(
    createElement(KalenderGrid, {
      anker: "2026-12-02", initialVisning: "uke", gridDatoer: uke, boliger: [], tilgjengelighet,
      arbeidshendelser: [], oppgaver, ledigTelling: {}, naavaerendeBrukerId: 1,
    })
  );
}
const antall = (html: string, tekst: string) => html.split(tekst).length - 1;

describe("KalenderGrid med oppgaver", () => {
  it("viser en oppgave på hver dag fra start til ferdig, og merker ferdigdagen", () => {
    const html = tegn([oppgave({ start: "2026-12-01", frist: "2026-12-03", fra: "2026-12-01", til: "2026-12-03", status: "pagar" })]);
    expect(antall(html, "Male stue – KJV12")).toBe(3);
    expect(antall(html, "✓ ")).toBe(1);
    expect(html).toContain("bg-blue-100");
  });

  it("skiller planlagte oppgaver fra de som er over ferdigdato, og viser hvor mange flere det er", () => {
    const html = tegn([
      oppgave({ id: 1, tittel: "A" }),
      oppgave({ id: 2, tittel: "B", forfalt: true, frist: "2026-12-01" }),
      oppgave({ id: 3, tittel: "C" }),
      oppgave({ id: 4, tittel: "D" }),
      oppgave({ id: 5, tittel: "E" }),
    ]);
    expect(html).toContain("bg-slate-200");
    expect(html).toContain("bg-red-100");
    expect(html).toContain("+2 oppgaver");
    expect(html).not.toContain("E – KJV12");
  });

  it("viser kalenderen uten oppgaver som før", () => {
    const html = tegn([]);
    expect(html).not.toContain("oppgaver<");
    expect(html).toContain("Oppgave pågår");
  });

  it("viser tilgjengelighet med navn og status i klartekst, ikke som prikker", () => {
    const html = tegn([], [
      { id: 1, brukerId: 1, brukerNavn: "Magnus", dato: "2026-12-04", status: "ikke_ledig", fraKl: null, tilKl: null },
      { id: 2, brukerId: 2, brukerNavn: "Oskar", dato: "2026-12-04", status: "ledig", fraKl: "09:00", tilKl: "16:00" },
    ]);
    expect(html).toContain('title="Magnus ikke ledig"');
    expect(html).toContain('title="Oskar ledig 09:00–16:00"');
    expect(html).toContain("bg-emerald-100");
    expect(html).toContain("bg-slate-100");
    expect(html).not.toContain("(ring)");
  });
});
