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
  settOppgaveDatoerAction: vi.fn(),
  settPauseAction: vi.fn(),
  flyttTilgjengelighetKantAction: vi.fn(),
  gjenopprettTilgjengelighetAction: vi.fn(),
}));

import DagDetaljer from "./DagDetaljer";
import KalenderGrid, { type KalenderOppgave } from "./KalenderGrid";

// Uke 49 i 2026: mandag 30. november til søndag 6. desember.
const uke = ["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"];

function oppgave(felter: Partial<KalenderOppgave>): KalenderOppgave {
  return {
    id: 1, tittel: "Male stue", eiendomId: 1, eiendomTittel: "KJV12", delprosjektNavn: null, status: "apen",
    start: null, frist: null, fra: "2026-12-01", til: "2026-12-01", forfalt: false, ansvarlige: [], estimerteTimer: null, prosentFerdig: 0, ...felter,
  };
}

type Tilg = { id: number; brukerId: number; brukerNavn: string; dato: string; status: "ledig" | "ikke_ledig"; fraKl: string | null; tilKl: string | null };

function tilg(id: number, dato: string, felter: Partial<Tilg> = {}): Tilg {
  return { id, brukerId: 1, brukerNavn: "Magnus", dato, status: "ledig", fraKl: null, tilKl: null, ...felter };
}

function tegn(oppgaver: KalenderOppgave[], tilgjengelighet: Tilg[] = [], ekstra: Partial<Parameters<typeof KalenderGrid>[0]> = {}) {
  return renderToStaticMarkup(
    createElement(KalenderGrid, {
      anker: "2026-12-02", initialVisning: "uke", gridDatoer: uke, boliger: [], tilgjengelighet,
      arbeidshendelser: [], oppgaver, ledigTelling: {}, naavaerendeBrukerId: 1, iDag: "2026-12-02", initialModus: "vanlig", ...ekstra,
    })
  );
}
const antall = (html: string, tekst: string) => html.split(tekst).length - 1;

