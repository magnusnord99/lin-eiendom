import { describe, it, expect } from "vitest";
import { leggTilDager, dagerMellom, plasserStriper, slaaSammenTilgjengelighet, nyPeriodeVedDrag, oppgaveDatoerEtterDrag, pauseVist, pauseEtterDrag } from "./kalenderstriper";

const uke = ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18", "2026-12-19", "2026-12-20"];
const s = (nokkel: string, fra: string, til: string) => ({ nokkel, fra, til, data: null });

describe("datoer", () => {
  it("regner i UTC over månedsskifte og sommertid", () => {
    expect(leggTilDager("2026-12-31", 1)).toBe("2027-01-01");
    expect(leggTilDager("2027-03-28", 1)).toBe("2027-03-29");
    expect(leggTilDager("2026-12-14", -14)).toBe("2026-11-30");
    expect(dagerMellom("2026-12-30", "2027-01-02")).toEqual(["2026-12-30", "2026-12-31", "2027-01-01", "2027-01-02"]);
    expect(dagerMellom("2026-12-15", "2026-12-14")).toEqual([]);
  });
});

describe("plasserStriper", () => {
  it("lar en stripe spenne over kolonnene den dekker", () => {
    const [seg] = plasserStriper([s("a", "2026-12-15", "2026-12-17")], uke);
    expect(seg).toMatchObject({ kolStart: 2, kolSlutt: 4, linje: 0, starterHer: true, slutterHer: true });
  });
  it("klipper striper som går ut av uka og sier at kanten ikke er her", () => {
    const [seg] = plasserStriper([s("a", "2026-12-10", "2026-12-25")], uke);
    expect(seg).toMatchObject({ kolStart: 1, kolSlutt: 7, starterHer: false, slutterHer: false });
  });
  it("utelater striper helt utenfor uka", () => {
    expect(plasserStriper([s("a", "2026-12-01", "2026-12-13")], uke)).toEqual([]);
  });
  it("legger overlappende striper på hver sin linje og gjenbruker ledige linjer", () => {
    const segs = plasserStriper([s("a", "2026-12-14", "2026-12-16"), s("b", "2026-12-15", "2026-12-18"), s("c", "2026-12-17", "2026-12-20")], uke);
    expect(Object.fromEntries(segs.map((x) => [x.stripe.nokkel, x.linje]))).toEqual({ a: 0, b: 1, c: 0 });
  });
  it("er stabil: tidligst start først, deretter lengst, deretter nøkkel", () => {
    const segs = plasserStriper([s("kort", "2026-12-14", "2026-12-14"), s("lang", "2026-12-14", "2026-12-18")], uke);
    expect(segs.find((x) => x.stripe.nokkel === "lang")?.linje).toBe(0);
  });
});

describe("slaaSammenTilgjengelighet", () => {
  const rad = (id: number, dato: string, f: Partial<{ brukerId: number; status: "ledig" | "ikke_ledig"; fraKl: string | null; tilKl: string | null }> = {}) =>
    ({ id, brukerId: 1, brukerNavn: "Magnus", dato, status: "ledig" as const, fraKl: null, tilKl: null, ...f });
  it("slår sammen like nabodager for samme person", () => {
    const ut = slaaSammenTilgjengelighet([rad(1, "2026-12-14"), rad(2, "2026-12-15"), rad(3, "2026-12-16")]);
    expect(ut).toHaveLength(1);
    expect(ut[0]).toMatchObject({ fra: "2026-12-14", til: "2026-12-16", data: { brukerId: 1, status: "ledig" } });
  });
  it("bryter ved hull, annen status, annet klokkeslett og annen person", () => {
    const ut = slaaSammenTilgjengelighet([
      rad(1, "2026-12-14"), rad(2, "2026-12-16"),
      rad(3, "2026-12-17", { status: "ikke_ledig" }),
      rad(4, "2026-12-18", { status: "ikke_ledig", fraKl: "08:00", tilKl: "12:00" }),
      rad(5, "2026-12-14", { brukerId: 2 }),
    ]);
    expect(ut).toHaveLength(5);
  });
  it("gir hver stripe en unik nøkkel som er stabil for samme person og startdag", () => {
    const ut = slaaSammenTilgjengelighet([rad(1, "2026-12-14"), rad(5, "2026-12-14", { brukerId: 2 })]);
    expect(new Set(ut.map((x) => x.nokkel)).size).toBe(2);
  });
});

describe("dra", () => {
  const p = { fra: "2026-12-15", til: "2026-12-17" };
  it("flytter kanten som dras", () => {
    expect(nyPeriodeVedDrag(p, "slutt", "2026-12-20")).toEqual({ fra: "2026-12-15", til: "2026-12-20" });
    expect(nyPeriodeVedDrag(p, "start", "2026-12-10")).toEqual({ fra: "2026-12-10", til: "2026-12-17" });
  });
  it("stopper på motsatt kant, minst én dag", () => {
    expect(nyPeriodeVedDrag(p, "slutt", "2026-12-01")).toEqual({ fra: "2026-12-15", til: "2026-12-15" });
    expect(nyPeriodeVedDrag(p, "start", "2026-12-30")).toEqual({ fra: "2026-12-17", til: "2026-12-17" });
  });
  it("slutt-kant setter ferdig, og fyller inn start når den mangler", () => {
    expect(oppgaveDatoerEtterDrag({ start: null, frist: null }, { fra: "2026-12-14", til: "2026-12-14" }, "slutt", { fra: "2026-12-14", til: "2026-12-18" }))
      .toEqual({ start: "2026-12-14", frist: "2026-12-18" });
    expect(oppgaveDatoerEtterDrag({ start: "2026-12-10", frist: "2026-12-17" }, { fra: "2026-12-10", til: "2026-12-17" }, "slutt", { fra: "2026-12-10", til: "2026-12-19" }))
      .toEqual({ start: "2026-12-10", frist: "2026-12-19" });
  });
  it("start-kant setter bare start", () => {
    expect(oppgaveDatoerEtterDrag({ start: null, frist: null }, { fra: "2026-12-14", til: "2026-12-14" }, "start", { fra: "2026-12-12", til: "2026-12-14" }))
      .toEqual({ start: "2026-12-12", frist: null });
    expect(oppgaveDatoerEtterDrag({ start: null, frist: "2026-12-17" }, { fra: "2026-12-17", til: "2026-12-17" }, "start", { fra: "2026-12-15", til: "2026-12-17" }))
      .toEqual({ start: "2026-12-15", frist: "2026-12-17" });
  });
});

