"use client";

import BoligLenke from "@/components/admin/BoligLenke";
import Fremdriftsvelger from "@/components/admin/Fremdriftsvelger";
import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, GripVertical, X } from "lucide-react";
import { formaterTimer, STANDARD_DAGSTIMER, type PlanTilg } from "@/lib/kalenderplan";
import { beregnPlanEffekt, type BeregnetRad, type PersonPlan } from "@/lib/dagsplan";
import type { OppgaveTilstand } from "@/lib/oppgave";
import { leggTilDager } from "@/lib/kalenderstriper";
import { formaterDagManed } from "../../kalender/kalenderTyper";
import PlanEffektPanel from "./PlanEffektPanel";
import { fjernAction, flyttAction, leggTilAction, settFremdriftAction, settTimerAction, settValgAction, type DagsplanResultat } from "./actions";

export type TavleOppgave = {
  id: number;
  tittel: string;
  eiendomId: number;
  eiendomTittel: string;
  delprosjektNavn: string | null;
  ferdig: boolean;
  paagar: boolean;
  // Hvor oppgaven står den dagen som planlegges.
  tilstand: OppgaveTilstand;
  estimerteTimer: number | null;
  prosentFerdig: number;
  timerIgjen: number | null;
  start: string | null;
  frist: string | null;
  ansvarlige: Array<{ id: number; navn: string }>;
};

// Reglene `lib/dagsplan.ts` regner etter, i klartekst. Endres de der, må de endres her.
const REGNEREGLER = [
  "«Gjør ferdig» teller timene som er igjen av oppgaven: estimatet minus den andelen som er meldt ferdig.",
  "Er flere satt opp på samme oppgave, deles timene likt mellom dem.",
  "«Jobb videre» teller timene du selv setter for hver person. Forslaget er halvparten av det som er igjen, høyst 8 timer.",
  "Oppgaver uten estimat har ukjent tid når de skal gjøres ferdig, og teller som 0 i summen.",
  "Ledig hele dagen regnes som 8 timer. Ledig med klokkeslett gir timene mellom klokkeslettene.",
  "Uten markering i kalenderen er kapasiteten ukjent, og ingen blir merket som overbooket.",
  "Grafene øverst ser på alle uferdige oppgaver med estimat, eller på boligen du har valgt i listen. Planen tar aldri unna mer enn det som er igjen av en oppgave.",
  "«Må jobbe per dag» er det jevne tempoet som trengs for å rekke alle fristene. Oppgaver som er over fristen, regnes som om de må tas den dagen som planlegges.",
  "Linjen «Hver dag som denne» antar at det tas unna like mange timer hver dag framover, helger medregnet.",
  "Oppgaver et eksternt firma gjør er ikke med: de kan ikke dras inn på noen av dere, og teller ikke i timene eller grafene.",
  "Å sette opp planen endrer ikke oppgaven: status, prosent ferdig og ansvarlige er som før.",
  "Skyveren for prosent ferdig endrer selve oppgaven, som på oppgavesiden: 0 % er ikke startet, 100 % er ferdig.",
];

const DRA_TYPE = "application/x-dagsplan";
type Dratt = { type: "oppgave"; id: number } | { type: "rad"; id: number };

