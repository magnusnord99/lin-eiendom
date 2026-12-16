# Kalender: striper, dra og planleggingsmodus Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** In `/admin/kalender`, show tasks and availability as continuous stripes whose start and end edges can be dragged, and add a planning mode that shows hours per day, person and task against availability.

**Architecture:** All arithmetic (stripe layout, drag clamping, hour distribution, capacity, summaries) lives in two pure modules in `lib/` with unit tests. Two narrow server-side changes persist a drag: one sets a task's `start`/`frist`, one moves the edge of the user's own availability stripe (per-day rows stay, no migration). The client grid is split into small files; each week row is a CSS grid where stripes span columns, and dragging uses pointer events plus `document.elementFromPoint`.

**Tech Stack:** Next.js 16.2.2 (App Router, server actions), React 19.2.4, Tailwind v4, Prisma 7 + libsql, vitest 4 (node environment, `renderToStaticMarkup` for components).

**Spec:** `docs/superpowers/specs/2026-12-14-kalender-planlegging-design.md`

## Global Constraints

- Read the relevant guide in `node_modules/next/dist/docs/` before writing Next.js code (AGENTS.md). This Next.js version differs from older ones.
- No new npm dependency. No Prisma schema change. No migration.
- All dates are `YYYY-MM-DD` strings on the client and midnight-UTC `Date` in the database. Do date arithmetic in UTC only.
- All UI copy is Norwegian bokmål. No em dashes in UI copy. Hours are shown with Norwegian comma and at most one decimal, suffix ` t` (e.g. `12,5 t`).
- Keep existing colours, `var(--…)` tokens and dark-mode classes. Stripes reuse `oppgaveFarge` and the `TilgjengelighetEtikett` look.
- Availability: a user may only change their own rows. Tasks: any logged-in user may change any task.
- Every server action starts with the session check used in `kalender/actions.ts` (`throw new Error("Ikke autorisert.")` without a session) and returns `HandlingResultat<T>`.
- Constants from the spec: `STANDARD_DAGSTIMER = 8`; at most `4` task lines per week in normal mode; planning mode shows all.
- Work in the worktree `.claude/worktrees/kalender-planlegging` on branch `kalender-planlegging`. Do not deploy and do not push; the human decides that.
- Commit messages in Norwegian, ending with `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`.

## Review Focus

1. A stripe whose real start or end lies outside the visible weeks: it renders clipped with no handle at the hidden end, and nothing throws. (Test in Task 1 and Task 5.)
2. A stale client shrinks an availability stripe to a day that is no longer part of the same stripe: the server refuses and deletes nothing. (Test in Task 4.)
3. A forged undo snapshot containing a date outside the stated range or an invalid status: rejected, nothing written. (Test in Task 4.)
4. A task is deleted by someone else while it is being dragged: the action returns `ok: false` with `OPPGAVE_FEIL` and the stripe goes back. (Test in Task 3; revert checked in Task 8.)
5. Hours must not drift: 10 hours over 3 days and 3 people still sums to 10 in the day cells and in the summary, also when the period crosses the month boundary and a daylight-saving date. (Tests in Task 2.)

---

### Task 1: Stripe layout and drag arithmetic (`lib/kalenderstriper.ts`)

**Files:**
- Create: `lib/kalenderstriper.ts`
- Test: `lib/kalenderstriper.test.ts`

**Interfaces:**
- Produces:

```ts
export function leggTilDager(iso: string, dager: number): string;
export function dagerMellom(fra: string, til: string): string[]; // begge med; [] når til < fra
export type Periode = { fra: string; til: string };
export type Kant = "start" | "slutt";
export type Stripe<T> = Periode & { nokkel: string; data: T };
export type StripeSegment<T> = {
  stripe: Stripe<T>;
  kolStart: number; // 1–7
  kolSlutt: number; // 1–7, >= kolStart
  linje: number;    // 0-basert, per uke
  starterHer: boolean; // stripens første dag ligger i denne uka
  slutterHer: boolean; // stripens siste dag ligger i denne uka
};
export function plasserStriper<T>(striper: Stripe<T>[], uke: string[]): StripeSegment<T>[];
export type TilgRad = { id: number; brukerId: number; brukerNavn: string; dato: string; status: "ledig" | "ikke_ledig"; fraKl: string | null; tilKl: string | null };
export type TilgStripeData = Omit<TilgRad, "id" | "dato">;
export function slaaSammenTilgjengelighet(rader: TilgRad[]): Stripe<TilgStripeData>[];
export function nyPeriodeVedDrag(periode: Periode, kant: Kant, dato: string): Periode;
export function oppgaveDatoerEtterDrag(
  oppgave: { start: string | null; frist: string | null },
  vist: Periode,
  kant: Kant,
  ny: Periode
): { start: string | null; frist: string | null };
```

- [ ] **Step 1: Install dependencies in the worktree**

Run: `npm ci && npx prisma generate`
Expected: exits 0. Then `npx vitest run lib/oppgave.test.ts` passes.

- [ ] **Step 2: Write the failing tests**

```ts
import { describe, it, expect } from "vitest";
import { leggTilDager, dagerMellom, plasserStriper, slaaSammenTilgjengelighet, nyPeriodeVedDrag, oppgaveDatoerEtterDrag } from "./kalenderstriper";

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
```

- [ ] **Step 3: Run to verify failure**

Run: `npx vitest run lib/kalenderstriper.test.ts`
Expected: FAIL, module not found.

- [ ] **Step 4: Implement `lib/kalenderstriper.ts`**

`plasserStriper` sorts by `fra` ascending, then longer first, then `nokkel`, and gives each segment the lowest line that is free for all its columns in this week. `slaaSammenTilgjengelighet` sorts by `brukerId` then `dato`; stripe key is `tilg-${brukerId}-${fra}`.

- [ ] **Step 5: Run to verify pass**

Run: `npx vitest run lib/kalenderstriper.test.ts`
Expected: PASS.