describe("flytting av hele stripen", () => {
  const periode = { fra: "2026-12-15", til: "2026-12-17" };

  it("flytter begge kanter like mange dager som pekeren har flyttet seg fra der den tok tak", () => {
    expect(nyPeriodeVedDrag(periode, "flytt", "2026-12-18", "2026-12-16")).toEqual({ fra: "2026-12-17", til: "2026-12-19" });
    expect(nyPeriodeVedDrag(periode, "flytt", "2026-12-09", "2026-12-16")).toEqual({ fra: "2026-12-08", til: "2026-12-10" });
    expect(nyPeriodeVedDrag(periode, "flytt", "2026-12-16", "2026-12-16")).toEqual(periode);
  });

  it("holder lengden over månedsskifte", () => {
    expect(nyPeriodeVedDrag({ fra: "2026-12-30", til: "2027-01-02" }, "flytt", "2027-01-31", "2026-12-30")).toEqual({ fra: "2027-01-31", til: "2027-02-03" });
  });

  it("lagrer start og ferdig slik stripen vises etter flyttingen", () => {
    const ny = { fra: "2026-12-17", til: "2026-12-19" };
    expect(oppgaveDatoerEtterDrag({ start: "2026-12-15", frist: "2026-12-17" }, periode, "flytt", ny)).toEqual({ start: "2026-12-17", frist: "2026-12-19" });
    // Pågår uten ferdigdato: stripen gikk til i dag, og får nå en ferdigdato.
    expect(oppgaveDatoerEtterDrag({ start: "2026-12-15", frist: null }, periode, "flytt", ny)).toEqual({ start: "2026-12-17", frist: "2026-12-19" });
  });

  it("flytter bare ferdigdatoen når oppgaven ikke har start", () => {
    const dag = { fra: "2026-12-17", til: "2026-12-17" };
    expect(oppgaveDatoerEtterDrag({ start: null, frist: "2026-12-17" }, dag, "flytt", { fra: "2026-12-21", til: "2026-12-21" })).toEqual({ start: null, frist: "2026-12-21" });
  });
});

describe("pause på en oppgavestripe", () => {
  const stripe = { fra: "2026-12-14", til: "2026-12-20" };

  it("viser pausen som dagene den dekker innenfor stripen", () => {
    expect(pauseVist({ ...stripe, pauset: true, pauseFra: "2026-12-16", pauseTil: "2026-12-19" })).toEqual({ fra: "2026-12-16", til: "2026-12-18" });
    expect(pauseVist({ ...stripe, pauset: true, pauseFra: null, pauseTil: "2026-12-16" })).toEqual({ fra: "2026-12-14", til: "2026-12-15" });
    expect(pauseVist({ ...stripe, pauset: true, pauseFra: "2026-12-18", pauseTil: null })).toEqual({ fra: "2026-12-18", til: "2026-12-20" });
    expect(pauseVist({ ...stripe, pauset: true, pauseFra: "2026-12-10", pauseTil: "2026-12-30" })).toEqual(stripe);
  });

  it("viser ingen pause når den ikke er satt eller ligger utenfor stripen", () => {
    expect(pauseVist({ ...stripe, pauset: false, pauseFra: "2026-12-16", pauseTil: null })).toBeNull();
    expect(pauseVist({ ...stripe, pauset: true, pauseFra: "2026-12-21", pauseTil: null })).toBeNull();
    expect(pauseVist({ ...stripe, pauset: true, pauseFra: null, pauseTil: "2026-12-14" })).toBeNull();
  });

  it("lagrer kanten som dras og lar den andre stå, og holder pausen innenfor stripen", () => {
    const pause = { pauseFra: "2026-12-16", pauseTil: null };
    // Slutten dras til 18.: oppgaven tas opp igjen 19.
    expect(pauseEtterDrag(stripe, pause, "slutt", { fra: "2026-12-16", til: "2026-12-18" })).toEqual({ pauseFra: "2026-12-16", pauseTil: "2026-12-19" });
    expect(pauseEtterDrag(stripe, { pauseFra: null, pauseTil: "2026-12-17" }, "start", { fra: "2026-12-15", til: "2026-12-16" })).toEqual({ pauseFra: "2026-12-15", pauseTil: "2026-12-17" });
    // Dratt forbi enden av oppgaven: stopper på siste dag.
    expect(pauseEtterDrag(stripe, pause, "slutt", { fra: "2026-12-16", til: "2026-12-25" })).toEqual({ pauseFra: "2026-12-16", pauseTil: "2026-12-21" });
    expect(pauseEtterDrag(stripe, pause, "start", { fra: "2026-12-10", til: "2026-12-20" })).toEqual({ pauseFra: "2026-12-14", pauseTil: null });
  });
});
