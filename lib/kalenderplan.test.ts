import { describe, it, expect } from "vitest";
import { fordelTimer, kapasitetTimer, byggDagPlaner, byggPersonSerier, oppsummer, tellUtenfor, formaterTimer, IKKE_TILDELT } from "./kalenderplan";
import { dagerMellom } from "./kalenderstriper";

const o = (f: Partial<Parameters<typeof fordelTimer>[0]>) => ({ id: 1, tittel: "Male", start: "2026-12-14", frist: "2026-12-18", estimerteTimer: 10, ansvarligIder: [1], ...f });
const t = (brukerId: number, dato: string, f: Partial<{ status: "ledig" | "ikke_ledig"; fraKl: string | null; tilKl: string | null }> = {}) => ({ brukerId, dato, status: "ledig" as const, fraKl: null, tilKl: null, ...f });
const desember = dagerMellom("2026-12-01", "2026-12-31");

describe("fordelTimer", () => {
  it("fordeler hele estimatet fra i dag til ferdig", () => {
    const f = fordelTimer(o({}), "2026-12-17");
    expect(f).toMatchObject({ type: "fordelt", dager: ["2026-12-17", "2026-12-18"], timerPerDag: 5, timerPerPersonPerDag: 5 });
  });
  it("bruker start når den ligger frem i tid, og deler på ansvarlige", () => {
    const f = fordelTimer(o({ ansvarligIder: [1, 2, 2] }), "2026-12-01");
    expect(f).toMatchObject({ type: "fordelt", timerPerDag: 2, personer: [1, 2], timerPerPersonPerDag: 1 });
  });
  it("sender timer uten ansvarlig til ikke tildelt", () => {
    expect(fordelTimer(o({ ansvarligIder: [] }), "2026-12-14")).toMatchObject({ personer: [IKKE_TILDELT] });
  });
  it("holder oppgaver utenfor når de mangler estimat, periode eller er forfalt", () => {
    expect(fordelTimer(o({ estimerteTimer: null }), "2026-12-14").type).toBe("uten_estimat");
    expect(fordelTimer(o({ start: null }), "2026-12-14").type).toBe("uten_periode");
    expect(fordelTimer(o({ frist: null }), "2026-12-14").type).toBe("uten_periode");
    expect(fordelTimer(o({}), "2026-12-19").type).toBe("forfalt");
    expect(fordelTimer(o({}), "2026-12-18").type).toBe("fordelt");
  });
});

describe("prosent ferdig i planen", () => {
  it("fordeler bare timene som er igjen", () => {
    const f = fordelTimer(o({ prosentFerdig: 50 }), "2026-12-17");
    expect(f).toMatchObject({ type: "fordelt", timerPerDag: 2.5, timerPerPersonPerDag: 2.5 });
  });
  it("teller timene som er igjen på oppgaver som ikke fordeles", () => {
    expect(tellUtenfor([o({ start: null, prosentFerdig: 50 })], "2026-12-14").utenPeriode).toEqual({ antall: 1, timer: 5 });
  });
});

describe("kapasitetTimer", () => {
  it("følger regnereglene", () => {
    expect(kapasitetTimer(t(1, "2026-12-14"))).toBe(8);
    expect(kapasitetTimer(t(1, "2026-12-14", { fraKl: "16:00", tilKl: "20:30" }))).toBe(4.5);
    expect(kapasitetTimer(t(1, "2026-12-14", { status: "ikke_ledig" }))).toBe(0);
    expect(kapasitetTimer(t(1, "2026-12-14", { status: "ikke_ledig", fraKl: "08:00", tilKl: "11:00" }))).toBe(5);
    expect(kapasitetTimer(t(1, "2026-12-14", { status: "ikke_ledig", fraKl: "00:00", tilKl: "23:00" }))).toBe(0);
    expect(kapasitetTimer(undefined)).toBeNull();
  });
});

describe("byggDagPlaner", () => {
  it("summerer per dag og person og merker overbooking bare mot kjent kapasitet", () => {
    const planer = byggDagPlaner(
      [o({ id: 1, estimerteTimer: 50 }), o({ id: 2, tittel: "Gulv", estimerteTimer: 10, ansvarligIder: [2] })],
      [t(1, "2026-12-14"), t(1, "2026-12-15", { status: "ikke_ledig" })],
      dagerMellom("2026-12-14", "2026-12-20"), "2026-12-14");
    const man = planer.get("2026-12-14")!;
    expect(man.timer).toBeCloseTo(12);
    expect(man.personer.find((p) => p.brukerId === 1)).toMatchObject({ planlagt: 10, kapasitet: 8, overbooket: true, oppgaver: [{ id: 1, tittel: "Male", timer: 10 }] });
    expect(man.personer.find((p) => p.brukerId === 2)).toMatchObject({ planlagt: 2, kapasitet: null, overbooket: false });
    expect(man.overbooket).toBe(true);
    expect(planer.get("2026-12-16")!.overbooket).toBe(false);
    expect(planer.get("2026-12-19")).toMatchObject({ timer: 0, personer: [] });
    expect(man.personer[0].oppgaver).toEqual([{ id: 1, tittel: "Male", timer: 10 }]);
  });
  it("mister ikke timer: 10 timer på 3 dager og 3 personer blir 10", () => {
    const planer = byggDagPlaner([o({ start: "2026-12-30", frist: "2027-01-01", ansvarligIder: [1, 2, 3] })], [], dagerMellom("2026-12-28", "2027-01-03"), "2026-12-01");
    const sum = [...planer.values()].reduce((a, d) => a + d.timer, 0);
    expect(sum).toBeCloseTo(10, 9);
  });
});

