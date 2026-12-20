"use client";

import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowUp, ChevronRight, FileUp, FolderPlus, FolderUp, LayoutGrid, List, Plus, SlidersHorizontal, X } from "lucide-react";
import { DOKUMENT_KATEGORIER, KATEGORI_LABELS } from "@/lib/dokument";
import { erIEllerUnder, mappenavn, medOvermapper, overmappe } from "@/lib/dokumentmappe";
import { fraFilvelger, fraSlipp } from "@/components/admin/opplasting";
import { endreDokumentAction, flyttDokumentAction, flyttMappeAction, opprettMappeAction, slettTomMappeAction, type Resultat } from "./actions";
import { EndreDialog, FlyttDialog, NyMappeDialog, felt } from "./Dialoger";
import { Fil, KOLONNER, Mappe, type Dra } from "./Elementer";
import Meny from "./Meny";
import { flertall, kanFlyttes, sammenlign, sorter, type Dok, type Element, type Sortering } from "./felles";
import { useOpplasting } from "./useOpplasting";

// Dokumentene til en bolig, i mapper som i Google Drive.

type Props = { eiendomId: number; delprosjekter: { id: number; navn: string }[]; dokumenter: Dok[]; mapper: string[] };
type Dialog = { type: "nyMappe" } | { type: "flytt"; element: Element } | { type: "endre"; dok: Dok };

const ALLE = "alle";
const UTEN_DELPROSJEKT = "ingen";

// Valgt visning huskes i nettleseren.
const VISNING = "dokumenter-visning";
const VISNING_ENDRET = "dokumenter-visning-endret";
function lytt(endret: () => void) {
  window.addEventListener(VISNING_ENDRET, endret);
  return () => window.removeEventListener(VISNING_ENDRET, endret);
}
function lesVisning(): string {
  try {
    return localStorage.getItem(VISNING) ?? "rutenett";
  } catch {
    return "rutenett";
  }
}
function velgVisning(visning: string) {
  try {
    localStorage.setItem(VISNING, visning);
  } catch {
    // Uten lagring i nettleseren brukes rutenett.
  }
  window.dispatchEvent(new Event(VISNING_ENDRET));
}

const harFiler = (e: { dataTransfer: DataTransfer | null }) => e.dataTransfer?.types.includes("Files") ?? false;