- [ ] **Step 6: Commit**

```bash
git add lib/kalenderstriper.ts lib/kalenderstriper.test.ts docs/superpowers
git commit -m "Kalender: stripeoppsett og dra-regning"
```

---

### Task 2: Hours, capacity and summary (`lib/kalenderplan.ts`)

**Files:**
- Create: `lib/kalenderplan.ts`
- Test: `lib/kalenderplan.test.ts`

**Interfaces:**
- Consumes: `dagerMellom` from Task 1.
- Produces:

```ts
export const STANDARD_DAGSTIMER = 8;
export const IKKE_TILDELT = 0; // brukerId for timer uten ansvarlig
export type PlanOppgave = { id: number; tittel: string; start: string | null; frist: string | null; estimerteTimer: number | null; ansvarligIder: number[] };
export type PlanTilg = { brukerId: number; dato: string; status: "ledig" | "ikke_ledig"; fraKl: string | null; tilKl: string | null };
export type Fordeling =
  | { type: "fordelt"; dager: string[]; timerPerDag: number; personer: number[]; timerPerPersonPerDag: number }
  | { type: "uten_estimat" | "uten_periode" | "forfalt" };
export function fordelTimer(oppgave: PlanOppgave, iDag: string): Fordeling;
export function kapasitetTimer(rad: PlanTilg | undefined): number | null;
export type PersonDag = { brukerId: number; planlagt: number; kapasitet: number | null; overbooket: boolean; oppgaver: Array<{ id: number; tittel: string; timer: number }> };
export type DagPlan = { dato: string; timer: number; overbooket: boolean; personer: PersonDag[] };
export function byggDagPlaner(oppgaver: PlanOppgave[], tilg: PlanTilg[], datoer: string[], iDag: string): Map<string, DagPlan>;
export type PersonSum = { brukerId: number; planlagt: number; ledigeDager: number; kapasitet: number; snittPerLedigDag: number | null; differanse: number; paaDagerUtenMarkering: number; overbookedeDager: number };
export type Oppsummering = {
  timer: number; arbeidsdager: number; snittPerArbeidsdag: number | null; ikkeTildelt: number;
  personer: PersonSum[];
  utenfor: { utenEstimat: { antall: number }; utenPeriode: { antall: number; timer: number }; forfalt: { antall: number; timer: number } };
};
export function oppsummer(oppgaver: PlanOppgave[], tilg: PlanTilg[], datoer: string[], iDag: string): Oppsummering;
export function formaterTimer(timer: number): string; // "12,5 t", "8 t"
```

Rules, copied from the spec:
- `fordelTimer`: `estimerteTimer == null` gives `uten_estimat`. Missing `start` or `frist` gives `uten_periode`. `frist < iDag` gives `forfalt`. Otherwise the days are `max(start, iDag)` to `frist`, weekends included, the whole estimate split evenly over them. `personer` is the unique `ansvarligIder`, or `[IKKE_TILDELT]` when empty.
- `kapasitetTimer`: `ledig` with both times gives the hours between them; `ledig` without gives 8; `ikke_ledig` without times gives 0; `ikke_ledig` with times gives `max(0, 8 - hours between)`; `undefined` gives `null`.
- `overbooket` for a person-day: `kapasitet != null && planlagt > kapasitet + 1e-9`. `IKKE_TILDELT` has `kapasitet: null` and is never overbooked. A `DagPlan` is overbooked when any person is.
- `byggDagPlaner` returns an entry for every date in `datoer`; `personer` holds only people with `planlagt > 0`, sorted by `brukerId`.
- `oppsummer` counts only hours that fall on `datoer`. `personer` holds everyone with planned hours or an availability row in `datoer`, except `IKKE_TILDELT`, whose hours go in `ikkeTildelt`. `ledigeDager` counts rows with status `ledig`. `kapasitet` sums known capacity. `differanse` is `kapasitet` minus planned hours on days with known capacity. `paaDagerUtenMarkering` is planned hours on days with no row. `snittPerLedigDag` is planned hours on days with known capacity divided by `ledigeDager`, `null` when that is 0. `arbeidsdager` counts dates with `timer > 0`. `utenfor` counts every task passed in regardless of `datoer`; `timer` there sums `estimerteTimer ?? 0`.
- `formaterTimer` rounds to one decimal, drops `,0`.

- [ ] **Step 1: Write the failing tests**

```ts
import { describe, it, expect } from "vitest";
import { fordelTimer, kapasitetTimer, byggDagPlaner, oppsummer, formaterTimer, IKKE_TILDELT } from "./kalenderplan";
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
    expect(man.personer.find((p) => p.brukerId === 1)).toMatchObject({ planlagt: 10, kapasitet: 8, overbooket: true });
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
    expect(s.utenfor).toEqual({ utenEstimat: { antall: 1 }, utenPeriode: { antall: 1, timer: 6 }, forfalt: { antall: 1, timer: 4 } });
    expect(s.timer).toBe(0);
    expect(s.snittPerArbeidsdag).toBeNull();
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
```

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run lib/kalenderplan.test.ts` — Expected: FAIL, module not found.

- [ ] **Step 3: Implement `lib/kalenderplan.ts`** following the rules above.

- [ ] **Step 4: Run to verify pass**

Run: `npx vitest run lib/kalenderplan.test.ts` — Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add lib/kalenderplan.ts lib/kalenderplan.test.ts
git commit -m "Kalender: fordeling av timer, kapasitet og oppsummering"
```

---

### Task 3: Set task dates from the calendar

**Files:**
- Modify: `lib/oppgave.ts` (add next to `settOppgaveStatus`)
- Modify: `app/admin/(protected)/kalender/actions.ts`
- Test: `lib/oppgave.test.ts`, `app/admin/(protected)/kalender/actions.test.ts`

**Interfaces:**
- Produces:

```ts
// lib/oppgave.ts
export function validerOppgaveDatoer(start: string | null, frist: string | null): string | null; // "Ugyldig dato." | "Start kan ikke være etter ferdig." | null
export async function settOppgaveDatoer(prisma: PrismaClient, id: number, datoer: { start: string | null; frist: string | null }): Promise<{ start: string | null; frist: string | null }>; // returnerer forrige verdier

// kalender/actions.ts
export async function settOppgaveDatoerAction(input: { id: number; start: string | null; frist: string | null }): Promise<HandlingResultat<{ forrige: { start: string | null; frist: string | null } }>>;
```

`settOppgaveDatoer` throws `Error(OPPGAVE_FEIL)` for an unknown or non-integer id and `Error(<validation message>)` for invalid dates, and updates only `start` and `frist` (status, `ferdigDato`, responsible people and estimates untouched). `validerOppgave` should call `validerOppgaveDatoer` so the two messages have one source. The action maps `OPPGAVE_FEIL` and validation messages to `{ ok: false, feilmelding }`, anything else to `"Noe gikk galt. Prøv igjen."`, and calls `revalidatePath("/admin/kalender")` on success.

- [ ] **Step 1: Write the failing tests**

In `lib/oppgave.test.ts` (use the file's existing database setup and task factory):

```ts
it("settOppgaveDatoer endrer bare start og ferdig og returnerer de forrige", async () => {
  // oppgave med start 2026-12-10, frist 2026-12-17, status "pagar", estimerteTimer 12, én ansvarlig
  const forrige = await settOppgaveDatoer(prisma, id, { start: "2026-12-11", frist: "2026-12-20" });
  expect(forrige).toEqual({ start: "2026-12-10", frist: "2026-12-17" });
  const etter = await prisma.oppgave.findUniqueOrThrow({ where: { id }, include: { ansvarlige: true } });
  expect(etter.start?.toISOString().slice(0, 10)).toBe("2026-12-11");
  expect(etter.frist?.toISOString().slice(0, 10)).toBe("2026-12-20");
  expect(etter).toMatchObject({ status: "pagar", estimerteTimer: 12 });
  expect(etter.ansvarlige).toHaveLength(1);
});
it("settOppgaveDatoer avviser start etter ferdig, ugyldig dato og ukjent oppgave", async () => {
  await expect(settOppgaveDatoer(prisma, id, { start: "2026-12-20", frist: "2026-12-19" })).rejects.toThrow("Start kan ikke være etter ferdig.");
  await expect(settOppgaveDatoer(prisma, id, { start: "2026-02-31", frist: null })).rejects.toThrow("Ugyldig dato.");
  await expect(settOppgaveDatoer(prisma, 999999, { start: null, frist: null })).rejects.toThrow(OPPGAVE_FEIL);
});
```

In `kalender/actions.test.ts`:

```ts
it("settOppgaveDatoerAction krever innlogging", async () => {
  vi.mocked(getServerSession).mockResolvedValueOnce(null);
  await expect(settOppgaveDatoerAction({ id: 1, start: null, frist: null })).rejects.toThrow("Ikke autorisert.");
});
it("settOppgaveDatoerAction lagrer og gir forrige datoer tilbake for angring", async () => {
  // innlogget; oppgave med start 2026-12-10 og frist 2026-12-17
  const r = await settOppgaveDatoerAction({ id, start: "2026-12-10", frist: "2026-12-19" });
  expect(r).toEqual({ ok: true, data: { forrige: { start: "2026-12-10", frist: "2026-12-17" } } });
});
it("settOppgaveDatoerAction gir feilmelding når oppgaven er slettet eller datoene er ugyldige", async () => {
  expect(await settOppgaveDatoerAction({ id: 999999, start: null, frist: null })).toEqual({ ok: false, feilmelding: OPPGAVE_FEIL });
  expect(await settOppgaveDatoerAction({ id, start: "2026-12-20", frist: "2026-12-19" })).toEqual({ ok: false, feilmelding: "Start kan ikke være etter ferdig." });
});
```

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run lib/oppgave.test.ts "app/admin/(protected)/kalender/actions.test.ts"` — Expected: the new tests FAIL.

- [ ] **Step 3: Implement** `validerOppgaveDatoer`, `settOppgaveDatoer` and `settOppgaveDatoerAction` as specified.

- [ ] **Step 4: Run to verify pass** — same command, Expected: PASS, including all older tests in both files.

- [ ] **Step 5: Commit**

```bash
git add lib/oppgave.ts lib/oppgave.test.ts "app/admin/(protected)/kalender/actions.ts" "app/admin/(protected)/kalender/actions.test.ts"
git commit -m "Kalender: sett start og ferdig på en oppgave"
```

---

### Task 4: Move the edge of an availability stripe, with exact undo

**Files:**
- Modify: `lib/tilgjengelighet.ts`
- Modify: `app/admin/(protected)/kalender/actions.ts`
- Test: `lib/tilgjengelighet.test.ts`, `app/admin/(protected)/kalender/actions.test.ts`

**Interfaces:**
- Produces:

```ts
// lib/tilgjengelighet.ts
export const TILGJENGELIGHET_STRIPE_FEIL = "Markeringen er endret. Last siden på nytt.";
export type TilgjengelighetBilde = Array<{ dato: string; status: TilgjengelighetStatus; fraKl: string | null; tilKl: string | null; gjentakelseId: string | null }>;
export type KantEndring = { fra: string; til: string; bilde: TilgjengelighetBilde }; // berørte dager (begge med) og radene som lå der før
export async function flyttTilgjengelighetKant(prisma: PrismaClient, input: { brukerId: number; kant: "start" | "slutt"; kantDato: Date; nyDato: Date }): Promise<KantEndring | null>;
export async function gjenopprettTilgjengelighet(prisma: PrismaClient, input: { brukerId: number; fra: Date; til: Date; bilde: TilgjengelighetBilde }): Promise<void>;

// kalender/actions.ts
export async function flyttTilgjengelighetKantAction(input: { kant: "start" | "slutt"; kantDato: string; nyDato: string }): Promise<HandlingResultat<KantEndring | null>>;
export async function gjenopprettTilgjengelighetAction(input: KantEndring): Promise<HandlingResultat<null>>;
```

Behaviour of `flyttTilgjengelighetKant` (one transaction):
- `nyDato` equal to `kantDato`: return `null`, change nothing.
- The user's row on `kantDato` is the template (status, `fraKl`, `tilKl`, `gjentakelseId`). Missing row: throw `TILGJENGELIGHET_STRIPE_FEIL`.
- **Extending** (`slutt` with `nyDato > kantDato`, or `start` with `nyDato < kantDato`): the affected days are the days strictly beyond `kantDato` up to and including `nyDato`. Upsert each with the template's fields. Existing rows there are overwritten.
- **Shrinking** (the other direction): the affected days are the days from `kantDato` towards `nyDato`, excluding `nyDato` itself. Every day from `nyDato` to `kantDato` must have a row for this user with the same status, `fraKl` and `tilKl` as the template; otherwise throw `TILGJENGELIGHET_STRIPE_FEIL` and delete nothing. Then delete the affected days.
- The affected range must pass `validerPeriode` (at most 92 days); otherwise throw its message.
- `bilde` holds the user's rows in the affected range as they were before the change, ordered by date.

`gjenopprettTilgjengelighet`: validates the range with `validerPeriode`; every `bilde` entry must have a valid date inside `[fra, til]`, no duplicate dates, a valid status and valid `fraKl`/`tilKl` (`validerKlStartSlutt`); otherwise throw `Error("Ugyldig angring.")` before writing. Then, in one transaction, delete the user's rows in the range and create the snapshot rows for `brukerId`.

Actions take `brukerId` from the session only, parse dates with the file's `tolkDato` (`"Ugyldig dato."`), map the three known messages plus `validerPeriode` messages to `{ ok: false, feilmelding }`, and call `revalidatePath("/admin/kalender")`.

- [ ] **Step 1: Write the failing tests** in `lib/tilgjengelighet.test.ts` (reuse its test database and user factory; `d("2026-12-14")` below means the file's UTC-midnight helper):

```ts
describe("flyttTilgjengelighetKant", () => {
  // Før hver test: bruker A har ledig 14.–16. des (hele dagen). Bruker B har ledig 17. des.
  it("forlenger slutten med samme status og klokkeslett, og rører ikke andres rader", async () => {
    const r = await flyttTilgjengelighetKant(prisma, { brukerId: a, kant: "slutt", kantDato: d("2026-12-16"), nyDato: d("2026-12-18") });
    expect(r).toEqual({ fra: "2026-12-17", til: "2026-12-18", bilde: [] });
    expect(await datoerFor(a)).toEqual(["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-17", "2026-12-18"]);
    expect(await datoerFor(b)).toEqual(["2026-12-17"]);
  });
  it("forlenger starten bakover", async () => {
    const r = await flyttTilgjengelighetKant(prisma, { brukerId: a, kant: "start", kantDato: d("2026-12-14"), nyDato: d("2026-12-12") });
    expect(r).toMatchObject({ fra: "2026-12-12", til: "2026-12-13" });
  });
  it("overskriver egne avvikende dager og husker dem i bildet", async () => {
    // A har i tillegg ikke_ledig 08:00–12:00 den 17. des
    const r = await flyttTilgjengelighetKant(prisma, { brukerId: a, kant: "slutt", kantDato: d("2026-12-16"), nyDato: d("2026-12-17") });
    expect(r!.bilde).toEqual([{ dato: "2026-12-17", status: "ikke_ledig", fraKl: "08:00", tilKl: "12:00", gjentakelseId: null }]);
    expect((await radFor(a, "2026-12-17")).status).toBe("ledig");
  });
  it("forkorter ved å fjerne dager, men lar minst kantdagen stå", async () => {
    const r = await flyttTilgjengelighetKant(prisma, { brukerId: a, kant: "slutt", kantDato: d("2026-12-16"), nyDato: d("2026-12-14") });
    expect(r).toMatchObject({ fra: "2026-12-15", til: "2026-12-16" });
    expect(r!.bilde).toHaveLength(2);
    expect(await datoerFor(a)).toEqual(["2026-12-14"]);
  });
  it("nekter å forkorte forbi stripen og sletter ingenting", async () => {
    await expect(flyttTilgjengelighetKant(prisma, { brukerId: a, kant: "slutt", kantDato: d("2026-12-16"), nyDato: d("2026-12-10") })).rejects.toThrow(TILGJENGELIGHET_STRIPE_FEIL);
    expect(await datoerFor(a)).toHaveLength(3);
  });
  it("nekter når kantdagen ikke er brukerens egen", async () => {
    await expect(flyttTilgjengelighetKant(prisma, { brukerId: a, kant: "slutt", kantDato: d("2026-12-20"), nyDato: d("2026-12-21") })).rejects.toThrow(TILGJENGELIGHET_STRIPE_FEIL);
  });
  it("gjør ingenting når kanten ikke flyttes, og avviser mer enn 92 dager", async () => {
    expect(await flyttTilgjengelighetKant(prisma, { brukerId: a, kant: "slutt", kantDato: d("2026-12-16"), nyDato: d("2026-12-16") })).toBeNull();
    await expect(flyttTilgjengelighetKant(prisma, { brukerId: a, kant: "slutt", kantDato: d("2026-12-16"), nyDato: d("2027-06-01") })).rejects.toThrow("høyst 92 dager");
  });
});

describe("gjenopprettTilgjengelighet", () => {
  it("angrer en forlengelse og en forkortelse nøyaktig", async () => {
    // A har ikke_ledig 08:00–12:00 den 17. des. Forleng over den, angre, og forvent rad for rad samme innhold som før.
    // Forkort 16.→14., angre, og forvent 14.–16. tilbake.
  });
  it("avviser bilde med dato utenfor perioden, duplikat dato eller ugyldig status, uten å skrive", async () => {
    const utenfor = { brukerId: a, fra: d("2026-12-17"), til: d("2026-12-18"), bilde: [{ dato: "2026-12-25", status: "ledig" as const, fraKl: null, tilKl: null, gjentakelseId: null }] };
    await expect(gjenopprettTilgjengelighet(prisma, utenfor)).rejects.toThrow("Ugyldig angring.");
    await expect(gjenopprettTilgjengelighet(prisma, { ...utenfor, bilde: [{ ...utenfor.bilde[0], dato: "2026-12-17", status: "syk" as never }] })).rejects.toThrow("Ugyldig angring.");
    expect(await datoerFor(a)).toHaveLength(3);
  });
});
```

Write the two commented tests out in full with the same helpers. In `kalender/actions.test.ts` add: both actions throw `"Ikke autorisert."` without a session; `flyttTilgjengelighetKantAction` uses the session user (another user's stripe on `kantDato` gives `{ ok: false, feilmelding: TILGJENGELIGHET_STRIPE_FEIL }`); an invalid date string gives `{ ok: false, feilmelding: "Ugyldig dato." }`; a round trip of move then `gjenopprettTilgjengelighetAction(result.data)` restores the rows.

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run lib/tilgjengelighet.test.ts "app/admin/(protected)/kalender/actions.test.ts"` — Expected: new tests FAIL.

- [ ] **Step 3: Implement** the two lib functions and the two actions as specified.

- [ ] **Step 4: Run to verify pass** — same command, Expected: PASS including older tests.

- [ ] **Step 5: Commit**

```bash
git add lib/tilgjengelighet.ts lib/tilgjengelighet.test.ts "app/admin/(protected)/kalender/actions.ts" "app/admin/(protected)/kalender/actions.test.ts"
git commit -m "Kalender: flytt kanten på egen ledig-markering, med angring"
```

---

### Task 5: Render stripes (no dragging yet)

**Files:**
- Create: `app/admin/(protected)/kalender/kalenderTyper.ts` (types and small helpers moved out of `KalenderGrid.tsx`: `TilgjengelighetRad`, `ArbeidshendelseRad`, `KalenderOppgave`, `oppgaveFarge`, `paletteFarge`, `SKRAVERT`, `formaterDatoNorsk`)
- Create: `app/admin/(protected)/kalender/DagDetaljer.tsx` (the existing `DagDetaljer` component moved unchanged)
- Create: `app/admin/(protected)/kalender/UkeRad.tsx`
- Modify: `app/admin/(protected)/kalender/KalenderGrid.tsx`, `app/admin/(protected)/kalender/page.tsx`
- Test: `app/admin/(protected)/kalender/KalenderGrid.test.tsx`

**Interfaces:**
- Consumes: `plasserStriper`, `slaaSammenTilgjengelighet`, `Stripe`, `StripeSegment`, `Periode`, `Kant` (Task 1).
- Produces:

```ts
// kalenderTyper.ts — KalenderOppgave changes:
//   ansvarlige: Array<{ id: number; navn: string }>   (was string[])
//   estimerteTimer: number | null                      (new)
export type StripeRef = { type: "oppgave"; id: number } | { type: "tilg"; nokkel: string };

// KalenderGrid props, added: iDag: string; initialModus: "vanlig" | "planlegg"
// KalenderGrid still re-exports `type KalenderOppgave`.

// UkeRad.tsx
export interface UkeRadProps {
  uke: string[]; anker: string; valgtDato: string | null; iDag: string;
  tilgStriper: Stripe<TilgStripeData>[]; oppgaveStriper: Stripe<KalenderOppgave>[];
  hendelserPerDag: Map<string, ArbeidshendelseRad[]>;
  ledigTelling: Record<string, number>; maksTelling: number;
  naavaerendeBrukerId: number | null;
  maksOppgaveLinjer: number | null; // 4 i vanlig modus, null = alle
  onVelgDag: (dato: string) => void;
  // Fylles i Task 6 og 7; valgfrie her:
  onStartDra?: (ref: StripeRef, kant: Kant, e: React.PointerEvent) => void;
  dagTillegg?: (dato: string) => React.ReactNode;      // høyre side av dagens topplinje
  onVelgOppgave?: (id: number) => void;                // gjør oppgavestripene klikkbare
  valgtOppgaveId?: number | null;
}
```

Layout of one `UkeRad`: a `div` with `display: grid`, seven equal columns and an inline `gridTemplateRows` of `auto` for the header line, one `auto` per stripe line (availability lines, one line for work events, task lines, one line for "+N oppgaver"), and a final `minmax(1rem, 1fr)`. Minimum height `6.5rem`.
- One `<button type="button" data-dato={dato}>` per day, `gridColumn` its column, `gridRow: "1 / -1"`, carrying today's cell styling (amber background for max overlap, ring for the selected day, 50 % opacity outside the anchor month). It contains the day number and the ledig-count badge, and `dagTillegg?.(dato)`.
- Stripe segments are siblings after the buttons, each a `div` with `data-stripe`, `gridColumn: kolStart / kolSlutt + 1`, its own `gridRow`, `title` (`${tittel} – ${eiendomTittel}` for tasks; the existing availability text for availability), rounded only at ends where `starterHer`/`slutterHer`. Segments have `pointer-events-none` unless `onVelgOppgave` is given, so a click falls through to the day.
- A task segment shows `✓ ` before the title when `slutterHer` and the task has a `frist`.
- Handles: a `span` with `data-handtak="start"` when `starterHer` and `data-handtak="slutt"` when `slutterHer`, 8 px wide, `cursor: ew-resize`, `touch-action: none`, `pointer-events: auto`, `onPointerDown` calling `onStartDra`. Rendered only when `onStartDra` is given, and for availability only when `data.brukerId === naavaerendeBrukerId`.
- Work events keep today's chips (at most two per day, then `+N mer`) in their day's cell of the work-event line.
- With `maksOppgaveLinjer` set, task segments with `linje >= maksOppgaveLinjer` are not rendered, and each day shows `+N oppgaver` in the last line, N being the hidden tasks covering that day.

`KalenderGrid` builds `oppgaveStriper` (`nokkel: \`oppgave-${id}\``, `fra`/`til` from the task) and `tilgStriper` once with `useMemo` and renders one `UkeRad` per week. `page.tsx` passes `iDag`, `initialModus` (`params.modus === "planlegg" ? "planlegg" : "vanlig"`), `estimerteTimer`, and `ansvarlige` as `{ id, navn }`. `DagDetaljer` prints `o.ansvarlige.map((a) => a.navn).join(", ")`.

- [ ] **Step 1: Update and extend the tests in `KalenderGrid.test.tsx`**

Update the `oppgave()` factory (`ansvarlige: []`, `estimerteTimer: null`) and `tegn()` (pass `iDag: "2026-12-02"`, `initialModus: "vanlig"`, and accept an overrides object). Add a helper `tilg(id, dato, felter?)` returning a `Tilg` row with defaults `brukerId: 1`, `brukerNavn: "Magnus"`, `status: "ledig"`, no times. Replace the per-day assertions and add:

```ts
it("viser en oppgave som én stripe over dagene, med hake på ferdigdagen", () => {
  const html = tegn([oppgave({ start: "2026-12-01", frist: "2026-12-03", fra: "2026-12-01", til: "2026-12-03", status: "pagar" })]);
  expect(antall(html, "Male stue – KJV12")).toBe(1);
  expect(html).toContain("grid-column:2 / 5");
  expect(antall(html, "✓ ")).toBe(1);
  expect(html).toContain("bg-blue-100");
});
it("viser høyst fire oppgavelinjer og teller resten per dag", () => {
  const html = tegn(["A", "B", "C", "D", "E", "F"].map((tittel, i) => oppgave({ id: i + 1, tittel })));
  expect(html).toContain("+2 oppgaver");
  expect(html).not.toContain("F – KJV12");
});
it("slår sammen like ledig-dager til én stripe", () => {
  const html = tegn([], [tilg(1, "2026-12-01"), tilg(2, "2026-12-02"), tilg(3, "2026-12-03")]);
  expect(antall(html, "Magnus ledig")).toBe(1); // title-attributtet
});
it("klipper en stripe som fortsetter utenfor uka uten å feile", () => {
  const html = tegn([oppgave({ start: "2026-11-20", frist: "2026-12-20", fra: "2026-11-20", til: "2026-12-20" })]);
  expect(html).toContain("grid-column:1 / 8");
});
it("har ingen håndtak før dra er koblet på", () => {
  expect(tegn([oppgave({})])).not.toContain("data-handtak");
});
```

Adjust the exact `title`-count assertion for availability to however `TilgjengelighetEtikett` renders text (title plus visible text); keep the intent: one stripe, not three. Keep the remaining older tests, adjusted to the new props.

- [ ] **Step 2: Run to verify failure**

Run: `npx vitest run "app/admin/(protected)/kalender/KalenderGrid.test.tsx"` — Expected: FAIL.

- [ ] **Step 3: Implement** the file split, `UkeRad`, and the `page.tsx` changes.

- [ ] **Step 4: Run to verify pass**

Run: `npx vitest run "app/admin/(protected)/kalender" && npx tsc --noEmit` — Expected: PASS, no type errors.

- [ ] **Step 5: Commit**

```bash
git add "app/admin/(protected)/kalender"
git commit -m "Kalender: oppgaver og ledig-markeringer som sammenhengende striper"
```

---

### Task 6: Drag the edges, with preview and undo

**Files:**
- Create: `app/admin/(protected)/kalender/brukDra.ts`
- Modify: `app/admin/(protected)/kalender/KalenderGrid.tsx`
- Test: `app/admin/(protected)/kalender/KalenderGrid.test.tsx`

**Interfaces:**
- Consumes: `nyPeriodeVedDrag`, `oppgaveDatoerEtterDrag`, `dagerMellom` (Task 1); `settOppgaveDatoerAction` (Task 3); `flyttTilgjengelighetKantAction`, `gjenopprettTilgjengelighetAction`, `KantEndring` (Task 4); `UkeRadProps.onStartDra`, `StripeRef` (Task 5).
- Produces:

```ts
// brukDra.ts
export type Dra = { ref: StripeRef; kant: Kant; opprinnelig: Periode; forhandsvisning: Periode };
export function brukDra(opts: {
  finnPeriode: (ref: StripeRef) => Periode | null;
  onSlipp: (dra: Dra) => void; // kalles bare når forhåndsvisningen er ulik opprinnelig
}): { dra: Dra | null; startDra: (ref: StripeRef, kant: Kant, e: React.PointerEvent) => void };
```

`brukDra` behaviour: `startDra` calls `e.preventDefault()` and `e.stopPropagation()`, records the drag, and adds `pointermove`, `pointerup`, `pointercancel` and `keydown` listeners on `window` (removed when the drag ends and on unmount). On `pointermove` it finds the date with `document.elementFromPoint(e.clientX, e.clientY)?.closest("[data-dato]")` and sets `forhandsvisning = nyPeriodeVedDrag(opprinnelig, kant, dato)`; when no day is under the pointer the last preview stays. `pointerup` ends the drag and calls `onSlipp` if the period changed. `pointercancel` and Escape end it without calling `onSlipp`.

`KalenderGrid` behaviour:
- Holds `overstyring: Map<string, Periode>` keyed by stripe key. Stripes are built from server data, then any entry in `overstyring` and the live `dra.forhandsvisning` replace `fra`/`til`. This gives both the live preview and the optimistic state after dropping. `overstyring` is cleared for a key when the action fails, and wholly when fresh server props arrive (after `router.refresh()`).
- While dragging, a small fixed label near the top of the grid shows `15.12 – 19.12, 5 dager` (`1 dag` for one day), day and month only.
- Drop on a task: compute `oppgaveDatoerEtterDrag(...)`, call `settOppgaveDatoerAction`. Drop on availability: call `flyttTilgjengelighetKantAction({ kant, kantDato: opprinnelig edge, nyDato: preview edge })`.
- On `ok: false`: remove the override and show the `feilmelding` in red above the grid. On success: `router.refresh()` and show a message bar with the text `Endret «<tittel>».` for a task or `Endret din markering.` for availability, plus a button `Angre`. The bar disappears after 8 seconds or on the next drag.
- `Angre` on a task calls `settOppgaveDatoerAction` with `forrige`. On availability it calls `gjenopprettTilgjengelighetAction` with the returned `KantEndring` (skipped when the action returned `null`). Then `router.refresh()`.
- A second drag cannot start while a save is in flight.

- [ ] **Step 1: Write the failing tests** (server-rendered markup only; pointer behaviour is verified in Task 8)

```ts
it("gir håndtak i begge ender av en oppgave som ligger helt i uka", () => {
  const html = tegn([oppgave({ start: "2026-12-01", frist: "2026-12-03", fra: "2026-12-01", til: "2026-12-03" })]);
  expect(antall(html, 'data-handtak="start"')).toBe(1);
  expect(antall(html, 'data-handtak="slutt"')).toBe(1);
});
it("gir ikke håndtak i en ende som ligger utenfor uka", () => {
  const html = tegn([oppgave({ start: "2026-11-20", frist: "2026-12-03", fra: "2026-11-20", til: "2026-12-03" })]);
  expect(html).not.toContain('data-handtak="start"');
  expect(antall(html, 'data-handtak="slutt"')).toBe(1);
});
it("gir håndtak på egne ledig-markeringer, ikke på andres", () => {
  const html = tegn([], [tilg(1, "2026-12-01", { brukerId: 1 }), tilg(2, "2026-12-03", { brukerId: 2, brukerNavn: "Ola" })]);
  expect(antall(html, "data-handtak")).toBe(2);
});
```

Add `settOppgaveDatoerAction`, `flyttTilgjengelighetKantAction` and `gjenopprettTilgjengelighetAction` to the file's `vi.mock("./actions", …)`, and remove the Task 5 test "har ingen håndtak før dra er koblet på".

- [ ] **Step 2: Run to verify failure** — `npx vitest run "app/admin/(protected)/kalender/KalenderGrid.test.tsx"`, Expected: FAIL.

- [ ] **Step 3: Implement** `brukDra.ts` and wire it into `KalenderGrid`.

- [ ] **Step 4: Run to verify pass** — `npx vitest run "app/admin/(protected)/kalender" && npx tsc --noEmit && npx eslint "app/admin/(protected)/kalender"`, Expected: PASS, clean.

- [ ] **Step 5: Commit**

```bash
git add "app/admin/(protected)/kalender"
git commit -m "Kalender: dra i start og slutt på oppgaver og egne markeringer"
```

---

### Task 7: Planning mode

**Files:**
- Create: `app/admin/(protected)/kalender/PlanPanel.tsx`
- Modify: `app/admin/(protected)/kalender/KalenderGrid.tsx`, `app/admin/(protected)/kalender/DagDetaljer.tsx`
- Test: `app/admin/(protected)/kalender/KalenderGrid.test.tsx`

**Interfaces:**
- Consumes: everything from Task 2; `UkeRadProps.dagTillegg`, `onVelgOppgave`, `valgtOppgaveId`, `maksOppgaveLinjer` (Task 5); the override-adjusted stripes from Task 6.
- Produces:

```ts
// PlanPanel.tsx
export default function PlanPanel(props: {
  periodeNavn: string;                 // "desember 2026" eller "uke 51"
  oppsummering: Oppsummering;
  navn: Map<number, string>;           // brukerId -> navn
  valgt: null | { oppgave: KalenderOppgave; periode: Periode; fordeling: Fordeling };
  onLukkValgt: () => void;
}): React.JSX.Element;
// DagDetaljer gets one new optional prop: dagPlan?: DagPlan, plus navn?: Map<number, string>
```

Behaviour:
- A third button `Planlegg` next to `Måned`/`Uke`, styled like them, toggles `modus`. Every navigation link in the toolbar adds `&modus=planlegg` while it is on.
- The planning inputs are derived from the **displayed** stripes, so they follow a drag live: for each task, `PlanOppgave.start`/`frist` come from `oppgaveDatoerEtterDrag` applied to the preview when the task is being dragged or overridden, otherwise from the task. Availability rows are expanded from the displayed availability stripes with `dagerMellom`.
- Summary period: in month view the dates of `synligeDatoer` in the anchor's month; in week view the seven days of the week.
- In planning mode: `maksOppgaveLinjer` is `null`; `dagTillegg` renders `formaterTimer(dagPlan.timer)` when `timer > 0`, with classes `text-red-700 dark:text-red-300 font-semibold` and a leading `!` when `dagPlan.overbooket`; task stripes are clickable and select the task.
- `PlanPanel` renders under the grid, in a card like `DagDetaljer`:
  - Heading `Planlegging: <periodeNavn>`.
  - Three key figures: `Planlagt`, `Dager med arbeid`, `Snitt per arbeidsdag` (`–` when null).
  - A table per person, columns `Person`, `Planlagt`, `Ledige dager`, `Kapasitet`, `Snitt per ledig dag`, `Differanse`, `På dager uten markering`, `Overbookede dager`. Negative `Differanse` is red. A row `Ikke tildelt` when `ikkeTildelt > 0`, with only `Planlagt` filled.
  - A list `Ikke med i regnestykket` shown only when something is: `N oppgaver uten estimat`, `N oppgaver uten både start og ferdig (X t)`, `N oppgaver over ferdigdato (X t)`.
  - A `<details>` with summary `Slik regnes det` and exactly these lines:
    - `Estimerte timer fordeles jevnt på dagene fra i dag til ferdigdato, helger medregnet.`
    - `Hele estimatet regnes som gjenstående. Førte timer trekkes ikke fra.`
    - `Timene deles likt mellom de ansvarlige.`
    - `Ledig hele dagen regnes som 8 timer. Ledig med klokkeslett gir timene mellom klokkeslettene.`
    - `Dager uten markering har ukjent kapasitet og gir ingen dom.`
  - When `valgt` is set: the task title with a link to `/admin/boliger/<eiendomId>/oppgaver`, the period, and either `Estimert`, `Dager igjen`, `Snitt per dag`, `Per person per dag` and the responsible names, or one line saying why it is not distributed: `Mangler estimat.`, `Mangler start eller ferdigdato.`, `Over ferdigdato.`
- `DagDetaljer` with `dagPlan`: a section `Planlagt denne dagen` with one line per person: name, `planlagt` of `kapasitet` (`ukjent kapasitet` when null), red when overbooked, followed by the task titles with hours.

- [ ] **Step 1: Write the failing tests**

```ts
const plan = { initialModus: "planlegg" as const, iDag: "2026-12-01" };
const male = oppgave({ start: "2026-12-01", frist: "2026-12-04", fra: "2026-12-01", til: "2026-12-04", estimerteTimer: 40, ansvarlige: [{ id: 1, navn: "Magnus" }] });

it("viser ikke planleggingstall i vanlig modus", () => {
  const html = tegn([male]);
  expect(html).not.toContain("Planlegging:");
  expect(html).not.toContain("10 t");
});
it("viser timer per dag og merker overbooking mot ledig-markering", () => {
  const html = tegn([male], [tilg(1, "2026-12-01", { brukerId: 1 })], plan);
  expect(antall(html, "10 t")).toBeGreaterThanOrEqual(4);
  expect(html).toContain("!10 t");
  expect(html).toContain("Overbookede dager");
});
it("viser alle oppgavelinjer i planleggingsmodus", () => {
  const html = tegn(["A", "B", "C", "D", "E", "F"].map((tittel, i) => oppgave({ id: i + 1, tittel })), [], plan);
  expect(html).toContain("F – KJV12");
  expect(html).not.toContain("oppgaver</");
});
it("lister oppgaver som ikke er med i regnestykket, og forklarer regnereglene", () => {
  const html = tegn([oppgave({ id: 2, tittel: "Uten estimat", start: "2026-12-01", frist: "2026-12-02", fra: "2026-12-01", til: "2026-12-02" })], [], plan);
  expect(html).toContain("1 oppgaver uten estimat");
  expect(html).toContain("Slik regnes det");
  expect(html).toContain("Ledig hele dagen regnes som 8 timer.");
});
it("tar med modus i lenkene for å bla", () => {
  expect(tegn([], [], plan)).toContain("modus=planlegg");
  expect(tegn([])).not.toContain("modus=planlegg");
});
```

Use `1 oppgave uten estimat` for exactly one and `N oppgaver` otherwise, and write the assertion to match.

- [ ] **Step 2: Run to verify failure** — `npx vitest run "app/admin/(protected)/kalender/KalenderGrid.test.tsx"`, Expected: FAIL.

- [ ] **Step 3: Implement** `PlanPanel`, the mode toggle, `dagTillegg`, task selection and the `DagDetaljer` section.

- [ ] **Step 4: Run to verify pass** — `npx vitest run "app/admin/(protected)/kalender" && npx tsc --noEmit && npx eslint "app/admin/(protected)/kalender"`, Expected: PASS, clean.

- [ ] **Step 5: Commit**

```bash
git add "app/admin/(protected)/kalender"
git commit -m "Kalender: planleggingsmodus med timer per dag, person og oppgave"
```

---

### Task 8: Whole-feature verification in the browser

**Files:**
- Modify: only what the checks below reveal.

- [ ] **Step 1: Full checks**

Run: `npx vitest run && npx tsc --noEmit && npx eslint && npm run build`
Expected: all pass. Fix anything that fails before going on.

- [ ] **Step 2: Start the app against the local database**

Run from the worktree: `node node_modules/next/dist/bin/next dev --port 3100 --turbopack` (copy `.env` from the main checkout if the worktree lacks one; local database only, never Turso). Log in at `/admin/innlogging`.

- [ ] **Step 3: Check each behaviour in the browser, light and dark theme, month and week view**

1. A task over several days is one stripe; a stripe crossing a week continues on the next row.
2. Drag a task's right handle two days later: label shows the dates while dragging, the stripe stays extended after release, the message bar appears, and `/admin/oppgaver` shows the new finish date.
3. `Angre` puts the date back.
4. Drag a start handle past the end: it stops at one day.
5. Press Escape mid-drag: nothing changes. Release outside the calendar: the last previewed day is used.
6. Own availability stripe: extend, shrink, undo. Extending over a day with another own marking overwrites it, and `Angre` brings that marking back exactly.
7. Another user's availability stripe has no handles.
8. Clicking a day still opens the day panel; a drag does not also open it.
9. Delete a task in a second tab, then drag it in the first: the stripe goes back and `Fant ikke oppgaven.` is shown.
10. `Planlegg`: day sums appear, an overbooked day is red with `!`, the summary table matches a hand calculation for one person, clicking a stripe shows its figures, and the figures change while dragging. `Forrige måned`/`Neste måned` keep the mode.
11. Touch: with the browser's device emulation, a handle can be dragged without the page scrolling.

- [ ] **Step 4: Commit any fixes**

```bash
git add -A "app/admin/(protected)/kalender" lib
git commit -m "Kalender: rettelser etter gjennomgang i nettleser"
```

Stop the dev server started in Step 2. Do not push or deploy.