describe("oppsummer", () => {
  it("teller bare timene som faller i perioden", () => {
    const s = oppsummer([o({ start: "2026-12-30", frist: "2027-01-02", estimerteTimer: 8 })], [], desember, "2026-12-01");
    expect(s.timer).toBeCloseTo(4);
    expect(s.arbeidsdager).toBe(2);
    expect(s.snittPerArbeidsdag).toBeCloseTo(2);
  });
  it("regner differanse bare på dager med kjent kapasitet", () => {
    const s = oppsummer([o({ estimerteTimer: 20 })], [t(1, "2026-12-14"), t(1, "2026-12-15"), t(1, "2026-12-16", { status: "ikke_ledig" })], desember, "2026-12-14");
    const p = s.personer.find((x) => x.brukerId === 1)!;
    expect(p).toMatchObject({ planlagt: 20, ledigeDager: 2, kapasitet: 16, differanse: 4, paaDagerUtenMarkering: 8, overbookedeDager: 1 });
    expect(p.snittPerLedigDag).toBeCloseTo(6);
  });
  it("tar med personer som bare har ledig-markering, og skiller ut ikke tildelt", () => {
    const s = oppsummer([o({ ansvarligIder: [] })], [t(7, "2026-12-14")], desember, "2026-12-14");
    expect(s.ikkeTildelt).toBeCloseTo(10);
    expect(s.personer.map((p) => p.brukerId)).toEqual([7]);
    expect(s.personer[0].snittPerLedigDag).toBe(0);
  });
  it("lister det som ikke er med", () => {
    const s = oppsummer([o({ id: 1, estimerteTimer: null }), o({ id: 2, start: null, estimerteTimer: 6 }), o({ id: 3, frist: "2026-12-10", start: "2026-12-01", estimerteTimer: 4 })], [], desember, "2026-12-14");
    expect(s.utenfor).toEqual({ utenEstimat: { antall: 1 }, utenPeriode: { antall: 1, timer: 6 }, forfalt: { antall: 1, timer: 4 }, pauset: { antall: 0, timer: 0 }, ekstern: { antall: 0 } });
    expect(s.timer).toBe(0);
    expect(s.snittPerArbeidsdag).toBeNull();
  });
});

describe("dager som er passert", () => {
  it("teller ikke kapasitet eller ledige dager før i dag, siden timene bare fordeles fremover", () => {
    const s = oppsummer(
      [o({ start: "2026-12-10", frist: "2026-12-15", estimerteTimer: 10 })],
      [t(1, "2026-12-10"), t(1, "2026-12-11"), t(1, "2026-12-14"), t(1, "2026-12-15")],
      desember, "2026-12-14");
    expect(s.personer[0]).toMatchObject({ planlagt: 10, ledigeDager: 2, kapasitet: 16, differanse: 6 });
  });
});

describe("tellUtenfor", () => {
  it("teller oppgaver som ikke fordeles, uansett hvilken periode som vises", () => {
    const u = tellUtenfor(
      [o({ id: 1 }), o({ id: 2, estimerteTimer: null }), o({ id: 3, start: null, frist: null, estimerteTimer: 7 }), o({ id: 4, start: "2026-10-01", frist: "2026-10-05", estimerteTimer: 40 })],
      "2026-12-14");
    expect(u).toEqual({ utenEstimat: { antall: 1 }, utenPeriode: { antall: 1, timer: 7 }, forfalt: { antall: 1, timer: 40 }, pauset: { antall: 0, timer: 0 }, ekstern: { antall: 0 } });
  });
});

describe("formaterTimer", () => {
  it("bruker norsk komma og høyst én desimal", () => {
    expect(formaterTimer(12.5)).toBe("12,5 t");
    expect(formaterTimer(8)).toBe("8 t");
    expect(formaterTimer(3.3333)).toBe("3,3 t");
    expect(formaterTimer(0)).toBe("0 t");
  });
});

