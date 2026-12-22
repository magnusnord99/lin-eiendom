"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { CalendarDays, Check, ChevronLeft, ChevronRight, ExternalLink, GripVertical, Link2, Pencil, Plus, Trash2, X } from "lucide-react";
import {
  delOppVarer,
  delVare,
  settSammenVare,
  tolkVare,
  validerNavn,
  validerVaretekst,
  MAKS_NAVN,
  MAKS_VARER_PER_GANG,
  UTEN_BUTIKK,
  type ButikkVisning,
  type Handleliste,
  type ListeVisning,
  type VareVisning,
} from "@/lib/handlelisteTekst";
import {
  angreSlettingAction,
  endreButikkAction,
  endreListeAction,
  endreVareAction,
  flyttTilDatoAction,
  leggTilVarerAction,
  nyButikkAction,
  nyListeAction,
  settKjoptAction,
  slettButikkAction,
  slettListeAction,
  slettVareAction,
  sorterVarerAction,
  type HandlelisteSvar,
} from "./actions";

// Hvor ofte en åpen liste ser etter endringer fra de andre.
const OPPDATERING_MS = 4000;
const ANGRE_MS = 6000;
// Butikken man sist valgte, husket på denne enheten.
const BUTIKK_NOKKEL = "handleliste-butikk";

const CHIP = "shrink-0 rounded-full border px-3 py-1.5 text-sm whitespace-nowrap transition-colors";
const VALGT_BUTIKK = "inline-flex items-center gap-1 bg-emerald-600 border-emerald-600 text-white font-medium";
const ANNEN_BUTIKK = "bg-[var(--card)] border-[var(--border)] text-[var(--foreground)] hover:bg-[var(--surface)]";

type VareEndring = {
  tekst: string;
  listeId?: number | null;
  butikkId?: number | null;
};
type Gruppe = { nokkel: string; navn: string | null; varer: VareVisning[] };

// Varene i en liste delt opp per butikk, i den rekkefølgen den første varen i hver butikk står.
// Varer uten butikk står sist. Har ingen vare butikk, blir det én gruppe uten overskrift.
function delPaButikk(varer: VareVisning[]): Gruppe[] {
  if (!varer.some((v) => v.butikkId != null)) return [{ nokkel: "alle", navn: null, varer }];
  const grupper = new Map<string, Gruppe>();
  for (const v of varer) {
    const nokkel = v.butikkId == null ? "uten" : `b${v.butikkId}`;
    if (!grupper.has(nokkel)) grupper.set(nokkel, { nokkel, navn: v.butikk ?? UTEN_BUTIKK, varer: [] });
    grupper.get(nokkel)!.varer.push(v);
  }
  return [...grupper.values()].sort((a, b) => Number(a.nokkel === "uten") - Number(b.nokkel === "uten"));
}

const datoTekst = new Intl.DateTimeFormat("nb-NO", {
  timeZone: "UTC",
  weekday: "long",
  day: "numeric",
  month: "long",
});
const kortDato = new Intl.DateTimeFormat("nb-NO", {
  timeZone: "UTC",
  weekday: "short",
  day: "numeric",
  month: "short",
});

function somDato(iso: string) {
  return new Date(`${iso}T00:00:00.000Z`);
}

function flyttDag(iso: string, dager: number): string {
  const d = somDato(iso);
  d.setUTCDate(d.getUTCDate() + dager);
  return d.toISOString().slice(0, 10);
}

function storForbokstav(tekst: string) {
  return tekst.charAt(0).toUpperCase() + tekst.slice(1);
}

function dagnavn(dato: string, iDag: string): string {
  if (dato === iDag) return "I dag";
  if (dato === flyttDag(iDag, 1)) return "I morgen";
  if (dato === flyttDag(iDag, -1)) return "I går";
  return storForbokstav(datoTekst.format(somDato(dato)));
}

function lenkeTilDag(dato: string, iDag: string) {
  return dato === iDag ? "/admin/handleliste" : `/admin/handleliste?dato=${dato}`;
}

