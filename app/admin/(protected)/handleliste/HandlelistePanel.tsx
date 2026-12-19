"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { CalendarDays, Check, ChevronLeft, ChevronRight, ExternalLink, GripVertical, Pencil, Plus, Trash2, X } from "lucide-react";
import { delOppVarer, tolkVare, validerVaretekst, MAKS_VARER_PER_GANG, type Handleliste, type VareVisning } from "@/lib/handlelisteTekst";
import {
  angreSlettingAction,
  endreVareAction,
  flyttTilDatoAction,
  leggTilVarerAction,
  settKjoptAction,
  slettVareAction,
  sorterVarerAction,
  type HandlelisteSvar,
} from "./actions";

// Hvor ofte en åpen liste ser etter endringer fra de andre.
const OPPDATERING_MS = 4000;
const ANGRE_MS = 6000;

const datoTekst = new Intl.DateTimeFormat("nb-NO", { timeZone: "UTC", weekday: "long", day: "numeric", month: "long" });
const kortDato = new Intl.DateTimeFormat("nb-NO", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" });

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

export default function HandlelistePanel({ start, iDag }: { start: Handleliste; iDag: string }) {
  const router = useRouter();
  const dato = start.dato;
  const [liste, setListe] = useState(start);
  const [ny, setNy] = useState("");
  const [feil, setFeil] = useState("");
  const [melding, setMelding] = useState("");
  const [redigerer, setRedigerer] = useState<number | null>(null);
  const [slettet, setSlettet] = useState<{ id: number; tekst: string } | null>(null);
  const [visTidligere, setVisTidligere] = useState(false);
  // Rekkefølgen mens en vare dras. null når ingen drar.
  const [draRekkefolge, setDraRekkefolge] = useState<number[] | null>(null);
  const [drarId, setDrarId] = useState<number | null>(null);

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
        const svar = await fetch(`/api/handleliste?dato=${dato}`, { cache: "no-store" });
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

  const medVare = (id: number, endre: (v: VareVisning) => VareVisning | null) => (l: Handleliste): Handleliste => ({
    ...l,
    varer: l.varer.map((v) => (v.id === id ? endre(v) : v)).filter((v): v is VareVisning => v !== null),
    tidligere: l.tidligere.map((v) => (v.id === id ? endre(v) : v)).filter((v): v is VareVisning => v !== null),
  });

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
    }));
    const ok = await kjor((l) => ({ ...l, varer: [...l.varer, ...nye] }), () => leggTilVarerAction(dato, tekst));
    if (!ok) setNy((naa) => naa || tekst);
    else if (linjer.length > 1) setMelding(`La til ${linjer.length} varer.`);
  }

  function settKjopt(vare: VareVisning, kjopt: boolean) {
    kjor(
      medVare(vare.id, (v) => ({ ...v, kjopt, kjoptAv: kjopt ? "deg" : null })),
      () => settKjoptAction(dato, vare.id, kjopt)
    );
  }

  async function lagre(vare: VareVisning, tekst: string) {
    setRedigerer(null);
    if (tekst.trim() === vare.tekst) return;
    const feilTekst = validerVaretekst(tekst);
    if (feilTekst) return setFeil(feilTekst);
    await kjor(medVare(vare.id, (v) => ({ ...v, tekst: tekst.trim() })), () => endreVareAction(dato, vare.id, tekst));
  }

  async function slett(vare: VareVisning) {
    setRedigerer(null);
    const ok = await kjor(medVare(vare.id, () => null), () => slettVareAction(dato, vare.id));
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
        varer: [...l.varer, ...l.tidligere.filter((v) => valgt.has(v.id)).map((v, i) => ({ ...v, dato, rekkefolge: Number.MAX_SAFE_INTEGER - ider.length + i }))],
        tidligere: l.tidligere.filter((v) => !valgt.has(v.id)),
      }),
      () => flyttTilDatoAction(dato, ider)
    ).then((ok) => ok && setMelding(ider.length === 1 ? "Flyttet til i dag." : `Flyttet ${ider.length} varer til i dag.`));
  }

  const ikkeKjopt = liste.varer.filter((v) => !v.kjopt);
  const kjopte = liste.varer.filter((v) => v.kjopt);
  const vist = draRekkefolge
    ? draRekkefolge.map((id) => ikkeKjopt.find((v) => v.id === id)).filter((v): v is VareVisning => v != null)
    : ikkeKjopt;

  function lagreRekkefolge(ider: number[]) {
    const plass = new Map(ider.map((id, i) => [id, i]));
    const alleIder = [...ider, ...kjopte.map((v) => v.id)].filter((id) => id > 0);
    kjor(
      (l) => ({
        ...l,
        varer: [...l.varer].sort((a, b) => (plass.get(a.id) ?? 1e9) - (plass.get(b.id) ?? 1e9)),
      }),
      () => sorterVarerAction(dato, alleIder)
    );
  }

  // Dra i håndtaket. Varen bytter plass når pekeren passerer midten av en annen vare.
  function startDra(e: ReactPointerEvent<HTMLButtonElement>, id: number) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drar.current = true;
    setDrarId(id);
    setDraRekkefolge(ikkeKjopt.map((v) => v.id));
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
    if (draRekkefolge && draRekkefolge.join() !== ikkeKjopt.map((v) => v.id).join()) lagreRekkefolge(draRekkefolge);
    drar.current = false;
    setDrarId(null);
    setDraRekkefolge(null);
  }

  function flyttMedTast(e: KeyboardEvent<HTMLButtonElement>, id: number) {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    const ider = ikkeKjopt.map((v) => v.id);
    const fra = ider.indexOf(id);
    const til = e.key === "ArrowUp" ? fra - 1 : fra + 1;
    if (til < 0 || til >= ider.length) return;
    ider.splice(fra, 1);
    ider.splice(til, 0, id);
    lagreRekkefolge(ider);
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

      {/* Legg til */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          leggTil(ny);
          nyRef.current?.focus();
        }}
        className="flex gap-2 mb-2"
      >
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
          placeholder="Legg til vare eller lim inn lenke"
          autoComplete="off"
          enterKeyHint="enter"
          maxLength={2000}
          className="flex-1 min-w-0 rounded-xl border border-[var(--border)] bg-[var(--card)] px-4 py-3 text-base text-[var(--foreground)] placeholder:text-[var(--muted)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
        />
        <button
          type="submit"
          disabled={!ny.trim()}
          aria-label="Legg til"
          className="shrink-0 rounded-xl bg-[var(--primary)] text-white px-4 disabled:opacity-40 hover:bg-[var(--primary-light)] transition-colors"
        >
          <Plus size={22} />
        </button>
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
              <span className="font-semibold">
                {liste.tidligere.length === 1 ? "1 vare" : `${liste.tidligere.length} varer`} ble ikke kjøpt tidligere
              </span>{" "}
              <span className="underline">{visTidligere ? "Skjul" : "Vis"}</span>
            </button>
            <button
              type="button"
              onClick={() => flyttHit(liste.tidligere.map((v) => v.id))}
              className="rounded-lg bg-amber-600 text-white text-sm font-medium px-3 py-1.5 hover:bg-amber-700"
            >
              Flytt {liste.tidligere.length === 1 ? "" : "alle "}til i dag
            </button>
          </div>
          {visTidligere && (
            <ul className="border-t border-amber-300/60 dark:border-amber-400/20 divide-y divide-amber-200/70 dark:divide-amber-400/10">
              {liste.tidligere.map((v) => (
                <li key={v.id} className="flex items-center gap-2 px-4 py-2 text-sm">
                  <span className="text-amber-800/80 dark:text-amber-200/70 w-24 shrink-0">{kortDato.format(somDato(v.dato))}</span>
                  <span className="flex-1 min-w-0 truncate text-[var(--foreground)]">
                    <VareTekst tekst={v.tekst} />
                  </span>
                  <button
                    type="button"
                    onClick={() => flyttHit([v.id])}
                    className="shrink-0 text-amber-800 dark:text-amber-200 underline px-1"
                  >
                    Flytt hit
                  </button>
                  <button type="button" onClick={() => slett(v)} aria-label={`Slett ${v.tekst}`} className="shrink-0 p-1 text-amber-800/70 dark:text-amber-200/70 hover:text-red-600">
                    <X size={16} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* Listen */}
      {liste.varer.length === 0 ? (
        <p className="text-center text-[var(--muted)] py-12">Ingen varer for {dato === iDag ? "i dag" : "denne dagen"} ennå.</p>
      ) : (
        <>
          <p className="text-xs uppercase tracking-wide text-[var(--muted)] mb-2">
            {ikkeKjopt.length} igjen{kjopte.length > 0 && ` · ${kjopte.length} kjøpt`}
          </p>
          <ul className="rounded-xl border border-[var(--border)] bg-[var(--card)] divide-y divide-[var(--border)] overflow-hidden">
            {vist.map((v) => (
              <VareRad
                key={v.id}
                vare={v}
                radRef={(el) => {
                  if (el) radRefs.current.set(v.id, el);
                  else radRefs.current.delete(v.id);
                }}
                redigerer={redigerer === v.id}
                drasNaa={drarId === v.id}
                onRediger={() => setRedigerer(v.id)}
                onAvbryt={() => setRedigerer(null)}
                onLagre={(t) => lagre(v, t)}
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

          {kjopte.length > 0 && (
            <>
              <p className="text-xs uppercase tracking-wide text-[var(--muted)] mt-6 mb-2">Kjøpt</p>
              <ul className="rounded-xl border border-[var(--border)] bg-[var(--card)] divide-y divide-[var(--border)] overflow-hidden">
                {kjopte.map((v) => (
                  <VareRad
                    key={v.id}
                    vare={v}
                    radRef={() => {}}
                    redigerer={redigerer === v.id}
                    drasNaa={false}
                    onRediger={() => setRedigerer(v.id)}
                    onAvbryt={() => setRedigerer(null)}
                    onLagre={(t) => lagre(v, t)}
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
  radRef: (el: HTMLLIElement | null) => void;
  redigerer: boolean;
  drasNaa: boolean;
  onRediger: () => void;
  onAvbryt: () => void;
  onLagre: (tekst: string) => void;
  onSlett: () => void;
  onKjopt: (kjopt: boolean) => void;
  handtak: ReactNode;
}) {
  const [utkast, setUtkast] = useState(vare.tekst);
  const lagret = vare.id > 0;
  const { url } = tolkVare(vare.tekst);

  function startRediger() {
    if (!lagret) return;
    setUtkast(vare.tekst);
    onRediger();
  }

  if (redigerer) {
    return (
      <li ref={radRef} className="flex items-center gap-2 px-3 py-2 bg-[var(--surface)]">
        <form
          className="flex-1 flex items-center gap-2 min-w-0"
          onSubmit={(e) => {
            e.preventDefault();
            onLagre(utkast);
          }}
        >
          <label htmlFor={`vare-${vare.id}`} className="sr-only">
            Endre vare
          </label>
          <input
            id={`vare-${vare.id}`}
            autoFocus
            value={utkast}
            onChange={(e) => setUtkast(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Escape") onAvbryt();
            }}
            maxLength={2000}
            className="flex-1 min-w-0 rounded-lg border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-base text-[var(--foreground)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
          />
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
        {vare.kjopt && vare.kjoptAv && <div className="text-xs text-[var(--muted)] mt-0.5 no-underline">Kjøpt av {vare.kjoptAv}</div>}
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
