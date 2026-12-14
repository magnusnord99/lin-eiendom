"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { slaaSammenTilgjengelighet, type Stripe } from "@/lib/kalenderstriper";
import { SKRAVERT, type ArbeidshendelseRad, type KalenderOppgave, type TilgjengelighetRad } from "./kalenderTyper";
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
  ledigTelling: Record<string, number>;
  naavaerendeBrukerId: number | null;
}

const INGEN_OPPGAVER: KalenderOppgave[] = [];
// Oppgavelinjer per uke i vanlig modus. Planleggingsmodus viser alle.
const MAKS_OPPGAVELINJER = 4;

const UKEDAG_NAVN = ["Man", "Tir", "Ons", "Tor", "Fre", "Lør", "Søn"];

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
  gridDatoer,
  boliger,
  tilgjengelighet,
  arbeidshendelser,
  oppgaver = INGEN_OPPGAVER,
  ledigTelling,
  naavaerendeBrukerId,
}: KalenderGridProps) {
  const router = useRouter();
  // Seeded from the `?visning=` search param (via page.tsx), not hardcoded to "maned" —
  // otherwise navigating with a `?dato=...` link (which Next.js 16 treats as a distinct
  // page-segment cache key) would remount this component and always reset to month view,
  // even when the link was a week-view "Neste uke"/"Forrige uke" navigation.
  const [visning, setVisning] = useState<"maned" | "uke">(initialVisning);
  const [valgtDato, setValgtDato] = useState<string | null>(null);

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

  // Sammenhengende striper: én per oppgave, og én per rekke like ledig-dager.
  const oppgaveStriper = useMemo<Stripe<KalenderOppgave>[]>(
    () => oppgaver.map((o) => ({ nokkel: `oppgave-${o.id}`, fra: o.fra, til: o.til, data: o })),
    [oppgaver]
  );
  const tilgStriper = useMemo(() => slaaSammenTilgjengelighet(tilgjengelighet), [tilgjengelighet]);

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
        <div className="flex items-center gap-2">
          <Link
            href={`/admin/kalender?dato=${forsteIManed(anker, -1)}&visning=maned`}
            className="px-3 py-1.5 rounded border border-[var(--border)] text-sm hover:bg-[var(--surface)]"
          >
            ‹ Forrige måned
          </Link>
          <Link
            href="/admin/kalender?visning=maned"
            className="px-3 py-1.5 rounded border border-[var(--border)] text-sm hover:bg-[var(--surface)]"
          >
            I dag
          </Link>
          <Link
            href={`/admin/kalender?dato=${forsteIManed(anker, 1)}&visning=maned`}
            className="px-3 py-1.5 rounded border border-[var(--border)] text-sm hover:bg-[var(--surface)]"
          >
            Neste måned ›
          </Link>
          <span className="ml-2 font-semibold text-[var(--foreground)] capitalize">{manedNavn(anker)}</span>
        </div>

        <div className="flex items-center gap-2">
          {visning === "uke" && (
            <>
              <Link
                href={`/admin/kalender?dato=${leggTilDager(anker, -7)}&visning=uke`}
                className="px-3 py-1.5 rounded border border-[var(--border)] text-sm hover:bg-[var(--surface)]"
              >
                ‹ Forrige uke
              </Link>
              <Link
                href={`/admin/kalender?dato=${leggTilDager(anker, 7)}&visning=uke`}
                className="px-3 py-1.5 rounded border border-[var(--border)] text-sm hover:bg-[var(--surface)]"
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
          <span className="inline-block w-3 h-2.5 rounded-sm bg-red-300" /> Over ferdigdato
        </span>
      </div>

      <div className="bg-[var(--card)] rounded-xl border border-[var(--border)] overflow-hidden">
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
            maksOppgaveLinjer={MAKS_OPPGAVELINJER}
            onVelgDag={setValgtDato}
          />
        ))}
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
          naavaerendeBrukerId={naavaerendeBrukerId}
          router={router}
        />
      )}
    </div>
  );
}