export default function HandlelistePanel({ start, iDag, startListe }: { start: Handleliste; iDag: string; startListe: number | null }) {
  const router = useRouter();
  const dato = start.dato;
  const [liste, setListe] = useState(start);
  const [ny, setNy] = useState("");
  // Lenkefeltet under «Legg til». null når det er skjult.
  const [lenke, setLenke] = useState<string | null>(null);
  const [feil, setFeil] = useState("");
  const [melding, setMelding] = useState("");
  const [redigerer, setRedigerer] = useState<number | null>(null);
  const [slettet, setSlettet] = useState<{ id: number; tekst: string } | null>(null);
  const [visTidligere, setVisTidligere] = useState(false);
  // Rekkefølgen mens en vare dras. null når ingen drar.
  const [draRekkefolge, setDraRekkefolge] = useState<number[] | null>(null);
  const [drarId, setDrarId] = useState<number | null>(null);
  const [valgtListe, setValgtListe] = useState<number | null>(startListe);
  const [valgtButikk, setValgtButikk] = useState<number | null>(null);
  const [nyButikk, setNyButikk] = useState<string | null>(null);
  const [redigererButikker, setRedigererButikker] = useState(false);
  const [listenavn, setListenavn] = useState<string | null>(null);

  const ventende = useRef(0);
  const endringer = useRef(0);
  const drar = useRef(false);
  const radRefs = useRef(new Map<number, HTMLLIElement>());
  const nyRef = useRef<HTMLInputElement>(null);
  const datoRef = useRef<HTMLInputElement>(null);
  const tempId = useRef(-1);

  // Hent andres endringer jevnlig. Et svar som ble bestilt før en egen endring ble ferdig,
  // kastes, så det ikke overskriver det brukeren nettopp gjorde.
  useEffect(() => {
    let avbrutt = false;
    let opptatt = false;
    async function hent() {
      if (opptatt || document.visibilityState !== "visible" || ventende.current > 0 || drar.current) return;
      opptatt = true;
      const forEndring = endringer.current;
      try {
        const svar = await fetch(`/api/handleliste?dato=${dato}`, {
          cache: "no-store",
        });
        if (!svar.ok || avbrutt) return;
        const data: Handleliste = await svar.json();
        if (!avbrutt && forEndring === endringer.current && ventende.current === 0 && !drar.current) setListe(data);
      } catch {
        // Nettet kan falle ut. Neste runde prøver igjen.
      } finally {
        opptatt = false;
      }
    }
    const timer = setInterval(hent, OPPDATERING_MS);
    document.addEventListener("visibilitychange", hent);
    return () => {
      avbrutt = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", hent);
    };
  }, [dato]);

  useEffect(() => {
    const lagret = Number(window.localStorage.getItem(BUTIKK_NOKKEL));
    // Leses etter første tegning, så tjener og nettleser viser det samme først.
    if (Number.isInteger(lagret) && lagret > 0) setValgtButikk(lagret);
  }, []);

  useEffect(() => {
    if (!feil) return;
    const t = setTimeout(() => setFeil(""), 6000);
    return () => clearTimeout(t);
  }, [feil]);

  useEffect(() => {
    if (!melding) return;
    const t = setTimeout(() => setMelding(""), 3000);
    return () => clearTimeout(t);
  }, [melding]);

  useEffect(() => {
    if (!slettet) return;
    const t = setTimeout(() => setSlettet(null), ANGRE_MS);
    return () => clearTimeout(t);
  }, [slettet]);

  // Viser endringen med en gang og bruker tjenerens liste når svaret kommer. Står flere
  // endringer i kø, venter vi på den siste, så listen ikke hopper fram og tilbake.
  async function kjor(optimistisk: ((l: Handleliste) => Handleliste) | null, handling: () => Promise<HandlelisteSvar>): Promise<boolean> {
    ventende.current += 1;
    endringer.current += 1;
    if (optimistisk) setListe(optimistisk);
    try {
      const svar = await handling();
      if (svar.liste && ventende.current === 1) setListe(svar.liste);
      if (!svar.ok) setFeil(svar.feilmelding);
      return svar.ok;
    } catch {
      setFeil("Fikk ikke kontakt. Sjekk nettet og prøv igjen.");
      return false;
    } finally {
      ventende.current -= 1;
      endringer.current += 1;
    }
  }

  // Som `kjor`, men gir svaret tilbake, for handlinger som lager noe nytt.
  async function kjorMedSvar(handling: () => Promise<HandlelisteSvar>): Promise<HandlelisteSvar | null> {
    let svar: HandlelisteSvar | null = null;
    await kjor(null, async () => (svar = await handling()));
    return svar;
  }

  const medVare =
    (id: number, endre: (v: VareVisning) => VareVisning | null) =>
    (l: Handleliste): Handleliste => ({
      ...l,
      varer: l.varer.map((v) => (v.id === id ? endre(v) : v)).filter((v): v is VareVisning => v !== null),
      tidligere: l.tidligere.map((v) => (v.id === id ? endre(v) : v)).filter((v): v is VareVisning => v !== null),
    });

  // Lista som vises. Er den valgte borte (slettet av noen andre), vises den første.
  const aktiv: ListeVisning = liste.lister.find((l) => l.id === valgtListe) ?? liste.lister[0];
  const iAktiv = (v: VareVisning) => v.listeId === aktiv.id;
  const butikk = liste.butikker.find((b) => b.id === valgtButikk) ?? null;

  function velgListe(id: number | null) {
    setValgtListe(id);
    setListenavn(null);
    const sok = new URLSearchParams(window.location.search);
    if (id == null || id === liste.lister[0].id) sok.delete("liste");
    else sok.set("liste", String(id));
    const q = sok.toString();
    window.history.replaceState(null, "", q ? `?${q}` : window.location.pathname);
  }

  function velgButikk(id: number | null) {
    setValgtButikk(id);
    if (id == null) window.localStorage.removeItem(BUTIKK_NOKKEL);
    else window.localStorage.setItem(BUTIKK_NOKKEL, String(id));
  }

  async function lagListe() {
    const svar = await kjorMedSvar(() => nyListeAction(dato));
    if (svar?.ok && svar.nyId) velgListe(svar.nyId);
  }

  async function lagreListenavn() {
    const navn = listenavn ?? "";
    if (aktiv.id == null) return setListenavn(null);
    const feilTekst = validerNavn(navn);
    if (feilTekst) return setFeil(feilTekst);
    setListenavn(null);
    if (navn.trim() === aktiv.navn) return;
    const id = aktiv.id;
    await kjor(
      (l) => ({
        ...l,
        lister: l.lister.map((x) => (x.id === id ? { ...x, navn: navn.trim() } : x)),
      }),
      () => endreListeAction(dato, id, navn),
    );
  }

  async function slettListe() {
    if (aktiv.id == null) return;
    const id = aktiv.id;
    setListenavn(null);
    const ok = await kjor(null, () => slettListeAction(dato, id));
    if (ok) velgListe(null);
  }

  async function lagButikk() {
    const navn = nyButikk ?? "";
    const feilTekst = validerNavn(navn);
    if (feilTekst) return setFeil(feilTekst);
    const svar = await kjorMedSvar(() => nyButikkAction(dato, navn));
    if (svar?.ok && svar.nyId) {
      setNyButikk(null);
      velgButikk(svar.nyId);
      nyRef.current?.focus();
    }
  }

  function endreButikk(b: ButikkVisning, navn: string) {
    if (navn.trim() === b.navn) return;
    const feilTekst = validerNavn(navn);
    if (feilTekst) return setFeil(feilTekst);
    const nytt = navn.trim();
    kjor(
      (l) => ({
        ...l,
        butikker: l.butikker.map((x) => (x.id === b.id ? { ...x, navn: nytt } : x)),
        varer: l.varer.map((v) => (v.butikkId === b.id ? { ...v, butikk: nytt } : v)),
      }),
      () => endreButikkAction(dato, b.id, navn),
    );
  }

  function slettButikk(b: ButikkVisning) {
    if (valgtButikk === b.id) velgButikk(null);
    kjor(
      (l) => ({
        ...l,
        butikker: l.butikker.filter((x) => x.id !== b.id),
        varer: l.varer.map((v) => (v.butikkId === b.id ? { ...v, butikkId: null, butikk: null } : v)),
      }),
      () => slettButikkAction(dato, b.id),
    );
  }

  async function leggTil(tekst: string) {
    const linjer = delOppVarer(tekst);
    if (linjer.length === 0) return;
    if (linjer.length > MAKS_VARER_PER_GANG) return setFeil(`Du kan legge til høyst ${MAKS_VARER_PER_GANG} varer om gangen.`);
    const lengdeFeil = linjer.map(validerVaretekst).find(Boolean);
    if (lengdeFeil) return setFeil(lengdeFeil);
    setNy("");
    const nye: VareVisning[] = linjer.map((t, i) => ({
      id: tempId.current--,
      dato,
      tekst: t,
      rekkefolge: Number.MAX_SAFE_INTEGER - linjer.length + i,
      kjopt: false,
      kjoptAv: null,
      lagtTilAv: null,
      listeId: aktiv.id,
      butikkId: butikk?.id ?? null,
      butikk: butikk?.navn ?? null,
    }));
    const ok = await kjor(
      (l) => ({ ...l, varer: [...l.varer, ...nye] }),
      () =>
        leggTilVarerAction(dato, tekst, {
          listeId: aktiv.id,
          butikkId: butikk?.id ?? null,
        }),
    );
    if (!ok) setNy((naa) => naa || tekst);
    else if (linjer.length > 1) setMelding(`La til ${linjer.length} varer.`);
  }

  function settKjopt(vare: VareVisning, kjopt: boolean) {
    kjor(
      medVare(vare.id, (v) => ({ ...v, kjopt, kjoptAv: kjopt ? "deg" : null })),
      () => settKjoptAction(dato, vare.id, kjopt),
    );
  }

  async function lagre(vare: VareVisning, endring: VareEndring) {
    setRedigerer(null);
    const valg: { listeId?: number | null; butikkId?: number | null } = {};
    if (endring.listeId !== undefined && endring.listeId !== vare.listeId) valg.listeId = endring.listeId;
    if (endring.butikkId !== undefined && endring.butikkId !== vare.butikkId) valg.butikkId = endring.butikkId;
    if (endring.tekst.trim() === vare.tekst && Object.keys(valg).length === 0) return;
    const feilTekst = validerVaretekst(endring.tekst);
    if (feilTekst) return setFeil(feilTekst);
    const nyButikkNavn = valg.butikkId !== undefined ? (liste.butikker.find((b) => b.id === valg.butikkId)?.navn ?? null) : vare.butikk;
    await kjor(
      medVare(vare.id, (v) => ({
        ...v,
        tekst: endring.tekst.trim(),
        ...valg,
        butikk: nyButikkNavn,
        rekkefolge: valg.listeId !== undefined ? Number.MAX_SAFE_INTEGER : v.rekkefolge,
      })),
      () => endreVareAction(dato, vare.id, endring.tekst, valg),
    );
    if (valg.listeId !== undefined) setMelding(`Flyttet til ${liste.lister.find((l) => l.id === valg.listeId)?.navn ?? "lista"}.`);
  }

  async function slett(vare: VareVisning) {
    setRedigerer(null);
    const ok = await kjor(
      medVare(vare.id, () => null),
      () => slettVareAction(dato, vare.id),
    );
    if (ok) setSlettet({ id: vare.id, tekst: vare.tekst });
  }

  function angre() {
    if (!slettet) return;
    const id = slettet.id;
    setSlettet(null);
    kjor(null, () => angreSlettingAction(dato, id));
  }

  function flyttHit(ider: number[]) {
    const valgt = new Set(ider);
    kjor(
      (l) => ({
        ...l,
        varer: [
          ...l.varer,
          ...l.tidligere
            .filter((v) => valgt.has(v.id))
            .map((v, i) => ({
              ...v,
              dato,
              listeId: aktiv.id,
              rekkefolge: Number.MAX_SAFE_INTEGER - ider.length + i,
            })),
        ],
        tidligere: l.tidligere.filter((v) => !valgt.has(v.id)),
      }),
      () => flyttTilDatoAction(dato, ider, aktiv.id),
    ).then((ok) => ok && setMelding(ider.length === 1 ? "Flyttet til i dag." : `Flyttet ${ider.length} varer til i dag.`));
  }

  const iLista = liste.varer.filter(iAktiv);
  const ikkeKjopt = iLista.filter((v) => !v.kjopt);
  const kjopte = iLista.filter((v) => v.kjopt);
  const grupper = delPaButikk(ikkeKjopt);
  // Mens en vare dras, vises gruppen dens i dra-rekkefølgen.
  const vistGruppe = (g: Gruppe) =>
    draRekkefolge && drarId != null && g.varer.some((v) => v.id === drarId)
      ? draRekkefolge.map((id) => g.varer.find((v) => v.id === id)).filter((v): v is VareVisning => v != null)
      : g.varer;
  const gruppeMed = (id: number) => grupper.find((g) => g.varer.some((v) => v.id === id));
  // Hele lista i ny rekkefølge når én gruppe har fått ny rekkefølge.
  const medGruppe = (g: Gruppe, ider: number[]) => grupper.flatMap((x) => (x.nokkel === g.nokkel ? ider : x.varer.map((v) => v.id)));

  function lagreRekkefolge(ider: number[]) {
    const plass = new Map(ider.map((id, i) => [id, i]));
    const alleIder = [...ider, ...kjopte.map((v) => v.id)].filter((id) => id > 0);
    kjor(
      (l) => ({
        ...l,
        varer: [...l.varer].sort((a, b) => (plass.get(a.id) ?? 1e9) - (plass.get(b.id) ?? 1e9)),
      }),
      () => sorterVarerAction(dato, alleIder),
    );
  }

  // Dra i håndtaket. Varen bytter plass når pekeren passerer midten av en annen vare.
  function startDra(e: ReactPointerEvent<HTMLButtonElement>, id: number) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drar.current = true;
    setDrarId(id);
    setDraRekkefolge(gruppeMed(id)?.varer.map((v) => v.id) ?? null);
  }

  function underDra(e: ReactPointerEvent<HTMLButtonElement>) {
    if (drarId == null || !draRekkefolge) return;
    const y = e.clientY;
    const fra = draRekkefolge.indexOf(drarId);
    let til = fra;
    draRekkefolge.forEach((id, i) => {
      if (id === drarId) return;
      const rad = radRefs.current.get(id)?.getBoundingClientRect();
      if (!rad) return;
      const midt = rad.top + rad.height / 2;
      if (i < fra && y < midt) til = Math.min(til, i);
      if (i > fra && y > midt) til = Math.max(til, i);
    });
    if (til !== fra) {
      const neste = [...draRekkefolge];
      neste.splice(fra, 1);
      neste.splice(til, 0, drarId);
      setDraRekkefolge(neste);
    }
  }

  function sluttDra() {
    const g = drarId != null ? gruppeMed(drarId) : undefined;
    if (g && draRekkefolge && draRekkefolge.join() !== g.varer.map((v) => v.id).join()) lagreRekkefolge(medGruppe(g, draRekkefolge));
    drar.current = false;
    setDrarId(null);
    setDraRekkefolge(null);
  }

  function flyttMedTast(e: KeyboardEvent<HTMLButtonElement>, id: number) {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    const g = gruppeMed(id);
    if (!g) return;
    const ider = g.varer.map((v) => v.id);
    const fra = ider.indexOf(id);
    const til = e.key === "ArrowUp" ? fra - 1 : fra + 1;
    if (til < 0 || til >= ider.length) return;
    ider.splice(fra, 1);
    ider.splice(til, 0, id);
    lagreRekkefolge(medGruppe(g, ider));
    requestAnimationFrame(() => radRefs.current.get(id)?.querySelector<HTMLButtonElement>("[data-handtak]")?.focus());
  }

  function velgDato(verdi: string) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(verdi)) router.push(lenkeTilDag(verdi, iDag));
  }

  const navigasjon = "p-2 rounded-lg text-[var(--muted)] hover:bg-[var(--surface)] hover:text-[var(--foreground)] transition-colors";

  return (
    <div className="pb-24">
      {/* Velg dag */}
      <div className="flex items-center gap-1 mb-4">
        <Link href={lenkeTilDag(flyttDag(dato, -1), iDag)} className={navigasjon} aria-label="Forrige dag">
          <ChevronLeft size={22} />
        </Link>
        <div className="flex-1 min-w-0 text-center">
          <div className="font-semibold text-lg text-[var(--foreground)] leading-tight">{dagnavn(dato, iDag)}</div>
          {dagnavn(dato, iDag) !== storForbokstav(datoTekst.format(somDato(dato))) ? (
            <div className="text-sm text-[var(--muted)]">{storForbokstav(datoTekst.format(somDato(dato)))}</div>
          ) : (
            <Link href="/admin/handleliste" className="text-sm text-[var(--primary-text)] hover:underline">
              Gå til i dag
            </Link>
          )}
        </div>
        <Link href={lenkeTilDag(flyttDag(dato, 1), iDag)} className={navigasjon} aria-label="Neste dag">
          <ChevronRight size={22} />
        </Link>
        <div className="relative">
          <button
            type="button"
            className={navigasjon}
            aria-label="Velg dato"
            onClick={() => {
              const felt = datoRef.current;
              if (!felt) return;
              try {
                felt.showPicker();
              } catch {
                felt.focus();
              }
            }}
          >
            <CalendarDays size={20} />
          </button>
          <input
            ref={datoRef}
            type="date"
            value={dato}
            onChange={(e) => velgDato(e.target.value)}
            tabIndex={-1}
            aria-hidden="true"
            className="absolute inset-0 w-full h-full opacity-0 pointer-events-none"
          />
        </div>
      </div>

      {/* Listene på dagen */}
      <div className="flex items-center gap-2 mb-3 overflow-x-auto -mx-1 px-1 pb-1" role="tablist" aria-label="Lister">
        {liste.lister.map((l) => {
          const valgt = l.id === aktiv.id;
          const igjen = liste.varer.filter((v) => v.listeId === l.id && !v.kjopt).length;
          return (
            <button
              key={l.id ?? "forste"}
              type="button"
              role="tab"
              aria-selected={valgt}
              onClick={() => (valgt && l.id != null ? setListenavn(l.navn) : velgListe(l.id))}
              title={valgt && l.id != null ? "Trykk for å gi nytt navn" : undefined}
              className={`${CHIP} inline-flex items-center gap-1.5 ${
                valgt
                  ? "bg-[var(--primary)] border-[var(--primary)] text-white"
                  : "bg-[var(--card)] border-[var(--border)] text-[var(--foreground)] hover:bg-[var(--surface)]"
              }`}
            >
              {l.navn}
              {igjen > 0 && <span className={`text-xs tabular-nums ${valgt ? "text-white/80" : "text-[var(--muted)]"}`}>{igjen}</span>}
              {valgt && l.id != null && <Pencil size={13} aria-hidden="true" className="opacity-80" />}
            </button>
          );
        })}
        <button
          type="button"
          onClick={lagListe}
          className={`${CHIP} inline-flex items-center gap-1 border-dashed border-[var(--border)] text-[var(--muted)] hover:text-[var(--foreground)] hover:bg-[var(--surface)]`}
        >
          <Plus size={15} aria-hidden="true" /> Ny liste
        </button>
      </div>

      {/* Nytt navn på lista */}
      {listenavn != null && aktiv.id != null && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            lagreListenavn();
          }}
          className="flex flex-wrap items-center gap-2 mb-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2"
        >
          <label htmlFor="listenavn" className="sr-only">
            Navn på lista
          </label>
          <input
            id="listenavn"
            autoFocus
            onFocus={(e) => e.currentTarget.select()}
            value={listenavn}
            onChange={(e) => setListenavn(e.target.value)}
            onKeyDown={(e) => e.key === "Escape" && setListenavn(null)}
            maxLength={MAKS_NAVN}
            className="flex-1 min-w-[10rem] rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-base text-[var(--foreground)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
          />
          <button type="submit" className="rounded-lg bg-[var(--primary)] text-white px-3 py-2 text-sm font-medium hover:bg-[var(--primary-light)]">
            Lagre
          </button>
          <button type="button" onClick={() => setListenavn(null)} className="rounded-lg px-3 py-2 text-sm text-[var(--muted)] hover:bg-[var(--card)]">
            Avbryt
          </button>
          {liste.lister.length > 1 &&
            (iLista.length === 0 ? (
              <button type="button" onClick={slettListe} className="rounded-lg px-3 py-2 text-sm text-red-600 hover:bg-red-50 dark:hover:bg-red-500/10">
                Slett lista
              </button>
            ) : (
              <span className="text-xs text-[var(--muted)]">Lista kan slettes når den er tom.</span>
            ))}
        </form>
      )}

      {/* Butikk for nye varer */}
      <div className="flex flex-wrap items-center gap-1.5 mb-2" role="group" aria-label="Butikk for nye varer">
        <button type="button" aria-pressed={butikk == null} onClick={() => velgButikk(null)} className={`${CHIP} ${butikk == null ? VALGT_BUTIKK : ANNEN_BUTIKK}`}>
          {butikk == null && <Check size={14} strokeWidth={3} aria-hidden="true" />}
          Ingen butikk
        </button>
        {liste.butikker.map((b) => (
          <button
            key={b.id}
            type="button"
            aria-pressed={butikk?.id === b.id}
            onClick={() => velgButikk(b.id)}
            className={`${CHIP} ${butikk?.id === b.id ? VALGT_BUTIKK : ANNEN_BUTIKK}`}
          >
            {butikk?.id === b.id && <Check size={14} strokeWidth={3} aria-hidden="true" />}
            {b.navn}
          </button>
        ))}
        {nyButikk == null ? (
          <button
            type="button"
            onClick={() => setNyButikk("")}
            className={`${CHIP} inline-flex items-center gap-1 border-dashed border-[var(--border)] text-[var(--muted)] hover:text-[var(--foreground)] hover:bg-[var(--surface)]`}
          >
            <Plus size={15} aria-hidden="true" /> Ny butikk
          </button>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              lagButikk();
            }}
            className="flex items-center gap-1"
          >
            <label htmlFor="ny-butikk" className="sr-only">
              Navn på butikken
            </label>
            <input
              id="ny-butikk"
              autoFocus
              autoCapitalize="words"
              value={nyButikk}
              onChange={(e) => setNyButikk(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && setNyButikk(null)}
              placeholder="F.eks. Byggern"
              maxLength={MAKS_NAVN}
              className="w-40 rounded-full border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-base sm:text-sm text-[var(--foreground)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
            <button type="submit" aria-label="Lagre butikken" className="p-1.5 rounded-full bg-[var(--primary)] text-white hover:bg-[var(--primary-light)]">
              <Check size={16} />
            </button>
            <button type="button" aria-label="Avbryt" onClick={() => setNyButikk(null)} className="p-1.5 rounded-full text-[var(--muted)] hover:bg-[var(--surface)]">
              <X size={16} />
            </button>
          </form>
        )}
        {liste.butikker.length > 0 && (
          <button
            type="button"
            aria-pressed={redigererButikker}
            onClick={() => setRedigererButikker((r) => !r)}
            className="ml-auto text-sm text-[var(--primary-text)] hover:underline px-1"
          >
            {redigererButikker ? "Ferdig" : "Endre butikker"}
          </button>
        )}
      </div>

      {redigererButikker && (
        <ul className="mb-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] divide-y divide-[var(--border)]" aria-label="Butikker">
          {liste.butikker.map((b) => (
            <li key={`${b.id}-${b.navn}`} className="flex items-center gap-2 px-2 py-1.5">
              <label htmlFor={`butikk-${b.id}`} className="sr-only">
                Navn på {b.navn}
              </label>
              <input
                id={`butikk-${b.id}`}
                defaultValue={b.navn}
                autoCapitalize="words"
                onFocus={(e) => e.currentTarget.select()}
                maxLength={MAKS_NAVN}
                onBlur={(e) => endreButikk(b, e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                className="flex-1 min-w-0 rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-base sm:text-sm text-[var(--foreground)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
              <button
                type="button"
                onClick={() => slettButikk(b)}
                aria-label={`Slett ${b.navn}`}
                title="Varene blir stående, uten butikk"
                className="shrink-0 p-2 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-500/10"
              >
                <Trash2 size={16} />
              </button>
            </li>
          ))}
          <li className="px-3 py-1.5 text-xs text-[var(--muted)]">Sletter du en butikk, blir varene stående uten butikk.</li>
        </ul>
      )}

      {/* Legg til */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (lenke?.trim()) {
            const svar = settSammenVare(ny, lenke);
            if ("feil" in svar) return setFeil(svar.feil);
            setLenke(null);
            leggTil(svar.tekst);
          } else {
            leggTil(ny);
          }
          nyRef.current?.focus();
        }}
        className="mb-2"
      >
        <div className="flex gap-2">
        <label htmlFor="ny-vare" className="sr-only">
          Ny vare
        </label>
        <input
          id="ny-vare"
          ref={nyRef}
          value={ny}
          onChange={(e) => setNy(e.target.value)}
          onPaste={(e) => {
            const tekst = e.clipboardData.getData("text");
            if (/\r?\n/.test(tekst.trim())) {
              e.preventDefault();
              leggTil(tekst);
            }
          }}
          placeholder={lenke !== null ? "Tittel, f.eks. Gipsplate 12,5 mm" : butikk ? `Legg til vare fra ${butikk.navn}` : "Legg til vare eller lim inn lenke"}
          autoComplete="off"
          enterKeyHint="enter"
          maxLength={2000}
          className="flex-1 min-w-0 rounded-xl border border-[var(--border)] bg-[var(--card)] px-4 py-3 text-base text-[var(--foreground)] placeholder:text-[var(--muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
        />
        <button
          type="button"
          onClick={() => {
            if (lenke === null) {
              setLenke("");
              setTimeout(() => document.getElementById("ny-lenke")?.focus(), 0);
            } else {
              setLenke(null);
              nyRef.current?.focus();
            }
          }}
          aria-label={lenke === null ? "Legg ved lenke" : "Fjern lenke"}
          aria-expanded={lenke !== null}
          aria-controls="ny-lenke"
          title={lenke === null ? "Legg ved lenke" : "Fjern lenke"}
          className={`shrink-0 rounded-xl border px-3 transition-colors ${
            lenke !== null
              ? "border-[var(--accent)] bg-[var(--surface)] text-[var(--primary-text)]"
              : "border-[var(--border)] bg-[var(--card)] text-[var(--muted)] hover:text-[var(--foreground)]"
          }`}
        >
          <Link2 size={20} />
        </button>
        <button
          type="submit"
          disabled={!ny.trim() && !lenke?.trim()}
          aria-label="Legg til"
          className="shrink-0 rounded-xl bg-[var(--primary)] text-white px-4 disabled:opacity-40 hover:bg-[var(--primary-light)] transition-colors"
        >
          <Plus size={22} />
        </button>
        </div>
        {lenke !== null && (
          <div className="mt-2">
            <label htmlFor="ny-lenke" className="sr-only">
              Lenke
            </label>
            <input
              id="ny-lenke"
              inputMode="url"
              value={lenke}
              onChange={(e) => setLenke(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setLenke(null);
                  nyRef.current?.focus();
                }
              }}
              placeholder="Lenke, f.eks. https://www.byggmakker.no/…"
              autoComplete="off"
              enterKeyHint="enter"
              maxLength={2000}
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--card)] px-4 py-3 text-base text-[var(--foreground)] placeholder:text-[var(--muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
          </div>
        )}
      </form>
      <div className="min-h-6 mb-2 text-sm" aria-live="polite">
        {feil ? <p className="text-red-600 dark:text-red-400">{feil}</p> : melding ? <p className="text-[var(--muted)]">{melding}</p> : null}
      </div>

      {/* Glemt tidligere */}
      {liste.tidligere.length > 0 && (
        <section className="mb-5 rounded-xl border border-amber-300/70 bg-amber-50 dark:bg-amber-500/10 dark:border-amber-400/30">
          <div className="flex flex-wrap items-center gap-2 px-4 py-3">
            <button
              type="button"
              onClick={() => setVisTidligere((v) => !v)}
              aria-expanded={visTidligere}
              className="flex-1 min-w-[12rem] text-left text-sm text-amber-900 dark:text-amber-200"
            >
              <span className="font-semibold">{liste.tidligere.length === 1 ? "1 vare" : `${liste.tidligere.length} varer`} ble ikke kjøpt tidligere</span>{" "}
              <span className="underline">{visTidligere ? "Skjul" : "Vis"}</span>
            </button>
            <button
              type="button"
              onClick={() => flyttHit(liste.tidligere.map((v) => v.id))}
              className="rounded-lg bg-amber-600 text-white text-sm font-medium px-3 py-1.5 hover:bg-amber-700"
            >
              Flytt {liste.tidligere.length === 1 ? "" : "alle "}til {liste.lister.length > 1 ? aktiv.navn : "i dag"}
            </button>
          </div>
          {visTidligere && (
            <ul className="border-t border-amber-300/60 dark:border-amber-400/20 divide-y divide-amber-200/70 dark:divide-amber-400/10">
              {liste.tidligere.map((v) => (
                <li key={v.id} className="flex items-center gap-2 px-4 py-2 text-sm">
                  <span className="text-amber-800/80 dark:text-amber-200/70 w-24 shrink-0">{kortDato.format(somDato(v.dato))}</span>
                  <span className="flex-1 min-w-0 truncate text-[var(--foreground)]">
                    <VareTekst tekst={v.tekst} />
                    {v.butikk && <span className="text-xs text-amber-800/80 dark:text-amber-200/70"> · {v.butikk}</span>}
                  </span>
                  <button type="button" onClick={() => flyttHit([v.id])} className="shrink-0 text-amber-800 dark:text-amber-200 underline px-1">
                    Flytt hit
                  </button>
                  <button
                    type="button"
                    onClick={() => slett(v)}
                    aria-label={`Slett ${v.tekst}`}
                    className="shrink-0 p-1 text-amber-800/70 dark:text-amber-200/70 hover:text-red-600"
                  >
                    <X size={16} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* Listen */}
      {iLista.length === 0 ? (
        <p className="text-center text-[var(--muted)] py-12">
          {liste.lister.length > 1 ? `Ingen varer i ${aktiv.navn} ennå.` : `Ingen varer for ${dato === iDag ? "i dag" : "denne dagen"} ennå.`}
        </p>
      ) : (
        <>
          <p className="text-xs uppercase tracking-wide text-[var(--muted)] mb-2">
            {ikkeKjopt.length} igjen
            {kjopte.length > 0 && ` · ${kjopte.length} kjøpt`}
          </p>
          {grupper.map((g) => {
            const vist = vistGruppe(g);
            return (
              <section key={g.nokkel} className="mb-4" aria-label={g.navn ?? undefined}>
                {g.navn && (
                  <h2 className="flex items-baseline gap-2 text-sm font-semibold text-[var(--foreground)] mb-1.5 px-1">
                    {g.navn}
                    <span className="text-xs font-normal text-[var(--muted)] tabular-nums">{g.varer.length}</span>
                  </h2>
                )}
                <ul className="rounded-xl border border-[var(--border)] bg-[var(--card)] divide-y divide-[var(--border)] overflow-hidden">
                  {vist.map((v) => (
                    <VareRad
                      key={v.id}
                      vare={v}
                      lister={liste.lister}
                      butikker={liste.butikker}
                      radRef={(el) => {
                        if (el) radRefs.current.set(v.id, el);
                        else radRefs.current.delete(v.id);
                      }}
                      redigerer={redigerer === v.id}
                      drasNaa={drarId === v.id}
                      onRediger={() => setRedigerer(v.id)}
                      onAvbryt={() => setRedigerer(null)}
                      onLagre={(endring) => lagre(v, endring)}
                      onSlett={() => slett(v)}
                      onKjopt={(k) => settKjopt(v, k)}
                      handtak={
                        vist.length > 1 && v.id > 0 ? (
                          <button
                            type="button"
                            data-handtak
                            aria-label={`Flytt ${v.tekst}. Bruk piltastene.`}
                            onPointerDown={(e) => startDra(e, v.id)}
                            onPointerMove={underDra}
                            onPointerUp={sluttDra}
                            onPointerCancel={sluttDra}
                            onKeyDown={(e) => flyttMedTast(e, v.id)}
                            className="shrink-0 p-2 -mr-1 text-[var(--muted)] cursor-grab active:cursor-grabbing touch-none rounded-md hover:bg-[var(--surface)]"
                          >
                            <GripVertical size={18} />
                          </button>
                        ) : null
                      }
                    />
                  ))}
                </ul>
              </section>
            );
          })}

          {kjopte.length > 0 && (
            <>
              <p className="text-xs uppercase tracking-wide text-[var(--muted)] mt-6 mb-2">Kjøpt</p>
              <ul className="rounded-xl border border-[var(--border)] bg-[var(--card)] divide-y divide-[var(--border)] overflow-hidden">
                {kjopte.map((v) => (
                  <VareRad
                    key={v.id}
                    vare={v}
                    lister={liste.lister}
                    butikker={liste.butikker}
                    radRef={() => {}}
                    redigerer={redigerer === v.id}
                    drasNaa={false}
                    onRediger={() => setRedigerer(v.id)}
                    onAvbryt={() => setRedigerer(null)}
                    onLagre={(endring) => lagre(v, endring)}
                    onSlett={() => slett(v)}
                    onKjopt={(k) => settKjopt(v, k)}
                    handtak={null}
                  />
                ))}
              </ul>
            </>
          )}
        </>
      )}

      {/* Angre sletting */}
      {slettet && (
        <div className="fixed inset-x-0 bottom-4 z-40 flex justify-center px-4 pointer-events-none" role="status">
          <div className="pointer-events-auto flex items-center gap-3 rounded-xl bg-[var(--inverse)] text-white shadow-lg pl-4 pr-2 py-2 max-w-md w-full sm:w-auto">
            <span className="flex-1 min-w-0 truncate text-sm">«{tolkVare(slettet.tekst).etikett}» er slettet</span>
            <button type="button" onClick={angre} className="shrink-0 rounded-lg px-3 py-1.5 text-sm font-semibold text-[var(--accent)] hover:bg-white/10">
              Angre
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

// Teksten på en vare, med lenken klikkbar.
function VareTekst({ tekst, kjopt = false }: { tekst: string; kjopt?: boolean }) {
  const { etikett, url, domene } = tolkVare(tekst);
  if (!url) return <>{etikett}</>;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer nofollow"
      className={`inline-flex items-baseline gap-1.5 max-w-full ${kjopt ? "" : "text-[var(--primary-text)]"} hover:underline`}
      onClick={(e) => e.stopPropagation()}
    >
      <span className="truncate">{etikett}</span>
      {etikett !== domene && <span className="shrink-0 text-xs text-[var(--muted)]">{domene}</span>}
      <ExternalLink size={13} className="shrink-0 self-center opacity-70" aria-hidden="true" />
    </a>
  );
}

function VareRad({
  vare,
  lister,
  butikker,
  radRef,
  redigerer,
  drasNaa,
  onRediger,
  onAvbryt,
  onLagre,
  onSlett,
  onKjopt,
  handtak,
}: {
  vare: VareVisning;
  lister: ListeVisning[];
  butikker: ButikkVisning[];
  radRef: (el: HTMLLIElement | null) => void;
  redigerer: boolean;
  drasNaa: boolean;
  onRediger: () => void;
  onAvbryt: () => void;
  onLagre: (endring: VareEndring) => void;
  onSlett: () => void;
  onKjopt: (kjopt: boolean) => void;
  handtak: ReactNode;
}) {
  const [utkast, setUtkast] = useState(() => delVare(vare.tekst));
  const [utkastFeil, setUtkastFeil] = useState("");
  const [utkastButikk, setUtkastButikk] = useState(vare.butikkId);
  const [utkastListe, setUtkastListe] = useState(vare.listeId);
  const lagret = vare.id > 0;
  const { url } = tolkVare(vare.tekst);
  const flytteListe = lister.filter((l) => l.id != null);

  function startRediger() {
    if (!lagret) return;
    setUtkast(delVare(vare.tekst));
    setUtkastFeil("");
    setUtkastButikk(vare.butikkId);
    setUtkastListe(vare.listeId);
    onRediger();
  }

  function lagreUtkast() {
    const svar = settSammenVare(utkast.tittel, utkast.lenke);
    if ("feil" in svar) return setUtkastFeil(svar.feil);
    onLagre({ tekst: svar.tekst, butikkId: utkastButikk, listeId: utkastListe });
  }
  const velg = "min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--card)] px-2 py-1.5 text-base sm:text-sm text-[var(--foreground)]";

  if (redigerer) {
    return (
      <li ref={radRef} className="px-3 py-2 bg-[var(--surface)]">
        <div className="flex items-start gap-2">
          <form
            className="flex-1 flex items-start gap-2 min-w-0"
            onSubmit={(e) => {
              e.preventDefault();
              lagreUtkast();
            }}
          >
            <label htmlFor={`vare-${vare.id}`} className="sr-only">
              Tittel
            </label>
            <div className="flex-1 min-w-0 flex flex-col gap-2">
              <input
                id={`vare-${vare.id}`}
                autoFocus
                value={utkast.tittel}
                onChange={(e) => setUtkast((u) => ({ ...u, tittel: e.target.value }))}
                onKeyDown={(e) => {
                  if (e.key === "Escape") onAvbryt();
                }}
                placeholder="Tittel"
                maxLength={2000}
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-base text-[var(--foreground)] placeholder:text-[var(--muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
              <label htmlFor={`vare-lenke-${vare.id}`} className="sr-only">
                Lenke
              </label>
              <input
                id={`vare-lenke-${vare.id}`}
                inputMode="url"
                value={utkast.lenke}
                onChange={(e) => {
                  setUtkast((u) => ({ ...u, lenke: e.target.value }));
                  setUtkastFeil("");
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape") onAvbryt();
                }}
                placeholder="Lenke (valgfri)"
                maxLength={2000}
                className="w-full rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-base sm:text-sm text-[var(--foreground)] placeholder:text-[var(--muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
              />
              {utkastFeil && <p className="text-sm text-red-600 dark:text-red-400">{utkastFeil}</p>}
            </div>
            <button type="submit" aria-label="Lagre" className="shrink-0 p-2 rounded-lg bg-[var(--primary)] text-white hover:bg-[var(--primary-light)]">
              <Check size={18} />
            </button>
          </form>
          <button type="button" onClick={onAvbryt} aria-label="Avbryt" className="shrink-0 p-2 rounded-lg text-[var(--muted)] hover:bg-[var(--card)]">
            <X size={18} />
          </button>
          <button type="button" onClick={onSlett} aria-label="Slett varen" className="shrink-0 p-2 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-500/10">
            <Trash2 size={18} />
          </button>
        </div>
        <div className="flex gap-2 mt-2">
          <label className="sr-only" htmlFor={`vare-butikk-${vare.id}`}>
            Butikk
          </label>
          <select
            id={`vare-butikk-${vare.id}`}
            value={utkastButikk ?? ""}
            onChange={(e) => setUtkastButikk(e.target.value ? Number(e.target.value) : null)}
            className={velg}
          >
            <option value="">{UTEN_BUTIKK}</option>
            {butikker.map((b) => (
              <option key={b.id} value={b.id}>
                {b.navn}
              </option>
            ))}
          </select>
          {flytteListe.length > 1 && (
            <>
              <label className="sr-only" htmlFor={`vare-liste-${vare.id}`}>
                Liste
              </label>
              <select id={`vare-liste-${vare.id}`} value={utkastListe ?? ""} onChange={(e) => setUtkastListe(Number(e.target.value))} className={velg}>
                {flytteListe.map((l) => (
                  <option key={l.id} value={l.id ?? ""}>
                    {l.navn}
                  </option>
                ))}
              </select>
            </>
          )}
        </div>
      </li>
    );
  }

  return (
    <li
      ref={radRef}
      className={`flex items-center gap-1 pl-1 pr-2 py-1 transition-shadow ${drasNaa ? "relative z-10 bg-[var(--surface)] shadow-lg ring-1 ring-[var(--accent)]" : ""}`}
    >
      <button
        type="button"
        role="checkbox"
        aria-checked={vare.kjopt}
        aria-label={vare.kjopt ? `${vare.tekst}, kjøpt` : `Merk ${vare.tekst} som kjøpt`}
        disabled={!lagret}
        onClick={() => onKjopt(!vare.kjopt)}
        className="shrink-0 p-2.5 rounded-full disabled:opacity-50"
      >
        <span
          className={`flex items-center justify-center w-6 h-6 rounded-full border-2 transition-colors ${
            vare.kjopt ? "bg-emerald-600 border-emerald-600 text-white" : "border-[var(--muted)]/60 hover:border-[var(--accent)]"
          }`}
        >
          {vare.kjopt && <Check size={15} strokeWidth={3} />}
        </span>
      </button>

      <div className={`flex-1 min-w-0 py-2 ${vare.kjopt ? "text-[var(--muted)]" : "text-[var(--foreground)]"}`}>
        {url ? (
          <div className={`break-words ${vare.kjopt ? "line-through" : ""}`}>
            <VareTekst tekst={vare.tekst} kjopt={vare.kjopt} />
          </div>
        ) : (
          <button
            type="button"
            onClick={startRediger}
            className={`block w-full text-left break-words ${vare.kjopt ? "line-through" : ""}`}
            title={vare.lagtTilAv ? `Lagt til av ${vare.lagtTilAv}` : undefined}
          >
            {vare.tekst}
          </button>
        )}
        {vare.kjopt && (vare.kjoptAv || vare.butikk) && (
          <div className="text-xs text-[var(--muted)] mt-0.5 no-underline">{[vare.butikk, vare.kjoptAv && `Kjøpt av ${vare.kjoptAv}`].filter(Boolean).join(" · ")}</div>
        )}
      </div>

      {lagret && (
        <button
          type="button"
          onClick={startRediger}
          aria-label={`Endre ${vare.tekst}`}
          className="shrink-0 p-2 rounded-md text-[var(--muted)] hover:text-[var(--foreground)] hover:bg-[var(--surface)]"
        >
          <Pencil size={16} />
        </button>
      )}
      {handtak}
    </li>
  );
}