describe("KalenderGrid med oppgaver", () => {
  it("tegner pausen som et eget felt på stripen, med håndtak i begge ender", () => {
    const html = tegn([
      oppgave({ start: "2026-12-01", frist: "2026-12-05", fra: "2026-12-01", til: "2026-12-05", pauset: true, pauseFra: "2026-12-02", pauseTil: "2026-12-04" }),
    ]);
    expect(antall(html, "data-pause-stripe")).toBe(1);
    // 2. og 3. desember er kolonne 3 og 4 i uka som starter 30. november.
    expect(html).toMatch(/data-pause-stripe[^>]*grid-column:3 \/ 5/);
    expect(antall(html, 'data-pause-handtak="start"')).toBe(1);
    expect(antall(html, 'data-pause-handtak="slutt"')).toBe(1);
  });

  it("har en knapp på stripen for å sette på pause, og for å ta av pause", () => {
    expect(tegn([oppgave({ tittel: "Male" })])).toContain('aria-label="Sett «Male» på pause"');
    const pauset = tegn([oppgave({ tittel: "Male", pauset: true, pauseFra: "2026-12-01", pauseTil: null, paPause: true })]);
    expect(pauset).toContain('aria-label="Ta «Male» av pause"');
    expect(pauset).not.toContain('aria-label="Sett «Male» på pause"');
  });

  it("skjuler pauseknappen på endagsstriper på smale skjermer, der det ikke er plass", () => {
    const endags = tegn([oppgave({ tittel: "Male" })]);
    expect(endags).toMatch(/aria-label="Sett «Male» på pause"[^>]*class="hidden sm:inline-block/);
    const flerdags = tegn([oppgave({ tittel: "Male", fra: "2026-12-01", til: "2026-12-03" })]);
    expect(flerdags).not.toMatch(/aria-label="Sett «Male» på pause"[^>]*class="hidden/);
  });

  it("har pauseknapp i dagens detaljer, så pause virker på mobil uansett", () => {
    const felles = { dato: "2026-12-01", onLukk: () => {}, boliger: [], tilgjengelighetRader: [], arbeidshendelseRader: [], naavaerendeBrukerId: 1, router: {} as never };
    const uten = renderToStaticMarkup(createElement(DagDetaljer, { ...felles, oppgaveRader: [oppgave({ tittel: "Male" })] }));
    expect(uten).not.toContain("Sett på pause");
    const html = renderToStaticMarkup(
      createElement(DagDetaljer, {
        ...felles,
        onByttPause: () => {},
        oppgaveRader: [oppgave({ id: 1, tittel: "Male" }), oppgave({ id: 2, tittel: "Gipse", pauset: true, paPause: true })],
      })
    );
    expect(html).toContain("Sett på pause");
    expect(html).toContain("Ta av pause");
    expect(html).toContain("På pause");
  });

  it("merker oppgaver på pause og oppgaver som venter på andre", () => {
    const html = tegn([
      oppgave({ id: 1, tittel: "Liste", paPause: true, pauset: true, pauseTil: "2026-12-05" }),
      oppgave({ id: 2, tittel: "Gipse", venterPa: ["Lekte"], starterForTidlig: ["Lekte"] }),
      oppgave({ id: 3, tittel: "Male" }),
    ]);
    expect(html).toContain('title="Liste – KJV12. På pause til 05.12.2026."');
    expect(html).toContain('title="Gipse – KJV12. Venter på: Lekte. Starter før «Lekte» er ferdig."');
    expect(html).toContain('title="Male – KJV12"');
    expect(antall(html, 'data-pause=""')).toBe(1);
    expect(antall(html, "data-venter")).toBe(1);
    expect(html).toContain("På pause");
  });

  it("viser en oppgave som én stripe over dagene, med hake på ferdigdagen", () => {
    const html = tegn([oppgave({ start: "2026-12-01", frist: "2026-12-03", fra: "2026-12-01", til: "2026-12-03", status: "pagar" })]);
    expect(antall(html, "Male stue – KJV12")).toBe(1);
    expect(html).toContain("grid-column:2 / 5");
    expect(antall(html, "✓")).toBe(1);
    expect(html).toContain("bg-blue-100");
  });

  it("skiller planlagte oppgaver fra de som er over ferdigdato", () => {
    const html = tegn([oppgave({ id: 1, tittel: "A" }), oppgave({ id: 2, tittel: "B", forfalt: true, frist: "2026-12-01" })]);
    expect(html).toContain("bg-slate-200");
    expect(html).toContain("bg-red-100");
  });

  it("viser høyst fire oppgavelinjer og teller resten per dag", () => {
    const html = tegn(["A", "B", "C", "D", "E", "F"].map((tittel, i) => oppgave({ id: i + 1, tittel })));
    expect(html).toContain("+2 oppgaver");
    expect(html).toContain("D – KJV12");
    expect(html).not.toContain("E – KJV12");
    expect(html).not.toContain("F – KJV12");
  });

  it("slår sammen like ledig-dager til én stripe", () => {
    const html = tegn([], [tilg(1, "2026-12-01"), tilg(2, "2026-12-02"), tilg(3, "2026-12-03")]);
    expect(antall(html, 'title="Magnus ledig"')).toBe(1);
    expect(html).toContain("grid-column:2 / 5");
  });

  it("klipper en stripe som fortsetter utenfor uka uten å feile", () => {
    const html = tegn([oppgave({ start: "2026-11-20", frist: "2026-12-20", fra: "2026-11-20", til: "2026-12-20" })]);
    expect(html).toContain("grid-column:1 / 8");
    expect(html).not.toContain("✓");
  });

  it("lar oppgavestriper gripes for å flyttes, men ikke ledig-markeringer", () => {
    const html = tegn([oppgave({ start: "2026-12-01", frist: "2026-12-03" })], [tilg(1, "2026-12-01", { brukerId: 1 })]);
    expect(antall(html, "data-flytt=")).toBe(1);
    expect(html).toContain("cursor-grab");
  });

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

  it("gir ingen håndtak på ledig-markeringer når ingen er innlogget", () => {
    const html = tegn([], [tilg(1, "2026-12-01")], { naavaerendeBrukerId: null });
    expect(html).not.toContain("data-handtak");
  });

  it("merker hver dag med datoen sin, så en dratt kant kan finne dagen", () => {
    const html = tegn([]);
    expect(antall(html, "data-dato=")).toBe(7);
    expect(html).toContain('data-dato="2026-12-06"');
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

describe("KalenderGrid i planleggingsmodus", () => {
  const plan = { initialModus: "planlegg" as const, iDag: "2026-12-01" };
  const male = oppgave({
    start: "2026-12-01", frist: "2026-12-04", fra: "2026-12-01", til: "2026-12-04", estimerteTimer: 40, ansvarlige: [{ id: 1, navn: "Magnus" }],
  });

  it("viser ikke planleggingstall i vanlig modus", () => {
    const html = tegn([male]);
    expect(html).not.toContain("Planlegging:");
    expect(html).not.toContain("10 t");
    expect(html).toContain(">Planlegg<");
  });

  it("viser timer per dag og merker overbooking mot ledig-markering", () => {
    const html = tegn([male], [tilg(1, "2026-12-01", { brukerId: 1 })], plan);
    expect(antall(html, "10 t")).toBeGreaterThanOrEqual(4);
    expect(html).toContain("!10 t");
    expect(html).toContain("Overbookede dager");
    expect(html).toContain("Planlegging: uke 49");
  });

  it("oppsummerer per person med navn", () => {
    const html = tegn([male], [tilg(1, "2026-12-01", { brukerId: 1 }), tilg(2, "2026-12-02", { brukerId: 1 })], plan);
    expect(html).toContain("Magnus");
    expect(html).toContain("40 t"); // planlagt
    expect(html).toContain("16 t"); // kapasitet: to ledige dager
    expect(html).toContain("-4 t"); // differanse på dagene med kjent kapasitet
  });

  it("viser alle oppgavelinjer i planleggingsmodus", () => {
    const html = tegn(["A", "B", "C", "D", "E", "F"].map((tittel, i) => oppgave({ id: i + 1, tittel })), [], plan);
    expect(html).toContain("F – KJV12");
    expect(html).not.toContain("oppgaver</");
  });

  it("lister oppgaver som ikke er med i regnestykket, og forklarer regnereglene", () => {
    const html = tegn([oppgave({ id: 2, tittel: "Uten estimat", start: "2026-12-01", frist: "2026-12-02", fra: "2026-12-01", til: "2026-12-02" })], [], plan);
    expect(html).toContain("1 oppgave uten estimat");
    expect(html).toContain("Slik regnes det");
    expect(html).toContain("Ledig hele dagen regnes som 8 timer.");
  });

  it("tar med oppgaver utenfor de viste ukene i det som ikke er med i regnestykket", () => {
    const html = tegn([], [], {
      ...plan,
      andrePlanOppgaver: [
        { id: 90, tittel: "Forfalt i oktober", start: "2026-10-01", frist: "2026-10-05", estimerteTimer: 40, ansvarligIder: [] },
        { id: 91, tittel: "Uten datoer", start: null, frist: null, estimerteTimer: 7, ansvarligIder: [] },
      ],
    });
    expect(html).toContain("1 oppgave over ferdigdato (40 t)");
    expect(html).toContain("1 oppgave uten både start og ferdig (7 t)");
  });

  it("forklarer alle regnereglene, også de som gjelder kapasitet", () => {
    const html = tegn([], [], plan);
    expect(html).toContain("Ikke ledig med klokkeslett gir 8 timer minus de timene.");
    expect(html).toContain("Kapasitet og differanse regnes bare fra i dag, og bare på dager med markering.");
    expect(html).toContain("Oppgaver uten både start og ferdigdato fordeles ikke.");
  });

  it("tegner timer per dag for hver person, med kapasitet og merke på overbookede dager", () => {
    const html = tegn([male], [tilg(1, "2026-12-01", { brukerId: 1 }), tilg(2, "2026-12-02", { brukerId: 1 })], plan);
    expect(html).toContain("Timer per dag");
    expect(antall(html, "data-graf-dag=")).toBe(7); // én person, sju dager
    expect(antall(html, "data-graf-kapasitet")).toBe(2);
    expect(html).toContain('aria-label="Tir 01.12: 10 t planlagt, kapasitet 8 t (over kapasitet)"');
    expect(html).toContain('aria-label="Tor 03.12: 10 t planlagt, ukjent kapasitet"');
    expect(html).toContain("Planlagt mot kapasitet");
    expect(html).toContain("20 t av 16 t");
  });

  it("holder oppgaver på pause utenfor timene og sier det i panelet", () => {
    const html = tegn([{ ...male, paPause: true, pauset: true, pauseTil: null }], [], plan);
    expect(html).toContain("1 oppgave på pause (40 t)");
    expect(html).not.toContain("Timer per dag");
    expect(html).toContain("Dager en oppgave er på pause får ingen timer.");
  });

  it("viser ingen grafer når det ikke er noe å tegne, og ikke i vanlig modus", () => {
    expect(tegn([], [], plan)).not.toContain("Timer per dag");
    expect(tegn([male])).not.toContain("Timer per dag");
  });

  it("lar deg velge om tallene skal ligge under kalenderen eller til siden", () => {
    const html = tegn([male], [], plan);
    expect(html).toContain(">Under<");
    expect(html).toContain(">Til siden<");
    expect(html).toContain('data-planplass="under"');
    expect(tegn([male])).not.toContain(">Til siden<");
  });

  it("gjør oppgavestripene klikkbare bare i planleggingsmodus", () => {
    expect(tegn([male], [], plan)).toContain('role="button"');
    expect(tegn([male])).not.toContain('role="button"');
  });

  it("bruker lenkene den får utenfra når kalenderen står på en annen side", () => {
    const html = tegn([], [], {
      lagLenke: (m) => `/admin/oppgaver?visning=kalender&d=${m.dato ?? "idag"}&kal=${m.visning}${m.planlegg ? "&p=1" : ""}`,
    });
    expect(html).toContain('href="/admin/oppgaver?visning=kalender&amp;d=2026-11-01&amp;kal=maned"');
    expect(html).toContain('href="/admin/oppgaver?visning=kalender&amp;d=idag&amp;kal=maned"');
    expect(html).toContain('href="/admin/oppgaver?visning=kalender&amp;d=2026-12-09&amp;kal=uke"');
    expect(html).not.toContain("/admin/kalender");
  });

  it("tar med modus i lenkene for å bla", () => {
    expect(tegn([], [], plan)).toContain("modus=planlegg");
    expect(tegn([])).not.toContain("modus=planlegg");
  });
});