const langDato = (iso: string) =>
  new Intl.DateTimeFormat("nb-NO", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00.000Z`));

function tilgTekst(rad: PlanTilg | undefined, kapasitet: number | null): string {
  if (!rad || kapasitet == null) return "Ingen markering i kalenderen";
  const tid = rad.fraKl && rad.tilKl ? ` ${rad.fraKl}–${rad.tilKl}` : "";
  return rad.status === "ledig" ? `Ledig${tid} · ${formaterTimer(kapasitet)}` : `Ikke ledig${tid}${kapasitet > 0 ? ` · ${formaterTimer(kapasitet)} igjen` : ""}`;
}

const TILSTAND_MERKE: Partial<Record<OppgaveTilstand, string>> = { pause: "På pause", venter: "Venter på andre" };

export default function DagsplanTavle({
  dato,
  iDag,
  oppgaver,
  brukere,
  personer,
  tilgjengelighet,
  eksterne = [],
}: {
  dato: string;
  iDag: string;
  oppgaver: TavleOppgave[];
  brukere: Array<{ id: number; navn: string }>;
  personer: PersonPlan[];
  tilgjengelighet: PlanTilg[];
  // Det eksterne firma gjør denne dagen. Bare til orientering.
  eksterne?: Array<{ id: number; tittel: string; firma: string | null; eiendomId: number; eiendomTittel: string }>;
}) {
  const router = useRouter();
  const [venter, startOvergang] = useTransition();
  const [feil, settFeil] = useState("");
  const [eiendomFilter, settEiendomFilter] = useState<number | "alle">("alle");
  const [sok, settSok] = useState("");
  // Kolonnen det dras over, for å vise hvor kortet lander.
  const [over, settOver] = useState<number | null>(null);

  const oppgavePerId = useMemo(() => new Map(oppgaver.map((o) => [o.id, o])), [oppgaver]);
  const navn = useMemo(() => new Map(brukere.map((b) => [b.id, b.navn])), [brukere]);
  const tilgPerBruker = useMemo(() => new Map(tilgjengelighet.map((t) => [t.brukerId, t])), [tilgjengelighet]);
  // Hvem som står på hver oppgave denne dagen: brukerId → raden.
  const paOppgave = useMemo(() => {
    const kart = new Map<number, Map<number, BeregnetRad>>();
    for (const person of personer) {
      for (const rad of person.rader) {
        if (!kart.has(rad.oppgaveId)) kart.set(rad.oppgaveId, new Map());
        kart.get(rad.oppgaveId)!.set(person.brukerId, rad);
      }
    }
    return kart;
  }, [personer]);

  function kjor(handling: () => Promise<DagsplanResultat>) {
    settFeil("");
    startOvergang(async () => {
      const svar = await handling();
      if (!svar.ok) settFeil(svar.feilmelding);
    });
  }

  function slipp(e: React.DragEvent, brukerId: number) {
    e.preventDefault();
    settOver(null);
    let dratt: Dratt;
    try {
      dratt = JSON.parse(e.dataTransfer.getData(DRA_TYPE));
    } catch {
      return;
    }
    if (dratt.type === "oppgave") kjor(() => leggTilAction({ dato, oppgaveId: dratt.id, brukerId }));
    else kjor(() => flyttAction({ id: dratt.id, brukerId }));
  }

  const startDra = (e: React.DragEvent, dratt: Dratt) => {
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData(DRA_TYPE, JSON.stringify(dratt));
  };

  const eiendommer = useMemo(() => {
    const kart = new Map<number, string>();
    for (const o of oppgaver) if (!o.ferdig) kart.set(o.eiendomId, o.eiendomTittel);
    return [...kart].sort((a, b) => a[1].localeCompare(b[1], "nb-NO"));
  }, [oppgaver]);

  const sokt = sok.trim().toLowerCase();
  const synlige = oppgaver.filter(
    (o) => !o.ferdig && (eiendomFilter === "alle" || o.eiendomId === eiendomFilter) && (!sokt || `${o.tittel} ${o.delprosjektNavn ?? ""}`.toLowerCase().includes(sokt))
  );
  // Det som kan gjøres den dagen først; pause og venting til slutt.
  const rang = (o: TavleOppgave) => (o.tilstand === "klar" ? (o.paagar ? 0 : 1) : 2);
  const grupper = eiendommer
    .map(([id, tittel]) => ({ id, tittel, oppgaver: synlige.filter((o) => o.eiendomId === id).sort((a, b) => rang(a) - rang(b)) }))
    .filter((g) => g.oppgaver.length > 0);

  const totalt = personer.reduce((sum, p) => sum + p.planlagt, 0);
  const iArbeid = personer.filter((p) => p.rader.length > 0).length;
  const antallOppgaver = paOppgave.size;
  const ukjente = personer.reduce((sum, p) => sum + p.ukjente, 0);

  // Grafene følger boligen som er valgt i listen, og regnes på nytt når planen endres.
  const effekt = useMemo(
    () => beregnPlanEffekt(eiendomFilter === "alle" ? oppgaver : oppgaver.filter((o) => o.eiendomId === eiendomFilter), personer, dato),
    [oppgaver, personer, dato, eiendomFilter]
  );
  const eiendomNavn = useMemo(() => new Map(eiendommer), [eiendommer]);

  const datoKnapp = "px-3 py-1.5 rounded-md border border-[var(--border)] text-sm bg-[var(--card)] hover:bg-[var(--surface)]";
  const valgtKnapp = "px-3 py-1.5 rounded-md border border-[var(--primary)] text-sm bg-[var(--primary)] text-white";
  const lenke = (d: string) => `/admin/oppgaver/planlegg?dato=${d}`;
  const iMorgen = leggTilDager(iDag, 1);

  return (
    <div className={venter ? "cursor-progress" : undefined}>
      {/* Dato */}
      <div className="flex flex-wrap items-center gap-2 mb-2">
        <Link href={lenke(leggTilDager(dato, -1))} aria-label="Forrige dag" className={`${datoKnapp} px-2`}>
          <ChevronLeft className="w-4 h-4" />
        </Link>
        <input
          type="date"
          aria-label="Dato"
          value={dato}
          onChange={(e) => e.target.value && router.push(lenke(e.target.value))}
          className="px-3 py-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] text-sm text-[var(--foreground)]"
        />
        <Link href={lenke(leggTilDager(dato, 1))} aria-label="Neste dag" className={`${datoKnapp} px-2`}>
          <ChevronRight className="w-4 h-4" />
        </Link>
        <Link href={lenke(iDag)} className={dato === iDag ? valgtKnapp : datoKnapp}>
          I dag
        </Link>
        <Link href={lenke(iMorgen)} className={dato === iMorgen ? valgtKnapp : datoKnapp}>
          I morgen
        </Link>
      </div>
      <p className="text-sm text-[var(--muted)] mb-6">
        <span className="font-semibold text-[var(--foreground)] first-letter:uppercase inline-block">{langDato(dato)}</span>
        {" · "}
        {antallOppgaver === 0
          ? "ingenting planlagt ennå"
          : `${formaterTimer(totalt)} planlagt · ${antallOppgaver} ${antallOppgaver === 1 ? "oppgave" : "oppgaver"} · ${iArbeid} ${iArbeid === 1 ? "person" : "personer"}`}
        {ukjente > 0 && ` · ${ukjente} uten kjent tid`}
        {dato < iDag && " · dagen er passert"}
      </p>

      {feil && (
        <p role="alert" className="mb-4 rounded-md border border-red-300 dark:border-red-400/40 bg-red-50 dark:bg-red-400/10 px-3 py-2 text-sm text-red-700 dark:text-red-300">
          {feil}
        </p>
      )}

      {eksterne.length > 0 && (
        <section data-eksterne className="mb-4 rounded-lg border border-violet-200 dark:border-violet-400/30 bg-violet-50 dark:bg-violet-400/10 px-4 py-3 text-sm">
          <h2 className="font-semibold text-[var(--foreground)]">Eksterne denne dagen</h2>
          <ul className="mt-1 space-y-0.5 text-[var(--foreground)]">
            {eksterne.map((e) => (
              <li key={e.id}>
                <span className="font-medium">{e.firma ?? "Firma ikke valgt"}</span>: {e.tittel}
                <span className="text-[var(--muted)]"> · {e.eiendomTittel}</span>
              </li>
            ))}
          </ul>
          <p className="mt-1 text-xs text-[var(--muted)]">Tar ikke av timene deres.</p>
        </section>
      )}

      <PlanEffektPanel effekt={effekt} dato={dato} omfang={eiendomFilter === "alle" ? null : (eiendomNavn.get(eiendomFilter) ?? null)} eiendomNavn={eiendomNavn} />

      <div className="grid gap-6 grid-cols-[minmax(0,1fr)] lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] items-start">
        {/* Oppgavene som kan settes opp */}
        <section aria-label="Oppgaver" className="bg-[var(--card)] rounded-xl border border-[var(--border)] lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)] flex flex-col min-h-0">
          <div className="p-4 border-b border-[var(--border)] space-y-2">
            <h2 className="font-semibold text-[var(--foreground)]">Oppgaver</h2>
            <p className="text-xs text-[var(--muted)]">Dra en oppgave over på en person, eller trykk på navnet under oppgaven.</p>
            <div className="flex gap-2">
              <select
                aria-label="Bolig"
                value={eiendomFilter}
                onChange={(e) => settEiendomFilter(e.target.value === "alle" ? "alle" : Number(e.target.value))}
                className="min-w-0 flex-1 px-2 py-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] text-sm text-[var(--foreground)]"
              >
                <option value="alle">Alle boliger</option>
                {eiendommer.map(([id, tittel]) => (
                  <option key={id} value={id}>
                    {tittel}
                  </option>
                ))}
              </select>
              <input
                type="search"
                aria-label="Søk i oppgaver"
                placeholder="Søk"
                value={sok}
                onChange={(e) => settSok(e.target.value)}
                className="min-w-0 flex-1 px-2 py-1.5 rounded-md border border-[var(--border)] bg-[var(--card)] text-sm text-[var(--foreground)]"
              />
            </div>
          </div>
          <div className="p-3 space-y-4 overflow-y-auto">
            {grupper.length === 0 && <p className="text-sm text-[var(--muted)] px-1 py-4 text-center">Ingen uferdige oppgaver her.</p>}
            {grupper.map((gruppe) => (
              <div key={gruppe.id}>
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)] px-1 mb-1.5"><BoligLenke id={gruppe.id} tittel={gruppe.tittel} /></h3>
                <ul className="space-y-2">
                  {gruppe.oppgaver.map((o) => {
                    const satt = paOppgave.get(o.id);
                    const merke = TILSTAND_MERKE[o.tilstand];
                    return (
                      <li
                        key={o.id}
                        draggable
                        onDragStart={(e) => startDra(e, { type: "oppgave", id: o.id })}
                        className={`rounded-lg border px-3 py-2 cursor-grab active:cursor-grabbing ${
                          satt ? "border-[var(--secondary)] bg-[var(--surface)]" : "border-[var(--border)] bg-[var(--card)]"
                        }`}
                      >
                        <div className="flex items-start gap-2">
                          <GripVertical aria-hidden className="w-4 h-4 mt-0.5 shrink-0 text-[var(--muted)]" />
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium text-[var(--foreground)] break-words">{o.tittel}</p>
                            {(o.estimerteTimer == null || o.frist || merke) && (
                              <p className="text-xs text-[var(--muted)]">
                                {[
                                  o.estimerteTimer == null && <span key="e">Mangler estimat</span>,
                                  o.frist && (
                                    <span key="f" className={o.frist < dato ? "text-red-600 dark:text-red-400" : undefined}>
                                      ferdig {formaterDagManed(o.frist)}
                                    </span>
                                  ),
                                  merke && (
                                    <span key="m" className="text-amber-700 dark:text-amber-300">
                                      {merke}
                                    </span>
                                  ),
                                ]
                                  .filter(Boolean)
                                  .flatMap((del, i) => (i === 0 ? [del] : [" · ", del]))}
                              </p>
                            )}
                          </div>
                        </div>
                        <div className="mt-1">
                          <Fremdriftsvelger
                            key={o.prosentFerdig}
                            tittel={o.tittel}
                            estimerteTimer={o.estimerteTimer}
                            prosentFerdig={o.prosentFerdig}
                            onLagre={(prosent) => kjor(() => settFremdriftAction({ oppgaveId: o.id, prosentFerdig: prosent }))}
                          />
                        </div>
                        <div className="flex flex-wrap gap-1.5 mt-2" role="group" aria-label={`Hvem skal jobbe på ${o.tittel}`}>
                          {brukere.map((b) => {
                            const rad = satt?.get(b.id);
                            const ansvarlig = o.ansvarlige.some((a) => a.id === b.id);
                            return (
                              <button
                                key={b.id}
                                type="button"
                                aria-pressed={rad != null}
                                disabled={venter}
                                title={ansvarlig ? `${b.navn} er ansvarlig for oppgaven` : undefined}
                                onClick={() => kjor(() => (rad ? fjernAction({ id: rad.id }) : leggTilAction({ dato, oppgaveId: o.id, brukerId: b.id })))}
                                className={`px-2 py-0.5 rounded-full border text-xs ${
                                  rad
                                    ? "bg-[var(--primary)] border-[var(--primary)] text-white"
                                    : `bg-[var(--card)] text-[var(--foreground)] hover:bg-[var(--surface)] ${
                                        ansvarlig ? "border-[var(--secondary)] font-semibold" : "border-[var(--border)]"
                                      }`
                                }`}
                              >
                                {b.navn.split(" ")[0]}
                              </button>
                            );
                          })}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </div>
        </section>

        {/* Én kolonne per person */}
        <section aria-label="Plan per person" className="grid gap-4 grid-cols-[repeat(auto-fill,minmax(15rem,1fr))] items-start">
          {personer.map((person) => {
            const maks = Math.max(person.kapasitet ?? STANDARD_DAGSTIMER, person.planlagt, 1);
            const ledig = person.kapasitet != null ? person.kapasitet - person.planlagt : null;
            return (
              <div
                key={person.brukerId}
                onDragOver={(e) => {
                  if (!e.dataTransfer.types.includes(DRA_TYPE)) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "move";
                  if (over !== person.brukerId) settOver(person.brukerId);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) settOver(null);
                }}
                onDrop={(e) => slipp(e, person.brukerId)}
                className={`bg-[var(--card)] rounded-xl border p-4 transition-colors ${
                  over === person.brukerId ? "border-[var(--accent)] ring-2 ring-[var(--accent)]/30" : "border-[var(--border)]"
                }`}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <h2 className="font-semibold text-[var(--foreground)] truncate">{navn.get(person.brukerId)}</h2>
                  <p className="text-sm tabular-nums text-[var(--foreground)] whitespace-nowrap">
                    {person.overbooket ? "! " : ""}
                    {formaterTimer(person.planlagt)}
                    {person.kapasitet != null && <span className="text-[var(--muted)]"> av {formaterTimer(person.kapasitet)}</span>}
                  </p>
                </div>
                <p className="text-xs text-[var(--muted)] mb-2">
                  {tilgTekst(tilgPerBruker.get(person.brukerId), person.kapasitet)}
                  {ledig != null && person.rader.length > 0 && (ledig < -1e-9 ? ` · ${formaterTimer(-ledig)} for mye` : ` · ${formaterTimer(ledig)} til overs`)}
                </p>
                <div className="relative h-2 rounded-full bg-[var(--surface)] mb-3" aria-hidden>
                  <div
                    className={`voks-bredde h-full rounded-full ${person.overbooket ? "bg-[#dc3c3d]" : "bg-[#4A90D9] dark:bg-[#5BA0E6]"}`}
                    style={{ width: `${Math.min(100, (person.planlagt / maks) * 100)}%` }}
                  />
                  {person.kapasitet != null && person.kapasitet > 0 && (
                    <span className="absolute -inset-y-1 w-0.5 bg-[var(--foreground)]" style={{ left: `${Math.min(100, (person.kapasitet / maks) * 100)}%` }} />
                  )}
                </div>

                {person.rader.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-[var(--border)] px-3 py-6 text-center text-sm text-[var(--muted)]">Slipp oppgaver her</p>
                ) : (
                  <ul className="space-y-2">
                    {person.rader.map((rad) => {
                      const oppgave = oppgavePerId.get(rad.oppgaveId);
                      if (!oppgave) return null;
                      return (
                        <PlanKort
                          key={rad.id}
                          rad={rad}
                          oppgave={oppgave}
                          deltMed={(paOppgave.get(rad.oppgaveId)?.size ?? 1) - 1}
                          venter={venter}
                          kjor={kjor}
                          onDragStart={(e) => startDra(e, { type: "rad", id: rad.id })}
                        />
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })}
        </section>
      </div>

      <details className="mt-8 text-sm">
        <summary className="text-[var(--primary-text)] cursor-pointer hover:underline">Slik regnes det</summary>
        <ul className="mt-2 list-disc pl-5 space-y-1 text-[var(--muted)]">
          {REGNEREGLER.map((regel) => (
            <li key={regel}>{regel}</li>
          ))}
        </ul>
      </details>
    </div>
  );
}

// Én oppgave hos én person: valget mellom å gjøre ferdig og å jobbe videre, og timene.
function PlanKort({
  rad,
  oppgave,
  deltMed,
  venter,
  kjor,
  onDragStart,
}: {
  rad: BeregnetRad;
  oppgave: TavleOppgave;
  deltMed: number;
  venter: boolean;
  kjor: (handling: () => Promise<DagsplanResultat>) => void;
  onDragStart: (e: React.DragEvent) => void;
}) {
  const valgKnapp = (aktiv: boolean) =>
    `flex-1 px-2 py-1 text-xs whitespace-nowrap ${aktiv ? "bg-[var(--primary)] text-white" : "bg-[var(--card)] text-[var(--foreground)] hover:bg-[var(--surface)]"}`;

  function lagreTimer(tekst: string) {
    const timer = Number(tekst.replace(",", "."));
    if (tekst.trim() === "" || !Number.isFinite(timer) || timer === rad.timer) return;
    kjor(() => settTimerAction({ id: rad.id, timer }));
  }

  return (
    <li draggable onDragStart={onDragStart} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 cursor-grab active:cursor-grabbing">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className={`text-sm font-medium text-[var(--foreground)] break-words ${rad.ferdig ? "line-through opacity-70" : ""}`}>{oppgave.tittel}</p>
          <p className="text-xs text-[var(--muted)]">
            <Link href={`/admin/boliger/${oppgave.eiendomId}/oppgaver`} className="hover:underline">
              {oppgave.eiendomTittel}
            </Link>
            {deltMed > 0 && ` · sammen med ${deltMed} ${deltMed === 1 ? "annen" : "andre"}`}
          </p>
        </div>
        <button
          type="button"
          aria-label={`Fjern ${oppgave.tittel} fra planen`}
          disabled={venter}
          onClick={() => kjor(() => fjernAction({ id: rad.id }))}
          className="p-1 -m-1 rounded text-[var(--muted)] hover:text-[var(--foreground)] hover:bg-[var(--card)]"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {rad.ferdig ? (
        <p className="mt-2 text-xs font-medium text-green-700 dark:text-green-400">Meldt ferdig</p>
      ) : (
        <>
          <div className="mt-2 flex rounded-md border border-[var(--border)] overflow-hidden" role="group" aria-label="Mål for dagen">
            <button type="button" aria-pressed={rad.gjorFerdig} disabled={venter} onClick={() => !rad.gjorFerdig && kjor(() => settValgAction({ id: rad.id, gjorFerdig: true }))} className={valgKnapp(rad.gjorFerdig)}>
              Gjør ferdig
            </button>
            <button type="button" aria-pressed={!rad.gjorFerdig} disabled={venter} onClick={() => rad.gjorFerdig && kjor(() => settValgAction({ id: rad.id, gjorFerdig: false }))} className={valgKnapp(!rad.gjorFerdig)}>
              Jobb videre
            </button>
          </div>
          <div className="mt-2 flex items-center gap-2">
            {rad.gjorFerdig ? (
              <span className={`shrink-0 text-sm font-semibold tabular-nums whitespace-nowrap ${rad.timerDenneDagen == null ? "text-amber-700 dark:text-amber-300" : "text-[var(--foreground)]"}`}>
                {rad.timerDenneDagen == null ? "? t" : formaterTimer(rad.timerDenneDagen)}
              </span>
            ) : (
              <label className="shrink-0 flex items-center gap-1 text-sm font-semibold text-[var(--foreground)]">
                <input
                  // Nytt tall fra tjeneren gir et nytt felt, så det viser det som er lagret.
                  key={rad.timer ?? "tom"}
                  type="text"
                  inputMode="decimal"
                  aria-label={`Timer på ${oppgave.tittel}`}
                  defaultValue={rad.timer != null ? String(rad.timer).replace(".", ",") : ""}
                  placeholder="?"
                  onBlur={(e) => lagreTimer(e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                  className="w-14 px-1.5 py-1 rounded-md border border-[var(--border)] bg-[var(--card)] text-right tabular-nums"
                />
                t
              </label>
            )}
            <p className="min-w-0 text-xs text-[var(--muted)]">
              {rad.gjorFerdig
                ? rad.timerDenneDagen == null
                  ? "Mangler estimat, så tiden er ukjent."
                  : deltMed > 0
                    ? `${formaterTimer(oppgave.timerIgjen ?? 0)} igjen, delt på ${deltMed + 1}.`
                    : "Alt som er igjen."
                : oppgave.timerIgjen != null
                  ? `av ${formaterTimer(oppgave.timerIgjen)} som er igjen.`
                  : "Oppgaven mangler estimat."}
            </p>
          </div>
        </>
      )}
      <div className="mt-1">
        <Fremdriftsvelger
          key={oppgave.prosentFerdig}
          tittel={oppgave.tittel}
          estimerteTimer={oppgave.estimerteTimer}
          prosentFerdig={oppgave.prosentFerdig}
          onLagre={(prosent) => kjor(() => settFremdriftAction({ oppgaveId: oppgave.id, prosentFerdig: prosent }))}
        />
      </div>
    </li>
  );
}
