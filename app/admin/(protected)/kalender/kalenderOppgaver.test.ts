import { describe, it, expect } from "vitest";
import type { OppgaveKort } from "@/lib/oppgave";
import { manedsRutenett, tilKalenderOppgaver } from "./kalenderOppgaver";

function kort(id: number, felter: Partial<OppgaveKort>): OppgaveKort {
  return {
    id, eiendomId: 1, eiendomTittel: "KJV12", tittel: `Oppgave ${id}`, beskrivelse: null, delprosjektId: null,
    delprosjektNavn: null, ansvarlige: [], estimerteTimer: null, estimertKostnad: null, start: null, frist: null, status: "apen", pauset: false, pauseTil: null, pauseFra: null, prosentFerdig: 0, ekstern: false, firma: null, avhengerAv: [], ...felter,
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
    expect(andre[0]).toEqual({ id: 2, tittel: "Oppgave 2", start: null, frist: "2026-11-01", estimerteTimer: 40, prosentFerdig: 0, ansvarligIder: [], pauset: false, pauseTil: null, pauseFra: null, ekstern: false });
  });

  it("tar med pause og hva oppgaven venter på", () => {
    const venter = kort(8, {
      start: "2026-12-01", frist: "2026-12-03", pauset: true, pauseTil: "2026-12-05",
      avhengerAv: [
        { id: 1, tittel: "Lekte", status: "apen", frist: "2026-12-02" },
        { id: 2, tittel: "Rive", status: "ferdig", frist: null },
      ],
    });
    const utenfor = kort(9, { pauset: true, estimerteTimer: 4 });
    const { oppgaver, andre } = tilKalenderOppgaver([venter, utenfor], "2026-12-02", "2026-11-30", "2027-01-03");
    expect(oppgaver[0]).toMatchObject({ paPause: true, pauset: true, pauseTil: "2026-12-05", venterPa: ["Lekte"], starterForTidlig: ["Lekte"] });
    expect(andre[0]).toMatchObject({ id: 9, pauset: true, pauseTil: null });
    expect(tilKalenderOppgaver([venter], "2026-12-05", "2026-11-30", "2027-01-03").oppgaver[0].paPause).toBe(false);
  });

  it("tar med at en oppgave gjøres av et eksternt firma", () => {
    const { oppgaver, andre } = tilKalenderOppgaver(
      [kort(1, { start: "2026-12-01", frist: "2026-12-03", ekstern: true, firma: "Rørlegger Hansen AS" }), kort(2, { ekstern: true })],
      "2026-12-02", "2026-11-30", "2027-01-03"
    );
    expect(oppgaver[0]).toMatchObject({ ekstern: true, firma: "Rørlegger Hansen AS" });
    expect(andre[0]).toMatchObject({ id: 2, ekstern: true });
  });
});
