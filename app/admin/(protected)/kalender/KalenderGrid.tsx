"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  dagerMellom,
  oppgaveDatoerEtterDrag,
  pauseEtterDrag,
  pauseVist,
  slaaSammenTilgjengelighet,
  type Periode,
  type Stripe,
} from "@/lib/kalenderstriper";
import { settOppgaveDatoerAction, settPauseAction, flyttTilgjengelighetKantAction, gjenopprettTilgjengelighetAction } from "./actions";
import { erPaPause, type OppgavePause } from "@/lib/oppgave";
import { byggDagPlaner, byggPersonSerier, fordelTimer, formaterTimer, oppsummer, tellUtenfor, type PlanOppgave, type PlanTilg } from "@/lib/kalenderplan";
import { useDra, type Dra } from "./useDra";
import PlanPanel from "./PlanPanel";
import {
  formaterDagManed,
  refNokkel,
  SKRAVERT,
  type ArbeidshendelseRad,
  type KalenderOppgave,
  type StripeRef,
  type TilgjengelighetRad,
} from "./kalenderTyper";
import DagDetaljer from "./DagDetaljer";
import UkeRad from "./UkeRad";

export type { KalenderOppgave } from "./kalenderTyper";

interface KalenderGridProps {
  anker: string;
  initialVisning: "maned" | "uke";
  initialModus: "vanlig" | "planlegg";
  // Dagens dato i Oslo (åååå-mm-dd).
  iDag: string;
  gridDatoer: string[];
  boliger: { id: number; tittel: string }[];
  tilgjengelighet: TilgjengelighetRad[];
  arbeidshendelser: ArbeidshendelseRad[];
  oppgaver?: KalenderOppgave[];
  // Uferdige oppgaver som ikke har noen dag i de viste ukene. De tegnes ikke, men
  // telles i planleggingsmodusens «Ikke med i regnestykket».
  andrePlanOppgaver?: PlanOppgave[];
  ledigTelling: Record<string, number>;
  naavaerendeBrukerId: number | null;
  // Adressen for å bla. Settes når kalenderen står inne på en annen side enn /admin/kalender.
  lagLenke?: (maal: KalenderLenke) => string;
}

// Hvor en bla-lenke skal: uten dato betyr i dag.
export type KalenderLenke = { dato?: string; visning: "maned" | "uke"; planlegg: boolean };

function standardLenke({ dato, visning, planlegg }: KalenderLenke): string {
  return `/admin/kalender?${dato ? `dato=${dato}&` : ""}visning=${visning}${planlegg ? "&modus=planlegg" : ""}`;
}

const INGEN_OPPGAVER: KalenderOppgave[] = [];
const INGEN_PLANOPPGAVER: PlanOppgave[] = [];
// Oppgavelinjer per uke i vanlig modus. Planleggingsmodus viser alle.
const MAKS_OPPGAVELINJER = 4;

// Hvor planleggingstallene står: under kalenderen eller til siden for den. Valget
// huskes i nettleseren, så det står til neste gang.
type PlanPlass = "under" | "side";
const PLANPLASS_NOKKEL = "kalender-planplass";
const PLANPLASS_HENDELSE = "kalender-planplass-endret";

function abonnerPlanPlass(varsle: () => void) {
  window.addEventListener(PLANPLASS_HENDELSE, varsle);
  window.addEventListener("storage", varsle);
  return () => {
    window.removeEventListener(PLANPLASS_HENDELSE, varsle);
    window.removeEventListener("storage", varsle);
  };
}

function lesPlanPlass(): PlanPlass {
  try {
    return window.localStorage.getItem(PLANPLASS_NOKKEL) === "side" ? "side" : "under";
  } catch {
    return "under";
  }
}

function lagrePlanPlass(plass: PlanPlass) {
  try {
    window.localStorage.setItem(PLANPLASS_NOKKEL, plass);
  } catch {
    // Uten lagring gjelder valget bare til siden lastes på nytt.
  }
  window.dispatchEvent(new Event(PLANPLASS_HENDELSE));
}