describe("byggPersonSerier", () => {
  const uke = dagerMellom("2026-12-14", "2026-12-20");

  it("gir én serie per person med planlagt og kapasitet for hver dag, også dager uten timer", () => {
    const serier = byggPersonSerier(
      [o({ estimerteTimer: 50 })],
      [t(1, "2026-12-14"), t(1, "2026-12-19", { fraKl: "10:00", tilKl: "14:00" }), t(2, "2026-12-15")],
      uke, "2026-12-14");
    expect(serier.map((s) => s.brukerId)).toEqual([1, 2]);
    const magnus = serier[0].dager;
    expect(magnus).toHaveLength(7);
    expect(magnus[0]).toEqual({ dato: "2026-12-14", planlagt: 10, kapasitet: 8, overbooket: true, oppgaver: [{ id: 1, tittel: "Male", timer: 10 }] });
    expect(magnus[1]).toEqual({ dato: "2026-12-15", planlagt: 10, kapasitet: null, overbooket: false, oppgaver: [{ id: 1, tittel: "Male", timer: 10 }] });
    expect(magnus[5]).toEqual({ dato: "2026-12-19", planlagt: 0, kapasitet: 4, overbooket: false, oppgaver: [] });
    expect(serier[1].dager[1]).toEqual({ dato: "2026-12-15", planlagt: 0, kapasitet: 8, overbooket: false, oppgaver: [] });
  });

  it("legger ikke tildelte timer sist, og utelater den serien når den er tom", () => {
    const med = byggPersonSerier([o({ id: 1 }), o({ id: 2, ansvarligIder: [] })], [], uke, "2026-12-14");
    expect(med.map((s) => s.brukerId)).toEqual([1, IKKE_TILDELT]);
    expect(med[1].dager[0]).toMatchObject({ planlagt: 2, kapasitet: null });
    expect(byggPersonSerier([o({})], [], uke, "2026-12-14").map((s) => s.brukerId)).toEqual([1]);
  });

  it("er tom når ingen har timer eller markering i perioden", () => {
    expect(byggPersonSerier([], [t(1, "2027-01-10")], uke, "2026-12-14")).toEqual([]);
  });
});

describe("oppgaver på pause i planleggingen", () => {
  it("fordeler timene fra dagen pausen er over", () => {
    const f = fordelTimer(o({ pauset: true, pauseTil: "2026-12-17" }), "2026-12-14");
    expect(f).toMatchObject({ type: "fordelt", dager: ["2026-12-17", "2026-12-18"], timerPerDag: 5 });
  });

  it("bryr seg ikke om en pause som er over, eller en pausedato uten pause", () => {
    expect(fordelTimer(o({ pauset: true, pauseTil: "2026-12-14" }), "2026-12-14")).toMatchObject({ type: "fordelt", timerPerDag: 2 });
    expect(fordelTimer(o({ pauset: false, pauseTil: "2026-12-17" }), "2026-12-14")).toMatchObject({ type: "fordelt", timerPerDag: 2 });
  });

  it("fordeler ikke en oppgave som er på pause uten dato, eller til etter ferdigdato", () => {
    expect(fordelTimer(o({ pauset: true, pauseTil: null }), "2026-12-14")).toEqual({ type: "pauset" });
    expect(fordelTimer(o({ pauset: true, pauseTil: "2026-12-19" }), "2026-12-14")).toEqual({ type: "pauset" });
  });

  it("teller dem for seg under det som ikke er med i regnestykket", () => {
    const utenfor = tellUtenfor([o({ id: 1, pauset: true, pauseTil: null }), o({ id: 2 })], "2026-12-14");
    expect(utenfor.pauset).toEqual({ antall: 1, timer: 10 });
    expect(utenfor.forfalt).toEqual({ antall: 0, timer: 0 });
  });
});

describe("pause midt i en oppgave", () => {
  it("hopper over pausedagene og legger timene på resten", () => {
    const f = fordelTimer(o({ pauset: true, pauseFra: "2026-12-15", pauseTil: "2026-12-17" }), "2026-12-14");
    expect(f).toMatchObject({ type: "fordelt", dager: ["2026-12-14", "2026-12-17", "2026-12-18"] });
    expect(f.type === "fordelt" && f.timerPerDag).toBeCloseTo(10 / 3);
  });

  it("regner dagene før en pause uten slutt", () => {
    expect(fordelTimer(o({ pauset: true, pauseFra: "2026-12-16", pauseTil: null }), "2026-12-14")).toMatchObject({ type: "fordelt", dager: ["2026-12-14", "2026-12-15"] });
  });
});

describe("eksterne oppgaver", () => {
  it("fordeles aldri på dager og telles for seg", () => {
    const ekstern = o({ id: 2, ekstern: true, estimerteTimer: null, ansvarligIder: [1] });
    expect(fordelTimer(ekstern, "2026-12-14")).toEqual({ type: "ekstern" });
    // Selv med timer liggende igjen tar den ikke av noens tid.
    expect(fordelTimer(o({ ekstern: true }), "2026-12-14")).toEqual({ type: "ekstern" });

    const s = oppsummer([o({ id: 1 }), ekstern], [], dagerMellom("2026-12-14", "2026-12-18"), "2026-12-14");
    expect(s.timer).toBe(10);
    expect(s.utenfor.ekstern).toEqual({ antall: 1 });
    expect(s.utenfor.utenEstimat).toEqual({ antall: 0 });
  });
});
