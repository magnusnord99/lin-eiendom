import { describe, it, expect } from "vitest";
import type { OppgaveKort } from "@/lib/oppgave";
import { manedsRutenett, tilKalenderOppgaver } from "./kalenderOppgaver";

function kort(id: number, felter: Partial<OppgaveKort>): OppgaveKort {
  return {
    id, eiendomId: 1, eiendomTittel: "KJV12", tittel: `Oppgave ${id}`, beskrivelse: null, delprosjektId: null,
    delprosjektNavn: null, ansvarlige: [], estimerteTimer: null, estimertKostnad: null, start: null, frist: null, status: "apen", ...felter,
  };
}

describe("manedsRutenett", () => {
  it("gir hele uker fra mandag til søndag rundt måneden", () => {
    const datoer = manedsRutenett("2026-12-14");
    expect(datoer[0]).toBe("2026-11-30");
    expect(datoer[datoer.length - 1]).toBe("2027-01-03");
    expect(datoer).toHaveLength(35);
  });
});

describe("tilKalenderOppgaver", () => {
  const liste = [
    kort(1, { start: "2026-12-01", frist: "2026-12-03", estimerteTimer: 6, ansvarlige: [{ id: 7, navn: "Ola" }] }),
    kort(2, { frist: "2026-11-01", estimerteTimer: 40 }),
    kort(3, { status: "ferdig", start: "2026-12-01", frist: "2026-12-02" }),
    kort(4, {}),
  ];

  it("gir stripene som har en dag i de viste ukene, med periode og forfalt-merke", () => {
    const { oppgaver } = tilKalenderOppgaver(liste, "2026-12-02", "2026-11-30", "2027-01-03");
    expect(oppgaver.map((o) => o.id)).toEqual([1]);
    expect(oppgaver[0]).toMatchObject({ fra: "2026-12-01", til: "2026-12-03", forfalt: false, estimerteTimer: 6, ansvarlige: [{ id: 7, navn: "Ola" }] });
  });

  it("legger uferdige oppgaver utenfor ukene til side for planleggingen, og hopper over ferdige", () => {
    const { andre } = tilKalenderOppgaver(liste, "2026-12-02", "2026-11-30", "2027-01-03");
    expect(andre.map((o) => o.id)).toEqual([2, 4]);
    expect(andre[0]).toEqual({ id: 2, tittel: "Oppgave 2", start: null, frist: "2026-11-01", estimerteTimer: 40, ansvarligIder: [] });
  });
});