// Hvor lenge «Angre» står fremme etter en endring.
const ANGRE_MS = 8000;

// En stripe som er dratt og lagres (eller nettopp er lagret): vises slik til ferske
// data kommer fra serveren.
type Overstyring = { periode: Periode; datoer?: { start: string | null; frist: string | null }; pause?: OppgavePause };

function medPause(o: KalenderOppgave, pause: OppgavePause, iDag: string): KalenderOppgave {
  return { ...o, ...pause, paPause: erPaPause({ status: o.status, ...pause }, iDag) };
}
type Melding = { tekst: string; angre: (() => Promise<{ ok: true } | { ok: false; feilmelding: string }>) | null };

function medPeriode(o: KalenderOppgave, periode: Periode, datoer: { start: string | null; frist: string | null }, iDag: string): KalenderOppgave {
  return { ...o, fra: periode.fra, til: periode.til, start: datoer.start, frist: datoer.frist, forfalt: datoer.frist != null && datoer.frist < iDag };
}

const UKEDAG_NAVN = ["Man", "Tir", "Ons", "Tor", "Fre", "Lør", "Søn"];

function antallDagerTekst(periode: Periode): string {
  const antall = dagerMellom(periode.fra, periode.til).length;
  return antall === 1 ? "1 dag" : `${antall} dager`;
}

// ISO-ukenummer for en mandag (åååå-mm-dd): uka som inneholder torsdagen.
function ukenummer(mandag: string): number {
  const [aar, maaned, dag] = mandag.split("-").map(Number);
  const torsdag = new Date(Date.UTC(aar, maaned - 1, dag + 3));
  const forsteJanuar = Date.UTC(torsdag.getUTCFullYear(), 0, 1);
  return Math.floor((torsdag.getTime() - forsteJanuar) / (7 * 86_400_000)) + 1;
}

function manedNavn(iso: string): string {
  const [aarStr, manedStr] = iso.split("-");
  const d = new Date(Date.UTC(Number(aarStr), Number(manedStr) - 1, 1));
  return new Intl.DateTimeFormat("nb-NO", { month: "long", year: "numeric", timeZone: "UTC" }).format(d);
}

function leggTilDager(iso: string, dager: number): string {
  const [aar, maaned, dag] = iso.split("-").map(Number);
  const d = new Date(Date.UTC(aar, maaned - 1, dag));
  d.setUTCDate(d.getUTCDate() + dager);
  return d.toISOString().slice(0, 10);
}

function forsteIManed(iso: string, delta: number): string {
  const [aar, maaned] = iso.split("-").map(Number);
  const d = new Date(Date.UTC(aar, maaned - 1 + delta, 1));
  return d.toISOString().slice(0, 10);
}