export default function DokumentPanel({ eiendomId, delprosjekter, dokumenter, mapper }: Props) {
  const router = useRouter();
  const rutenett = useSyncExternalStore(lytt, lesVisning, () => "rutenett") !== "liste";
  // Mappen som vises, som sti («Boligmappe/Tegninger»). Tom = øverste nivå.
  const [sti, setSti] = useState("");
  const [sok, setSok] = useState("");
  const [visFilter, setVisFilter] = useState(false);
  const [kategori, setKategori] = useState(ALLE);
  const [delprosjekt, setDelprosjekt] = useState(ALLE);
  const [sortering, setSortering] = useState<Sortering>({ felt: "navn", synkende: false });
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [feil, setFeil] = useState("");
  // Det som flyttes eller slettes akkurat nå.
  const [opptatt, setOpptatt] = useState<string | null>(null);
  const [drar, setDrar] = useState<Element | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [filerOver, setFilerOver] = useState(false);
  const filvelger = useRef<HTMLInputElement>(null);
  const mappevelger = useRef<HTMLInputElement>(null);
  const { lastOpp, laster, fremdrift, lukk } = useOpplasting(eiendomId);

  // ---------- Det som vises ----------

  const antallFilter = Number(kategori !== ALLE) + Number(delprosjekt !== ALLE);
  const filtrert = dokumenter.filter(
    (d) => (kategori === ALLE || d.kategori === kategori) && (delprosjekt === ALLE || (d.delprosjektId == null ? UTEN_DELPROSJEKT : String(d.delprosjektId)) === delprosjekt)
  );
  const sokeord = sok.trim().toLocaleLowerCase("nb-NO");
  const soker = sokeord !== "";
  const treffer = (tekst: string) => tekst.toLocaleLowerCase("nb-NO").includes(sokeord);
  const antallI = (mappe: string) => filtrert.filter((d) => d.mappe != null && erIEllerUnder(d.mappe, mappe)).length;

  // Med søk vises treff fra alle mapper. Med filter skjules mapper uten treff.
  const synligeMapper = mapper
    .filter((m) => (soker ? treffer(mappenavn(m)) : overmappe(m) === sti))
    .map((m) => ({ sti: m, antall: antallI(m) }))
    .filter((m) => antallFilter === 0 || m.antall > 0)
    .sort((a, b) => sammenlign(mappenavn(a.sti), mappenavn(b.sti)));
  const synligeFiler = sorter(filtrert.filter((d) => (soker ? treffer(d.navn) : (d.mappe ?? "") === sti)), sortering);

  // ---------- Endringer ----------

  async function utfor(nokkel: string, arbeid: () => Promise<Resultat>): Promise<Resultat> {
    setOpptatt(nokkel);
    setFeil("");
    try {
      const resultat = await arbeid();
      if (resultat.ok) router.refresh();
      return resultat;
    } catch {
      return { ok: false, feilmelding: "Noe gikk galt. Prøv igjen." };
    } finally {
      setOpptatt(null);
    }
  }

  const nokkelFor = (e: Element) => (e.type === "fil" ? `f${e.dok.id}` : `m${e.sti}`);
  const flytt = (e: Element, mal: string) =>
    utfor(nokkelFor(e), () => (e.type === "fil" ? flyttDokumentAction(e.dok.id, mal) : flyttMappeAction(eiendomId, e.sti, mal)));

  async function slettFil(id: number): Promise<Resultat> {
    const res = await fetch(`/api/dokumenter/${id}`, { method: "DELETE" });
    if (res.ok) return { ok: true };
    const svar = await res.json().catch(() => null);
    return { ok: false, feilmelding: svar?.error ?? "Noe gikk galt. Prøv igjen." };
  }

  async function slett(e: Element) {
    // Alt i mappen slettes, også det et filter skjuler, så tallet må gjelde alt.
    const filer = e.type === "fil" ? [e.dok] : dokumenter.filter((d) => d.mappe != null && erIEllerUnder(d.mappe, e.sti));
    const sporsmal =
      e.type === "fil" ? `Slette «${e.dok.navn}»?` : `Slette mappen «${mappenavn(e.sti)}»${filer.length > 0 ? ` med ${flertall(filer.length, "fil", "filer")}` : ""}? Dette kan ikke angres.`;
    if (!window.confirm(sporsmal)) return;
    const resultat = await utfor(nokkelFor(e), async () => {
      for (const fil of filer) {
        const svar = await slettFil(fil.id);
        if (!svar.ok) return svar;
      }
      return e.type === "mappe" ? slettTomMappeAction(eiendomId, e.sti) : { ok: true };
    });
    if (!resultat.ok) {
      setFeil(resultat.feilmelding);
      router.refresh();
    }
  }

  // ---------- Dra og slipp ----------

  function slippFiler(data: DataTransfer, mal: string) {
    setFilerOver(false);
    setOver(null);
    if (laster) return setFeil("Vent til opplastingen som pågår er ferdig.");
    setFeil("");
    void fraSlipp(data)
      .then((filer) => lastOpp(filer, mal))
      .catch(() => setFeil("Kunne ikke lese filene. Prøv igjen."));
  }

  // Filer kan slippes hvor som helst på siden. Utenfor en mappe havner de i mappen som er åpen.
  const vedSlippPaaSiden = useEffectEvent((e: DragEvent) => {
    // En mappe eller dialog kan ha tatt imot alt.
    if (!harFiler(e) || e.defaultPrevented) return;
    e.preventDefault();
    if (!dialog) slippFiler(e.dataTransfer!, soker ? "" : sti);
  });
  const vedDraOverSiden = useEffectEvent((e: DragEvent) => {
    if (!harFiler(e)) return;
    e.preventDefault();
    if (!dialog) setFilerOver(true);
  });
  useEffect(() => {
    const ut = (e: DragEvent) => {
      if (e.relatedTarget == null) setFilerOver(false);
    };
    const draOver = (e: DragEvent) => vedDraOverSiden(e);
    const slipp = (e: DragEvent) => vedSlippPaaSiden(e);
    window.addEventListener("dragover", draOver);
    window.addEventListener("dragleave", ut);
    window.addEventListener("drop", slipp);
    return () => {
      window.removeEventListener("dragover", draOver);
      window.removeEventListener("dragleave", ut);
      window.removeEventListener("drop", slipp);
    };
  }, []);

  // Gjør et element til et sted å slippe filer fra maskinen, eller filer og mapper fra siden.
  const slippmal = (mal: string): Dra => ({
    onDragOver: (e) => {
      const flyttes = drar != null && kanFlyttes(drar, mal);
      if (!flyttes && !harFiler(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = flyttes ? "move" : "copy";
      setOver(mal);
    },
    onDragLeave: (e) => {
      if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(null);
    },
    onDrop: (e) => {
      if (drar != null) {
        if (!kanFlyttes(drar, mal)) return;
        e.preventDefault();
        const element = drar;
        setDrar(null);
        setOver(null);
        void flytt(element, mal).then((r) => !r.ok && setFeil(r.feilmelding));
      } else if (harFiler(e)) {
        e.preventDefault();
        slippFiler(e.dataTransfer, mal);
      }
    },
  });
  const drabar = (element: Element): Dra => ({
    onDragStart: (e) => {
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", element.type === "fil" ? element.dok.navn : mappenavn(element.sti));
      setDrar(element);
    },
    onDragEnd: () => {
      setDrar(null);
      setOver(null);
    },
  });

  // ---------- Visning ----------

  function apneMappe(mappe: string) {
    setSti(mappe);
    setSok("");
    setFeil("");
  }

  const mappeliste = synligeMapper.map((m) => {
    const element: Element = { type: "mappe", sti: m.sti };
    return (
      <Mappe
        key={m.sti} sti={m.sti} antall={m.antall} visSti={soker} rutenett={rutenett}
        over={over === m.sti} opptatt={opptatt === nokkelFor(element)} dra={{ ...drabar(element), ...slippmal(m.sti) }}
        onApne={() => apneMappe(m.sti)} onFlytt={() => setDialog({ type: "flytt", element })} onSlett={() => void slett(element)}
      />
    );
  });
  const filliste = synligeFiler.map((dok) => {
    const element: Element = { type: "fil", dok };
    return (
      <Fil
        key={dok.id} dok={dok} rutenett={rutenett} visMappe={soker} opptatt={opptatt === nokkelFor(element)} dra={drabar(element)}
        onFlytt={() => setDialog({ type: "flytt", element })} onEndre={() => setDialog({ type: "endre", dok })} onSlett={() => void slett(element)}
      />
    );
  });

  const kolonne = (navn: Sortering["felt"], tekst: string, hoyre = false) => {
    const valgt = sortering.felt === navn;
    const Pil = sortering.synkende ? ArrowDown : ArrowUp;
    return (
      <button
        type="button"
        aria-pressed={valgt}
        aria-label={`Sorter på ${tekst.toLowerCase()}${valgt ? (sortering.synkende ? ", synkende" : ", stigende") : ""}`}
        // Nyeste og største først er det man oftest leter etter.
        onClick={() => setSortering(valgt ? { felt: navn, synkende: !sortering.synkende } : { felt: navn, synkende: navn !== "navn" })}
        className={`inline-flex items-center gap-1 py-1 text-xs whitespace-nowrap hover:text-[var(--foreground)] ${hoyre ? "sm:justify-end" : ""} ${valgt ? "font-semibold text-[var(--foreground)]" : "text-[var(--muted)]"}`}
      >
        {tekst}
        {valgt && <Pil className="w-3.5 h-3.5" aria-hidden />}
      </button>
    );
  };
  const visningsknapp = (valgt: boolean) => `p-2 ${valgt ? "bg-[var(--primary)] text-white" : "text-[var(--muted)] hover:text-[var(--foreground)]"}`;
  const slippested = over ?? (soker ? "" : sti);
  const tomt = mappeliste.length === 0 && filliste.length === 0;

  return (
    <div className={`space-y-4 rounded-lg min-h-72 transition-shadow ${filerOver ? "ring-2 ring-[var(--primary-text)] ring-offset-8 ring-offset-[var(--card)]" : ""}`}>
      <div className="flex items-center justify-between gap-3">
        <nav aria-label="Mappe" className="min-w-0 flex flex-wrap items-center gap-1">
          {["", ...(sti === "" ? [] : medOvermapper(sti))].map((m) => (
            <span key={m} className="flex items-center gap-1 min-w-0">
              {m !== "" && <ChevronRight className="w-4 h-4 shrink-0 text-[var(--muted)]" aria-hidden />}
              <button
                type="button"
                {...slippmal(m)}
                aria-current={m === sti ? "page" : undefined}
                onClick={() => apneMappe(m)}
                className={`px-1.5 py-1 -mx-0.5 rounded-md text-left break-words min-w-0 ${m === sti ? "font-semibold text-[var(--foreground)]" : "text-[var(--primary-text)] hover:underline"} ${over === m ? "bg-blue-100 dark:bg-blue-400/20 ring-2 ring-[var(--primary-text)]" : ""}`}
              >
                {m === "" ? "Dokumenter" : mappenavn(m)}
              </button>
            </span>
          ))}
        </nav>
        <Meny
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md text-sm font-semibold bg-[var(--primary)] text-white hover:bg-[var(--primary-light)] transition-colors"
          innhold={<><Plus className="w-4 h-4" aria-hidden /> Ny</>}
          valg={[
            { tekst: "Ny mappe", ikon: <FolderPlus className="w-4 h-4" aria-hidden />, velg: () => setDialog({ type: "nyMappe" }) },
            { tekst: "Last opp filer", ikon: <FileUp className="w-4 h-4" aria-hidden />, velg: () => filvelger.current?.click() },
            { tekst: "Last opp mappe", ikon: <FolderUp className="w-4 h-4" aria-hidden />, velg: () => mappevelger.current?.click() },
          ]}
        />
      </div>

      <div className="flex items-center gap-2">
        <input type="search" aria-label="Søk i alle mapper" value={sok} onChange={(e) => setSok(e.target.value)} placeholder="Søk i alle mapper" className={`${felt} flex-1 min-w-0`} />
        <button
          type="button"
          aria-expanded={visFilter}
          aria-label={antallFilter > 0 ? `Filter, ${antallFilter} valgt` : "Filter"}
          onClick={() => setVisFilter(!visFilter)}
          className={`inline-flex items-center gap-2 px-3 py-2 rounded-md border text-sm ${antallFilter > 0 ? "border-[var(--primary-text)] text-[var(--primary-text)] font-semibold" : "border-[var(--border)] text-[var(--foreground)]"}`}
        >
          <SlidersHorizontal className="w-4 h-4" aria-hidden />
          <span className="hidden sm:inline">Filter</span>
          {antallFilter > 0 && <span>{antallFilter}</span>}
        </button>
        <div role="group" aria-label="Visning" className="flex rounded-md border border-[var(--border)] overflow-hidden shrink-0">
          <button type="button" aria-label="Rutenett" title="Rutenett" aria-pressed={rutenett} onClick={() => velgVisning("rutenett")} className={visningsknapp(rutenett)}>
            <LayoutGrid className="w-5 h-5" aria-hidden />
          </button>
          <button type="button" aria-label="Liste" title="Liste" aria-pressed={!rutenett} onClick={() => velgVisning("liste")} className={visningsknapp(!rutenett)}>
            <List className="w-5 h-5" aria-hidden />
          </button>
        </div>
      </div>

      {visFilter && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <select aria-label="Filtrer på kategori" value={kategori} onChange={(e) => setKategori(e.target.value)} className={felt}>
            <option value={ALLE}>Alle kategorier</option>
            {DOKUMENT_KATEGORIER.map((k) => <option key={k} value={k}>{KATEGORI_LABELS[k]}</option>)}
          </select>
          <select aria-label="Filtrer på delprosjekt" value={delprosjekt} onChange={(e) => setDelprosjekt(e.target.value)} className={felt}>
            <option value={ALLE}>Alle delprosjekter</option>
            <option value={UTEN_DELPROSJEKT}>Ingen (eiendom)</option>
            {delprosjekter.map((d) => <option key={d.id} value={d.id}>{d.navn}</option>)}
          </select>
        </div>
      )}

      {feil && <p role="alert" className="text-red-600 dark:text-red-400 text-sm">{feil}</p>}

      {tomt ? (
        <p className="py-12 text-center text-sm text-[var(--muted)]">
          {soker ? "Ingen filer eller mapper passer med søket." : antallFilter > 0 ? "Ingen dokumenter her passer med filteret." : sti !== "" ? "Mappen er tom. Dra filer hit, eller velg «Ny»." : "Ingen dokumenter ennå. Dra filer hit, eller velg «Ny»."}
        </p>
      ) : (
        <>
          <div className={`flex gap-4 ${rutenett ? "" : `${KOLONNER} px-2 border-b border-[var(--border)]`}`}>
            <span>{kolonne("navn", "Navn")}</span>
            {kolonne("dato", "Dato")}
            {kolonne("storrelse", "Størrelse", !rutenett)}
          </div>
          {rutenett ? (
            <div className="space-y-4">
              {mappeliste.length > 0 && <ul aria-label="Mapper" className="grid grid-cols-1 min-[420px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 gap-3">{mappeliste}</ul>}
              {filliste.length > 0 && <ul aria-label="Filer" className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">{filliste}</ul>}
            </div>
          ) : (
            <ul aria-label="Mapper og filer">{mappeliste}{filliste}</ul>
          )}
        </>
      )}

      <input ref={filvelger} type="file" multiple aria-label="Velg filer" tabIndex={-1} className="hidden"
        onChange={(e) => {
          const filer = fraFilvelger(e.target.files);
          e.target.value = "";
          if (laster) setFeil("Vent til opplastingen som pågår er ferdig.");
          else void lastOpp(filer, soker ? "" : sti);
        }}
      />
      <input ref={mappevelger} type="file" multiple aria-label="Velg mappe" tabIndex={-1} className="hidden"
        // Ikke en del av Reacts typer, men støttet i alle vanlige nettlesere.
        {...({ webkitdirectory: "" } as Record<string, string>)}
        onChange={(e) => {
          const filer = fraFilvelger(e.target.files);
          e.target.value = "";
          if (laster) setFeil("Vent til opplastingen som pågår er ferdig.");
          else void lastOpp(filer, soker ? "" : sti);
        }}
      />

      {filerOver && (
        <p className="fixed z-50 bottom-8 left-1/2 -translate-x-1/2 px-5 py-3 rounded-full shadow-lg bg-[var(--primary)] text-white text-sm font-semibold pointer-events-none whitespace-nowrap max-w-[90vw] truncate">
          Slipp for å laste opp i {slippested === "" ? "Dokumenter" : mappenavn(slippested)}
        </p>
      )}

      {/* Til venstre, siden tilbakemeldingsboblen står nede til høyre. */}
      {fremdrift && (
        <div role="status" className="fixed z-40 bottom-4 left-4 w-[min(20rem,calc(100vw-6rem))] p-4 space-y-2 rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-lg">
          <div className="flex items-start justify-between gap-2">
            <p className="min-w-0 text-sm text-[var(--foreground)] break-words">
              {laster
                ? `Laster opp ${Math.min(fremdrift.ferdig + 1, fremdrift.totalt)} av ${fremdrift.totalt}: ${fremdrift.naa}`
                : `${flertall(fremdrift.totalt - fremdrift.feil.length, "fil", "filer")} lastet opp${fremdrift.feil.length > 0 ? `, ${fremdrift.feil.length} feilet` : ""}.`}
            </p>
            {!laster && (
              <button type="button" aria-label="Lukk" onClick={lukk} className="p-1 -m-1 text-[var(--muted)] hover:text-[var(--foreground)]">
                <X className="w-4 h-4" aria-hidden />
              </button>
            )}
          </div>
          <div className="h-1.5 rounded-full bg-[var(--surface)] overflow-hidden" aria-hidden>
            <div className="h-full bg-[var(--primary)] transition-[width]" style={{ width: `${Math.round((fremdrift.ferdig / fremdrift.totalt) * 100)}%` }} />
          </div>
          {fremdrift.feil.length > 0 && (
            <ul className="max-h-32 overflow-y-auto text-xs text-red-600 dark:text-red-400 space-y-0.5">
              {fremdrift.feil.map((f, i) => <li key={i} className="break-words">{f.navn}: {f.grunn}</li>)}
            </ul>
          )}
        </div>
      )}

      {dialog?.type === "nyMappe" && (
        <NyMappeDialog sti={soker ? "" : sti} onLukk={() => setDialog(null)} onLagre={(navn) => utfor("ny", () => opprettMappeAction(eiendomId, [soker ? "" : sti, navn.replace(/[/\\]/g, " ")].filter(Boolean).join("/")))} />
      )}
      {dialog?.type === "flytt" && <FlyttDialog element={dialog.element} mapper={mapper} onLukk={() => setDialog(null)} onLagre={(mal) => flytt(dialog.element, mal)} />}
      {dialog?.type === "endre" && (
        <EndreDialog dok={dialog.dok} delprosjekter={delprosjekter} onLukk={() => setDialog(null)} onLagre={(input) => utfor(`f${dialog.dok.id}`, () => endreDokumentAction(dialog.dok.id, input))} />
      )}
    </div>
  );
}
