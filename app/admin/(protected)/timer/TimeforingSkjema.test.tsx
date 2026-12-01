import { describe, it, expect, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { TimeforingGrunnlag } from "@/lib/timeregistrering";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/app/admin/(protected)/boliger/[id]/delprosjekter/actions", () => ({ slettTimeregistreringAction: vi.fn() }));
vi.mock("./actions", () => ({ forTimerAction: vi.fn() }));

import TimeforingSkjema from "./TimeforingSkjema";

const kjv = { id: 1, tittel: "KJV12", delprosjekter: [{ id: 10, navn: "Bad" }, { id: 11, navn: "Kjøkken" }] };
const blikk = { id: 2, tittel: "Blikkboksen", delprosjekter: [{ id: 20, navn: "Stue" }] };
const sist = { id: 5, dato: "2026-11-30", antallTimer: 4.5, beskrivelse: "Fliser", delprosjektId: 10, delprosjektNavn: "Bad", eiendomId: 1, eiendomTittel: "KJV12" };

function tegn(grunnlag: TimeforingGrunnlag, startHus?: string) {
  return renderToStaticMarkup(createElement(TimeforingSkjema, { grunnlag, iDag: "2026-12-01", startHus }));
}
const valgt = (html: string, tekst: string) => html.includes(`aria-pressed="true"`) && new RegExp(`aria-pressed="true"[^>]*>${tekst}<`).test(html);

describe("TimeforingSkjema", () => {
  it("forhåndsvelger hus og prosjekt fra forrige føring, og dagen i dag", () => {
    const html = tegn({ eiendommer: [kjv, blikk], mine: [sist], timerDenneUken: 4.5 });
    expect(valgt(html, "KJV12")).toBe(true);
    expect(valgt(html, "Bad")).toBe(true);
    expect(valgt(html, "I dag")).toBe(true);
    expect(html).toContain("Samme som sist, i dag");
    expect(html).toContain("4,5 t på Bad (KJV12) – Fliser");
    expect(html).toContain("Denne uken: 4,5 t");
    expect(html).toContain("I går – Fliser");
    expect(html).toContain("Velg antall timer");
  });

  it("skjuler husvalget når bare ett hus har prosjekter, og ber om prosjekt når ingenting er ført før", () => {
    const html = tegn({ eiendommer: [kjv], mine: [], timerDenneUken: 0 });
    expect(html).toContain("Prosjekt på KJV12");
    expect(html).not.toContain(">Hus<");
    expect(html).not.toContain("Samme som sist");
    expect(html).toContain("Velg prosjekt");
    expect(html).toContain("Du har ikke ført timer ennå.");
  });

  it("åpner på huset fra adressen og velger prosjektet når huset bare har ett", () => {
    const html = tegn({ eiendommer: [kjv, blikk], mine: [sist], timerDenneUken: 0 }, "2");
    expect(valgt(html, "Blikkboksen")).toBe(true);
    expect(valgt(html, "Stue")).toBe(true);
  });
});