export default function KalenderGrid({
  anker,
  initialVisning,
  initialModus,
  iDag,
  gridDatoer,
  boliger,
  tilgjengelighet,
  arbeidshendelser,
  oppgaver = INGEN_OPPGAVER,
  andrePlanOppgaver = INGEN_PLANOPPGAVER,
  ledigTelling,
  naavaerendeBrukerId,
  lagLenke = standardLenke,
}: KalenderGridProps) {
  const router = useRouter();
  // Seeded from the `?visning=` search param (via page.tsx), not hardcoded to "maned" —
  // otherwise navigating with a `?dato=...` link (which Next.js 16 treats as a distinct
  // page-segment cache key) would remount this component and always reset to month view,
  // even when the link was a week-view "Neste uke"/"Forrige uke" navigation.
  const [visning, setVisning] = useState<"maned" | "uke">(initialVisning);
  const [valgtDato, setValgtDato] = useState<string | null>(null);
  // Planleggingsmodus viser timer og kapasitet. Følger med i lenkene (`?modus=planlegg`),
  // av samme grunn som visningen over.
  const [modus, setModus] = useState<"vanlig" | "planlegg">(initialModus);
  const [valgtOppgaveId, setValgtOppgaveId] = useState<number | null>(null);
  const planlegger = modus === "planlegg";
  const planPlass = useSyncExternalStore<PlanPlass>(abonnerPlanPlass, lesPlanPlass, () => "under");
  const tilSiden = planlegger && planPlass === "side";

  const tilgjengelighetPerDag = useMemo(() => {
    const map = new Map<string, TilgjengelighetRad[]>();
    for (const rad of tilgjengelighet) {
      const liste = map.get(rad.dato) ?? [];
      liste.push(rad);
      map.set(rad.dato, liste);
    }
    for (const liste of map.values()) {
      liste.sort((a, b) => a.brukerNavn.localeCompare(b.brukerNavn));
    }
    return map;
  }, [tilgjengelighet]);

  const arbeidshendelserPerDag = useMemo(() => {
    const map = new Map<string, ArbeidshendelseRad[]>();
    for (const rad of arbeidshendelser) {
      const liste = map.get(rad.dato) ?? [];
      liste.push(rad);
      map.set(rad.dato, liste);
    }
    return map;
  }, [arbeidshendelser]);

  const [overstyring, setOverstyring] = useState<Record<string, Overstyring>>({});
  const [lagrer, setLagrer] = useState(false);
  const [draFeil, setDraFeil] = useState("");
  const [melding, setMelding] = useState<Melding | null>(null);

  // Ferske data fra serveren erstatter det vi viste i mellomtiden.
  const [kilde, setKilde] = useState({ oppgaver, tilgjengelighet });
  if (kilde.oppgaver !== oppgaver || kilde.tilgjengelighet !== tilgjengelighet) {
    setKilde({ oppgaver, tilgjengelighet });
    setOverstyring({});
  }

  const grunnTilgStriper = useMemo(() => slaaSammenTilgjengelighet(tilgjengelighet), [tilgjengelighet]);

  // Oppgavene slik de står etter endringer som er sluppet, men ikke hentet på nytt ennå.
  const overstyrteOppgaver = useMemo(
    () =>
      oppgaver.map((o) => {
        const ov = overstyring[`oppgave-${o.id}`];
        const flyttet = ov?.datoer ? medPeriode(o, ov.periode, ov.datoer, iDag) : o;
        const pause = overstyring[`pause-${o.id}`]?.pause;
        return pause ? medPause(flyttet, pause, iDag) : flyttet;
      }),
    [oppgaver, overstyring, iDag]
  );

  function finnPeriode(ref: StripeRef): Periode | null {
    if (ref.type === "oppgave") {
      const o = overstyrteOppgaver.find((x) => x.id === ref.id);
      return o ? { fra: o.fra, til: o.til } : null;
    }
    if (ref.type === "pause") {
      const o = overstyrteOppgaver.find((x) => x.id === ref.id);
      return o ? pauseVist(o) : null;
    }
    const stripe = grunnTilgStriper.find((x) => x.nokkel === ref.nokkel);
    return stripe ? (overstyring[stripe.nokkel]?.periode ?? { fra: stripe.fra, til: stripe.til }) : null;
  }

  function fjernOverstyring(nokkel: string) {
    setOverstyring((forrige) => {
      const neste = { ...forrige };
      delete neste[nokkel];
      return neste;
    });
  }

  // Setter, endrer eller opphever pausen på en oppgave: vis med en gang, lagre, og tilby angring.
  async function lagrePause(o: KalenderOppgave, pause: OppgavePause, tekst: string) {
    const nokkel = `pause-${o.id}`;
    setDraFeil("");
    setMelding(null);
    setLagrer(true);
    try {
      setOverstyring((forrige) => ({ ...forrige, [nokkel]: { periode: { fra: o.fra, til: o.til }, pause } }));
      const resultat = await settPauseAction({ id: o.id, ...pause });
      if (!resultat.ok) {
        fjernOverstyring(nokkel);
        setDraFeil(resultat.feilmelding);
        router.refresh();
        return;
      }
      const forrige = resultat.data.forrige;
      setMelding({
        tekst,
        angre: async () => {
          const r = await settPauseAction({ id: o.id, ...forrige });
          return r.ok ? { ok: true } : r;
        },
      });
      router.refresh();
    } catch {
      fjernOverstyring(nokkel);
      setDraFeil("Noe gikk galt. Prøv igjen.");
    } finally {
      setLagrer(false);
    }
  }

  // Pauseknappen på en stripe. Ny pause starter i dag når oppgaven er i gang, ellers
  // gjelder den hele oppgaven. Start og slutt kan dras etterpå.
  function byttPause(id: number) {
    if (lagrer) return;
    const o = overstyrteOppgaver.find((x) => x.id === id);
    if (!o) return;
    if (o.pauset) {
      void lagrePause(o, { pauset: false, pauseFra: null, pauseTil: null }, `Tok «${o.tittel}» av pause.`);
    } else {
      const pauseFra = o.fra < iDag && iDag <= o.til ? iDag : null;
      void lagrePause(o, { pauset: true, pauseFra, pauseTil: null }, `Satte «${o.tittel}» på pause. Dra i kantene for å endre når.`);
    }
  }

  // En kant er sluppet på en ny dag: vis endringen med en gang, lagre, og tilby angring.
  async function lagreDra(d: Dra) {
    if (d.ref.type === "pause") {
      const id = d.ref.id;
      const o = overstyrteOppgaver.find((x) => x.id === id);
      if (o && d.kant !== "flytt") {
        const pause = pauseEtterDrag(o, { pauseFra: o.pauseFra ?? null, pauseTil: o.pauseTil ?? null }, d.kant, d.forhandsvisning);
        await lagrePause(o, { pauset: true, ...pause }, `Endret pausen på «${o.tittel}».`);
      }
      return;
    }
    const nokkel = refNokkel(d.ref);
    setDraFeil("");
    setMelding(null);
    setLagrer(true);
    try {
      if (d.ref.type === "oppgave") {
        const id = d.ref.id;
        const o = overstyrteOppgaver.find((x) => x.id === id);
        if (!o) return;
        const datoer = oppgaveDatoerEtterDrag(o, d.opprinnelig, d.kant, d.forhandsvisning);
        setOverstyring((forrige) => ({ ...forrige, [nokkel]: { periode: d.forhandsvisning, datoer } }));
        const resultat = await settOppgaveDatoerAction({ id, ...datoer });
        if (!resultat.ok) {
          fjernOverstyring(nokkel);
          setDraFeil(resultat.feilmelding);
          // Feilen betyr gjerne at noen andre har endret eller slettet den: hent ferske data.
          router.refresh();
          return;
        }
        const forrigeDatoer = resultat.data.forrige;
        setMelding({
          tekst: `${d.kant === "flytt" ? "Flyttet" : "Endret"} «${o.tittel}».`,
          angre: async () => {
            const r = await settOppgaveDatoerAction({ id, ...forrigeDatoer });
            return r.ok ? { ok: true } : r;
          },
        });
      } else {
        if (d.kant === "flytt") return; // Ledig-markeringer flyttes ikke, bare kantene dras.
        setOverstyring((forrige) => ({ ...forrige, [nokkel]: { periode: d.forhandsvisning } }));
        const resultat = await flyttTilgjengelighetKantAction({
          kant: d.kant,
          kantDato: d.kant === "start" ? d.opprinnelig.fra : d.opprinnelig.til,
          nyDato: d.kant === "start" ? d.forhandsvisning.fra : d.forhandsvisning.til,
        });
        if (!resultat.ok) {
          fjernOverstyring(nokkel);
          setDraFeil(resultat.feilmelding);
          // Feilen betyr gjerne at noen andre har endret eller slettet den: hent ferske data.
          router.refresh();
          return;
        }
        const endring = resultat.data;
        setMelding({
          tekst: "Endret din markering.",
          angre: endring
            ? async () => {
                const r = await gjenopprettTilgjengelighetAction(endring);
                return r.ok ? { ok: true } : r;
              }
            : null,
        });
      }
      router.refresh();
    } catch {
      fjernOverstyring(nokkel);
      setDraFeil("Noe gikk galt. Prøv igjen.");
    } finally {
      setLagrer(false);
    }
  }

  async function angre() {
    const handling = melding?.angre;
    if (!handling) return;
    setMelding(null);
    setDraFeil("");
    setLagrer(true);
    try {
      const resultat = await handling();
      if (!resultat.ok) setDraFeil(resultat.feilmelding);
      router.refresh();
    } catch {
      setDraFeil("Noe gikk galt. Prøv igjen.");
    } finally {
      setLagrer(false);
    }
  }

  const { dra, startDra } = useDra({ finnPeriode, onSlipp: lagreDra, sperret: lagrer });
  const aktivNokkel = dra ? refNokkel(dra.ref) : null;

  useEffect(() => {
    if (!melding) return;
    const tid = window.setTimeout(() => setMelding(null), ANGRE_MS);
    return () => window.clearTimeout(tid);
  }, [melding]);

  // Det som faktisk tegnes: sluppet endring eller kanten som dras akkurat nå.
  const visteOppgaver = useMemo(
    () =>
      overstyrteOppgaver.map((o) => {
        if (!dra || dra.ref.type === "tilg" || dra.ref.id !== o.id) return o;
        if (dra.ref.type === "oppgave") {
          return medPeriode(o, dra.forhandsvisning, oppgaveDatoerEtterDrag(o, dra.opprinnelig, dra.kant, dra.forhandsvisning), iDag);
        }
        if (dra.kant === "flytt") return o;
        const pause = pauseEtterDrag(o, { pauseFra: o.pauseFra ?? null, pauseTil: o.pauseTil ?? null }, dra.kant, dra.forhandsvisning);
        return medPause(o, { pauset: true, ...pause }, iDag);
      }),
    [overstyrteOppgaver, dra, iDag]
  );

  // Sammenhengende striper: én per oppgave, og én per rekke like ledig-dager.
  const oppgaveStriper = useMemo<Stripe<KalenderOppgave>[]>(
    () => visteOppgaver.map((o) => ({ nokkel: `oppgave-${o.id}`, fra: o.fra, til: o.til, data: o })),
    [visteOppgaver]
  );
  const tilgStriper = useMemo(
    () =>
      grunnTilgStriper.map((stripe) => {
        const periode = dra && dra.ref.type === "tilg" && dra.ref.nokkel === stripe.nokkel ? dra.forhandsvisning : overstyring[stripe.nokkel]?.periode;
        return periode ? { ...stripe, fra: periode.fra, til: periode.til } : stripe;
      }),
    [grunnTilgStriper, overstyring, dra]
  );

  const oppgaverPaaValgtDato = useMemo(
    () => (valgtDato ? oppgaveStriper.filter((s) => s.fra <= valgtDato && valgtDato <= s.til).map((s) => s.data) : INGEN_OPPGAVER),
    [oppgaveStriper, valgtDato]
  );

  // The padded grid is always chunked into whole Monday-start weeks, so slicing
  // it into groups of 7 and picking the chunk containing the anchor gives the
  // anchor's own week — a pure in-memory re-slice, never a second fetch.
  const ukeDatoer = useMemo(() => {
    for (let i = 0; i < gridDatoer.length; i += 7) {
      const uke = gridDatoer.slice(i, i + 7);
      if (uke.includes(anker)) {
        return uke;
      }
    }
    return gridDatoer.slice(0, 7);
  }, [gridDatoer, anker]);

  const synligeDatoer = visning === "uke" ? ukeDatoer : gridDatoer;

  const maksTelling = useMemo(() => {
    let maks = 0;
    for (const dato of synligeDatoer) {
      const antall = ledigTelling[dato] ?? 0;
      if (antall > maks) {
        maks = antall;
      }
    }
    return maks;
  }, [synligeDatoer, ledigTelling]);

  // Planleggingstallene regnes av det som vises, så de følger med mens en kant dras.
  const plan = useMemo(() => {
    if (!planlegger) return null;
    const planOppgaver: PlanOppgave[] = visteOppgaver.map((o) => ({
      id: o.id,
      tittel: o.tittel,
      start: o.start,
      frist: o.frist,
      estimerteTimer: o.estimerteTimer,
      prosentFerdig: o.prosentFerdig,
      ansvarligIder: o.ansvarlige.map((a) => a.id),
      pauset: o.pauset,
      pauseTil: o.pauseTil,
      pauseFra: o.pauseFra,
      ekstern: o.ekstern,
    }));
    // Én rad per person og dag. En stripe som er dratt over en annen vinner dagen.
    const perDag = new Map<string, PlanTilg>();
    const endret = (nokkel: string) => nokkel === aktivNokkel || nokkel in overstyring;
    for (const stripe of [...tilgStriper].sort((a, b) => Number(endret(a.nokkel)) - Number(endret(b.nokkel)))) {
      const { brukerId, status, fraKl, tilKl } = stripe.data;
      for (const dato of dagerMellom(stripe.fra, stripe.til)) perDag.set(`${brukerId}|${dato}`, { brukerId, dato, status, fraKl, tilKl });
    }
    const planTilg = [...perDag.values()];
    const periode = visning === "uke" ? ukeDatoer : gridDatoer.filter((dato) => dato.slice(0, 7) === anker.slice(0, 7));
    return {
      oppgaver: planOppgaver,
      dagPlaner: byggDagPlaner(planOppgaver, planTilg, synligeDatoer, iDag),
      serier: byggPersonSerier(planOppgaver, planTilg, periode, iDag),
      oppsummering: {
        ...oppsummer(planOppgaver, planTilg, periode, iDag),
        utenfor: tellUtenfor([...planOppgaver, ...andrePlanOppgaver], iDag),
      },
    };
  }, [andrePlanOppgaver, planlegger, visteOppgaver, tilgStriper, aktivNokkel, overstyring, visning, ukeDatoer, gridDatoer, synligeDatoer, anker, iDag]);

  const navn = useMemo(() => {
    const map = new Map<number, string>();
    for (const rad of tilgjengelighet) map.set(rad.brukerId, rad.brukerNavn);
    for (const o of oppgaver) for (const a of o.ansvarlige) map.set(a.id, a.navn);
    return map;
  }, [tilgjengelighet, oppgaver]);

  const valgtOppgave = planlegger && valgtOppgaveId != null ? visteOppgaver.find((o) => o.id === valgtOppgaveId) : undefined;
  const valgtPlanOppgave = valgtOppgave ? plan?.oppgaver.find((o) => o.id === valgtOppgave.id) : undefined;

  function dagTillegg(dato: string) {
    const dagPlan = plan?.dagPlaner.get(dato);
    if (!dagPlan || dagPlan.timer <= 0) return null;
    return (
      <span
        title={dagPlan.overbooket ? "Minst én person har flere timer enn kapasitet" : "Planlagte timer"}
        className={`text-[10px] leading-none ${dagPlan.overbooket ? "text-red-700 dark:text-red-300 font-semibold" : "text-[var(--muted)]"}`}
      >
        {dagPlan.overbooket ? "!" : ""}
        {formaterTimer(dagPlan.timer)}
      </span>
    );
  }

  const ukeRader = useMemo(() => {
    const rader: string[][] = [];
    for (let i = 0; i < synligeDatoer.length; i += 7) {
      rader.push(synligeDatoer.slice(i, i + 7));
    }
    return rader;
  }, [synligeDatoer]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={lagLenke({ dato: forsteIManed(anker, -1), visning: "maned", planlegg: planlegger })}
            className="px-3 py-1.5 rounded border border-[var(--border)] text-sm whitespace-nowrap hover:bg-[var(--surface)]"
          >
            ‹ Forrige måned
          </Link>
          <Link
            href={lagLenke({ visning: "maned", planlegg: planlegger })}
            className="px-3 py-1.5 rounded border border-[var(--border)] text-sm whitespace-nowrap hover:bg-[var(--surface)]"
          >
            I dag
          </Link>
          <Link
            href={lagLenke({ dato: forsteIManed(anker, 1), visning: "maned", planlegg: planlegger })}
            className="px-3 py-1.5 rounded border border-[var(--border)] text-sm whitespace-nowrap hover:bg-[var(--surface)]"
          >
            Neste måned ›
          </Link>
          <span className="ml-2 font-semibold text-[var(--foreground)] capitalize whitespace-nowrap">{manedNavn(anker)}</span>
        </div>

        <div className="flex items-center gap-2">
          {visning === "uke" && (
            <>
              <Link
                href={lagLenke({ dato: leggTilDager(anker, -7), visning: "uke", planlegg: planlegger })}
                className="px-3 py-1.5 rounded border border-[var(--border)] text-sm whitespace-nowrap hover:bg-[var(--surface)]"
              >
                ‹ Forrige uke
              </Link>
              <Link
                href={lagLenke({ dato: leggTilDager(anker, 7), visning: "uke", planlegg: planlegger })}
                className="px-3 py-1.5 rounded border border-[var(--border)] text-sm whitespace-nowrap hover:bg-[var(--surface)]"
              >
                Neste uke ›
              </Link>
            </>
          )}
          <div className="flex rounded-md border border-[var(--border)] overflow-hidden text-sm">
            <button
              type="button"
              onClick={() => setVisning("maned")}
              className={`px-3 py-1.5 ${visning === "maned" ? "bg-[var(--primary)] text-white" : "bg-[var(--card)] hover:bg-[var(--surface)]"}`}
            >
              Måned
            </button>
            <button
              type="button"
              onClick={() => setVisning("uke")}
              className={`px-3 py-1.5 ${visning === "uke" ? "bg-[var(--primary)] text-white" : "bg-[var(--card)] hover:bg-[var(--surface)]"}`}
            >
              Uke
            </button>
          </div>
          <button
            type="button"
            aria-pressed={planlegger}
            onClick={() => setModus(planlegger ? "vanlig" : "planlegg")}
            className={`px-3 py-1.5 rounded-md border border-[var(--border)] text-sm ${
              planlegger ? "bg-[var(--primary)] text-white" : "bg-[var(--card)] hover:bg-[var(--surface)]"
            }`}
          >
            Planlegg
          </button>
          <Link
            href="/admin/dagsplan"
            className="px-3 py-1.5 rounded-md border border-[var(--border)] text-sm bg-[var(--card)] hover:bg-[var(--surface)]"
          >
            Planlegg dag
          </Link>
          {planlegger && (
            <div className="flex rounded-md border border-[var(--border)] overflow-hidden text-sm" role="group" aria-label="Plassering av planleggingstall">
              {(["under", "side"] as const).map((plass) => (
                <button
                  key={plass}
                  type="button"
                  aria-pressed={planPlass === plass}
                  onClick={() => lagrePlanPlass(plass)}
                  className={`px-3 py-1.5 ${planPlass === plass ? "bg-[var(--primary)] text-white" : "bg-[var(--card)] hover:bg-[var(--surface)]"}`}
                >
                  {plass === "under" ? "Under" : "Til siden"}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-4 text-xs text-[var(--muted)]">
        <span className="flex items-center gap-1">
          <span className="inline-block w-3 h-2.5 rounded-sm bg-emerald-200" /> Ledig
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block w-3 h-2.5 rounded-sm bg-slate-200 dark:bg-slate-600/40" style={{ backgroundImage: SKRAVERT }} /> Ikke ledig
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block w-3 h-2.5 rounded-sm bg-slate-300 dark:bg-slate-500" /> Oppgave planlagt
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block w-3 h-2.5 rounded-sm bg-blue-300" /> Oppgave pågår
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block w-3 h-2.5 rounded-sm bg-amber-300/60 dark:bg-amber-400/40" style={{ backgroundImage: SKRAVERT }} /> På pause
        </span>
        <span className="flex items-center gap-1">
          <span className="inline-block w-3 h-2.5 rounded-sm bg-red-300" /> Over ferdigdato
        </span>
      </div>

      {draFeil && (
        <p role="alert" className="text-sm text-red-600 dark:text-red-400">
          {draFeil}
        </p>
      )}

      {/* Kalender og planleggingstall. «Til siden» gjelder brede skjermer: da går de ut
          over sidens vanlige bredde og står side om side. Ellers ligger tallene under. */}
      <div
        data-planplass={tilSiden ? "side" : "under"}
        className={
          tilSiden
            ? "space-y-6 xl:space-y-0 xl:grid xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] xl:gap-6 xl:items-start xl:relative xl:left-1/2 xl:-translate-x-1/2 xl:w-[min(calc(100vw-3rem),110rem)]"
            : "space-y-6"
        }
      >
      <div className={`bg-[var(--card)] rounded-xl border border-[var(--border)] overflow-hidden ${dra ? "select-none" : ""}`}>
        <div className="grid grid-cols-7 bg-[var(--surface)] border-b border-[var(--border)]">
          {UKEDAG_NAVN.map((navn) => (
            <div key={navn} className="px-2 py-2 text-xs font-medium text-[var(--muted)] text-center">
              {navn}
            </div>
          ))}
        </div>

        {ukeRader.map((uke) => (
          <UkeRad
            key={uke[0]}
            uke={uke}
            anker={anker}
            valgtDato={valgtDato}
            tilgStriper={tilgStriper}
            oppgaveStriper={oppgaveStriper}
            hendelserPerDag={arbeidshendelserPerDag}
            ledigTelling={ledigTelling}
            maksTelling={maksTelling}
            naavaerendeBrukerId={naavaerendeBrukerId}
            maksOppgaveLinjer={planlegger ? null : MAKS_OPPGAVELINJER}
            dagTillegg={planlegger ? dagTillegg : undefined}
            onVelgOppgave={planlegger ? setValgtOppgaveId : undefined}
            valgtOppgaveId={valgtOppgave?.id ?? null}
            onVelgDag={setValgtDato}
            onStartDra={startDra}
            onByttPause={byttPause}
            aktivNokkel={aktivNokkel}
          />
        ))}
      </div>

      {(dra || melding) && (
        <div
          role="status"
          className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 px-4 py-2 rounded-lg shadow-lg bg-[var(--foreground)] text-[var(--background)] text-sm"
        >
          {dra ? (
            <span>
              {formaterDagManed(dra.forhandsvisning.fra)} – {formaterDagManed(dra.forhandsvisning.til)},{" "}
              {antallDagerTekst(dra.forhandsvisning)}
            </span>
          ) : (
            melding && (
              <>
                <span>{melding.tekst}</span>
                {melding.angre && (
                  <button type="button" onClick={angre} className="font-semibold underline underline-offset-2">
                    Angre
                  </button>
                )}
              </>
            )
          )}
        </div>
      )}

      {plan && (
        <div className={tilSiden ? "xl:sticky xl:top-4 xl:max-h-[calc(100vh-2rem)] xl:overflow-y-auto" : undefined}>
        <PlanPanel
          periodeNavn={visning === "uke" ? `uke ${ukenummer(ukeDatoer[0])}` : manedNavn(anker)}
          oppsummering={plan.oppsummering}
          serier={plan.serier}
          iDag={iDag}
          navn={navn}
          valgt={
            valgtOppgave && valgtPlanOppgave
              ? { oppgave: valgtOppgave, periode: { fra: valgtOppgave.fra, til: valgtOppgave.til }, fordeling: fordelTimer(valgtPlanOppgave, iDag) }
              : null
          }
          onLukkValgt={() => setValgtOppgaveId(null)}
        />
        </div>
      )}
      </div>

      {valgtDato && (
        <DagDetaljer
          key={valgtDato}
          dato={valgtDato}
          onLukk={() => setValgtDato(null)}
          boliger={boliger}
          tilgjengelighetRader={tilgjengelighetPerDag.get(valgtDato) ?? []}
          arbeidshendelseRader={arbeidshendelserPerDag.get(valgtDato) ?? []}
          oppgaveRader={oppgaverPaaValgtDato}
          onByttPause={byttPause}
          naavaerendeBrukerId={naavaerendeBrukerId}
          dagPlan={plan?.dagPlaner.get(valgtDato)}
          navn={navn}
          router={router}
        />
      )}
    </div>
  );
}
