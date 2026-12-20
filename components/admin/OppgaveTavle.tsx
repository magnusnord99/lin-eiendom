"use client";

import BoligLenke from "@/components/admin/BoligLenke";
import { useEffect, useMemo, useOptimistic, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { MessageSquare } from "lucide-react";
import {
  OPPGAVE_STATUSER,
  OPPGAVE_STATUS_LABELS,
  tellFremdrift,
  statusForFremdrift,
  erPaPause,
  venterPa,
  starterForTidlig,
  maGjoresForst,
  oppgaveTilstand,
  firmaerFra,
  type OppgaveTilstand,
  type OppgaveInput,
  type OppgaveKort,
  type OppgaveStatus,
} from "@/lib/oppgave";
import { formatHeleKr, tolkBelop } from "@/lib/penger";
import {
  opprettOppgaveAction,
  oppdaterOppgaveAction,
  settOppgaveStatusAction,
  settOppgavePauseAction,
  settOppgaveFremdriftAction,
  slettOppgaveAction,
} from "@/app/admin/(protected)/oppgaver/actions";
import OppgaveChat from "./OppgaveChat";
import Fremdriftsvelger from "./Fremdriftsvelger";
import KalenderGrid, { type KalenderLenke } from "@/app/admin/(protected)/kalender/KalenderGrid";
import { tilKalenderOppgaver } from "@/app/admin/(protected)/kalender/kalenderOppgaver";
import type { ArbeidshendelseRad, TilgjengelighetRad } from "@/app/admin/(protected)/kalender/kalenderTyper";

// Oppgaver som tavle (kolonner per status) eller liste, med fremdrift per hus og
// per prosjekt (delprosjekt). Brukes både for alle hus samlet og for ett hus.

export type TavleEiendom = { id: number; tittel: string; delprosjekter: { id: number; navn: string }[] };
export type Visning = "tavle" | "liste" | "kalender";
const VISNING_NAVN: Record<Visning, string> = { tavle: "Tavle", liste: "Liste", kalender: "Kalender" };

// Det kalendervisningen trenger utover oppgavene. Siden henter det for måneden i adressen.
export type TavleKalender = {
  // Siden kalenderen står på, f.eks. /admin/oppgaver. Brukes i lenkene for å bla.
  sti: string;
  anker: string;
  visning: "maned" | "uke";
  modus: "vanlig" | "planlegg";
  gridDatoer: string[];
  boliger: { id: number; tittel: string }[];
  tilgjengelighet: TilgjengelighetRad[];
  arbeidshendelser: ArbeidshendelseRad[];
  ledigTelling: Record<string, number>;
  naavaerendeBrukerId: number | null;
};
// `oppgave` er id-en til en oppgave som skal åpnes med en gang (fra et varsel).
export type TavleStart = { hus?: string; prosjekt?: string; ansvarlig?: string; visning?: string; vis?: string; oppgave?: string };

// Utvalg etter hva som kan gjøres: alt, det som kan gjøres nå, det som venter på
// andre oppgaver, eller det som er på pause.
type Utvalg = "alle" | "klare" | "venter" | "pause";
const UTVALG: Record<Exclude<Utvalg, "alle">, OppgaveTilstand> = { klare: "klar", venter: "venter", pause: "pause" };
// Rekkefølgen i tavla og lista: det som kan gjøres nå øverst.
const TILSTAND_REKKEFOLGE: Record<OppgaveTilstand, number> = { klar: 0, venter: 1, pause: 2, ferdig: 3 };

type Skjema = {
  eiendomId: string;
  tittel: string;
  beskrivelse: string;
  delprosjektId: string;
  ansvarligIder: number[];
  estimerteTimer: string;
  estimertKostnad: string;
  start: string;
  frist: string;
  status: OppgaveStatus;
  prosentFerdig: string;
  pauset: boolean;
  pauseFra: string;
  pauseTil: string;
  avhengerAvIder: number[];
  ekstern: boolean;
  firma: string;
};

const ALLE = "alle";
const INGEN = "ingen";
const UVENTET = "Noe gikk galt. Prøv igjen.";
const inputKlasse =
  "w-full px-3 py-2 border border-[var(--border)] rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)] focus:border-transparent bg-[var(--card)]";
const filterKlasse = "min-w-0 max-w-full px-3 py-2 border border-[var(--border)] rounded-md text-sm bg-[var(--card)] disabled:opacity-50";
const labelKlasse = "block text-sm font-medium text-[var(--foreground)] mb-1";
const timerFormat = new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 1 });

const KOLONNE_FARGE: Record<OppgaveStatus, string> = {
  apen: "bg-gray-400",
  pagar: "bg-blue-500",
  ferdig: "bg-green-600",
};

// Kortene farges etter kolonnen de ligger i: grå, blå og grønn.
const KORT_FARGE: Record<OppgaveStatus, string> = {
  apen: "bg-slate-50 dark:bg-slate-400/10 border-slate-200 dark:border-slate-600 border-l-slate-400",
  pagar: "bg-blue-50 dark:bg-blue-400/10 border-blue-200 dark:border-blue-400/30 border-l-blue-500",
  ferdig: "bg-green-50 dark:bg-green-400/10 border-green-200 dark:border-green-400/30 border-l-green-600",
};

function formaterDato(iso: string): string {
  const [aar, maaned, dag] = iso.split("-");
  return `${dag}.${maaned}.${aar}`;
}

// Ventetiden fra siste tastetrykk til en endring lagres av seg selv.
const AUTOLAGRING_MS = 800;

// Skjemaet som det som sendes til serveren, eller hvorfor det ikke kan lagres ennå.
function tilLagring(skjema: Skjema): { input: OppgaveInput; nokkel: string } | { feil: string } {
  const input = tilInput(skjema);
  if (typeof input === "string") return { feil: input };
  if (skjema.start && skjema.frist && skjema.start > skjema.frist) return { feil: "Start kan ikke være etter ferdig." };
  return { input, nokkel: JSON.stringify(input) };
}

function tilInput(skjema: Skjema): OppgaveInput | string {
  const timer = skjema.estimerteTimer.trim() === "" ? null : tolkBelop(skjema.estimerteTimer);
  if (!skjema.ekstern && skjema.estimerteTimer.trim() !== "" && timer == null) return "Estimerte timer må være et tall.";
  if (skjema.ekstern && skjema.firma.trim().length > 100) return "Firmanavnet er for langt.";
  const kostnad = skjema.estimertKostnad.trim() === "" ? null : tolkBelop(skjema.estimertKostnad);
  if (skjema.estimertKostnad.trim() !== "" && (kostnad == null || !Number.isInteger(kostnad))) {
    return "Estimert kostnad må være et helt kronebeløp.";
  }
  const prosent = skjema.prosentFerdig.trim() === "" ? 0 : Number(skjema.prosentFerdig.trim().replace(",", "."));
  if (!Number.isInteger(prosent) || prosent < 0 || prosent > 100) return "Prosent ferdig må være et helt tall fra 0 til 100.";
  return {
    tittel: skjema.tittel,
    beskrivelse: skjema.beskrivelse.trim() || null,
    delprosjektId: skjema.delprosjektId ? Number(skjema.delprosjektId) : null,
    ansvarligIder: skjema.ansvarligIder,
    // Et eksternt firma bruker ikke våre timer.
    estimerteTimer: skjema.ekstern ? null : timer,
    estimertKostnad: kostnad,
    start: skjema.start || null,
    frist: skjema.frist || null,
    status: skjema.status,
    prosentFerdig: prosent,
    pauset: skjema.pauset,
    pauseTil: skjema.pauset ? skjema.pauseTil || null : null,
    pauseFra: skjema.pauset ? skjema.pauseFra || null : null,
    avhengerAvIder: skjema.avhengerAvIder,
    ekstern: skjema.ekstern,
    firma: skjema.ekstern ? skjema.firma.trim() || null : null,
  };
}

function Fremdriftslinje({ oppgaver, className = "" }: { oppgaver: OppgaveKort[]; className?: string }) {
  const f = tellFremdrift(oppgaver);
  const andel = (antall: number) => (f.totalt === 0 ? "0%" : `${(antall / f.totalt) * 100}%`);
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={f.prosent}
      aria-label={`${f.ferdig} av ${f.totalt} oppgaver ferdig`}
      className={`flex h-2 rounded-full overflow-hidden bg-gray-200 dark:bg-white/10 ${className}`}
    >
      <div className="voks-bredde bg-green-600" style={{ width: andel(f.ferdig) }} />
      <div className="voks-bredde bg-blue-400" style={{ width: andel(f.pagar) }} />
    </div>
  );
}

export default function OppgaveTavle({
  eiendommer,
  laastEiendomId,
  brukere,
  oppgaver,
  iDag,
  start = {},
  kalender,
  meldinger = {},
}: {
  // Antall chatmeldinger per oppgave-id, til merket på kortene.
  meldinger?: Record<number, number>;
  // Med kalenderdata kan oppgavene også vises i kalender.
  kalender?: TavleKalender;
  eiendommer: TavleEiendom[];
  // Satt på siden til ett hus: husvelgeren skjules og alt gjelder dette huset.
  laastEiendomId?: number;
  brukere: { id: number; navn: string }[];
  oppgaver: OppgaveKort[];
  iDag: string;
  start?: TavleStart;
}) {
  const router = useRouter();
  const [, startOvergang] = useTransition();
  const [synkrone, settOptimistiskStatus] = useOptimistic(
    oppgaver,
    (liste, endring: { id: number; status: OppgaveStatus; prosentFerdig?: number }) =>
      liste.map((o) =>
        o.id === endring.id ? { ...o, status: endring.status, prosentFerdig: endring.prosentFerdig ?? o.prosentFerdig } : o
      )
  );

  const laast = laastEiendomId != null;
  // Firmaer som er brukt før, til forslag når man skriver.
  const firmaer = useMemo(() => firmaerFra(oppgaver), [oppgaver]);
  const gyldigHus = (verdi?: string) => (verdi && eiendommer.some((e) => String(e.id) === verdi) ? verdi : ALLE);
  const [hus, setHus] = useState(laast ? String(laastEiendomId) : gyldigHus(start.hus));
  const valgtEiendom = eiendommer.find((e) => String(e.id) === hus) ?? null;
  const gyldigProsjekt = (verdi: string | undefined, eiendom: TavleEiendom | null) =>
    verdi === INGEN || (verdi && eiendom?.delprosjekter.some((d) => String(d.id) === verdi)) ? verdi : ALLE;
  const [prosjekt, setProsjekt] = useState(gyldigProsjekt(start.prosjekt, valgtEiendom));
  const [ansvarlig, setAnsvarlig] = useState(
    start.ansvarlig === INGEN || brukere.some((b) => String(b.id) === start.ansvarlig) ? (start.ansvarlig as string) : ALLE
  );
  const [visning, setVisning] = useState<Visning>(
    start.visning === "liste" ? "liste" : start.visning === "kalender" && kalender ? "kalender" : "tavle"
  );
  const [utvalg, setUtvalg] = useState<Utvalg>(start.vis === "klare" || start.vis === "venter" || start.vis === "pause" ? start.vis : "alle");
  const [visFerdige, setVisFerdige] = useState(false);

  const [skjema, setSkjema] = useState<Skjema | null>(null);
  const [redigerId, setRedigerId] = useState<number | null>(null);
  const [laster, setLaster] = useState(false);
  const [feil, setFeil] = useState("");
  const [listeFeil, setListeFeil] = useState("");
  const fortsettEtterLagring = useRef(false);
  // Autolagring når en oppgave endres: det som sist ble lagret, og om en lagring pågår.
  const [lagretNokkel, setLagretNokkel] = useState("");
  const [autolagrer, setAutolagrer] = useState(false);
  const [harAutolagret, setHarAutolagret] = useState(false);
  const autolagring = useRef<{ pagar: boolean; neste: (() => void) | null }>({ pagar: false, neste: null });
  const [drattId, setDrattId] = useState<number | null>(null);
  const [overKolonne, setOverKolonne] = useState<OppgaveStatus | null>(null);

  // Filtrene ligger i adressen, så en lenke eller oppfrisking viser samme utvalg.
  type Valg = { hus: string; prosjekt: string; ansvarlig: string; visning: Visning; utvalg: Utvalg };

  function filterParams(neste: Valg): URLSearchParams {
    const params = new URLSearchParams();
    if (!laast && neste.hus !== ALLE) params.set("hus", neste.hus);
    if (neste.prosjekt !== ALLE) params.set("prosjekt", neste.prosjekt);
    if (neste.ansvarlig !== ALLE) params.set("ansvarlig", neste.ansvarlig);
    if (neste.visning !== "tavle") params.set("visning", neste.visning);
    if (neste.utvalg !== "alle") params.set("vis", neste.utvalg);
    return params;
  }

  function oppdaterAdresse(neste: Valg) {
    const params = filterParams(neste);
    // I kalenderen ligger også måneden, uke/måned og planlegging i adressen: behold dem.
    if (neste.visning === "kalender") {
      const naa = new URLSearchParams(window.location.search);
      for (const nokkel of ["dato", "kal", "modus"]) {
        const verdi = naa.get(nokkel);
        if (verdi) params.set(nokkel, verdi);
      }
    }
    const sok = params.toString();
    window.history.replaceState(null, "", sok ? `?${sok}` : window.location.pathname);
  }

  function velg(endring: Partial<Valg>) {
    const neste = { hus, prosjekt, ansvarlig, visning, utvalg, ...endring };
    // Et prosjekt hører til ett hus, så prosjektvalget nullstilles når huset byttes.
    if (endring.hus !== undefined && endring.hus !== hus && endring.prosjekt === undefined) neste.prosjekt = ALLE;
    setHus(neste.hus);
    setProsjekt(neste.prosjekt);
    setAnsvarlig(neste.ansvarlig);
    setVisning(neste.visning);
    setUtvalg(neste.utvalg);
    oppdaterAdresse(neste);
  }

  const iHus = synkrone.filter((o) => hus === ALLE || String(o.eiendomId) === hus);
  const synlige = iHus
    .filter((o) => {
    if (utvalg !== "alle" && oppgaveTilstand(o, iDag) !== UTVALG[utvalg]) return false;
    if (prosjekt === INGEN && o.delprosjektId != null) return false;
    if (prosjekt !== ALLE && prosjekt !== INGEN && String(o.delprosjektId) !== prosjekt) return false;
    if (ansvarlig === INGEN) return o.ansvarlige.length === 0;
    return ansvarlig === ALLE || o.ansvarlige.some((a) => String(a.id) === ansvarlig);
    })
    // Stabil sortering: innenfor hver gruppe står rekkefølgen fra serveren (ferdigdato).
    .map((o, i) => ({ o, i, rang: TILSTAND_REKKEFOLGE[oppgaveTilstand(o, iDag)] }))
    .sort((a, b) => a.rang - b.rang || a.i - b.i)
    .map(({ o }) => o);
  // Lenkene for å bla i kalenderen: samme side og samme filtre, ny måned eller uke.
  const kalenderLenke = (maal: KalenderLenke) => {
    const params = filterParams({ hus, prosjekt, ansvarlig, visning: "kalender", utvalg });
    if (maal.dato) params.set("dato", maal.dato);
    if (maal.visning === "uke") params.set("kal", "uke");
    if (maal.planlegg) params.set("modus", "planlegg");
    return `${kalender?.sti ?? ""}?${params.toString()}`;
  };

  function Kalender() {
    if (!kalender) return null;
    const { gridDatoer } = kalender;
    const { oppgaver: striper, andre } = tilKalenderOppgaver(synlige, iDag, gridDatoer[0], gridDatoer[gridDatoer.length - 1]);
    return (
      <KalenderGrid
        anker={kalender.anker}
        initialVisning={kalender.visning}
        initialModus={kalender.modus}
        iDag={iDag}
        gridDatoer={gridDatoer}
        boliger={kalender.boliger}
        tilgjengelighet={kalender.tilgjengelighet}
        arbeidshendelser={kalender.arbeidshendelser}
        oppgaver={striper}
        andrePlanOppgaver={andre}
        ledigTelling={kalender.ledigTelling}
        naavaerendeBrukerId={kalender.naavaerendeBrukerId}
        lagLenke={kalenderLenke}
      />
    );
  }

  const erForfalt = (o: OppgaveKort) => o.status !== "ferdig" && o.frist != null && o.frist < iDag;

  // Fremdriftskort: per hus når alle hus vises, ellers per prosjekt i det valgte huset.
  type Gruppe = { nokkel: string; navn: string; oppgaver: OppgaveKort[] };
  function grupper(kilde: OppgaveKort[]): Gruppe[] {
    if (!valgtEiendom) {
      return eiendommer
        .map((e) => ({ nokkel: String(e.id), navn: e.tittel, oppgaver: kilde.filter((o) => o.eiendomId === e.id) }))
        .filter((g) => g.oppgaver.length > 0);
    }
    return [
      ...valgtEiendom.delprosjekter.map((d) => ({
        nokkel: String(d.id),
        navn: d.navn,
        oppgaver: kilde.filter((o) => o.delprosjektId === d.id),
      })),
      { nokkel: INGEN, navn: "Uten prosjekt", oppgaver: kilde.filter((o) => o.delprosjektId == null) },
    ].filter((g) => g.oppgaver.length > 0);
  }
  const fremdriftGrupper = grupper(iHus);
  const samlet = tellFremdrift(iHus);

  function byttStatus(oppgave: OppgaveKort, status: OppgaveStatus) {
    if (oppgave.status === status) return;
    setListeFeil("");
    startOvergang(async () => {
      settOptimistiskStatus({ id: oppgave.id, status });
      try {
        const resultat = await settOppgaveStatusAction(oppgave.eiendomId, oppgave.id, status);
        if (resultat.ok) router.refresh();
        else setListeFeil(resultat.feilmelding);
      } catch {
        setListeFeil(UVENTET);
      }
    });
  }

  // Skyveren på kortet: hvor mye som er gjort. Helt til 0 flytter oppgaven til «ikke startet»,
  // helt til 100 til «ferdig», og alt imellom til «pågår».
  function byttFremdrift(oppgave: OppgaveKort, prosentFerdig: number) {
    setListeFeil("");
    startOvergang(async () => {
      const status = statusForFremdrift(prosentFerdig);
      settOptimistiskStatus({ id: oppgave.id, status, prosentFerdig });
      try {
        const resultat = await settOppgaveFremdriftAction(oppgave.eiendomId, oppgave.id, prosentFerdig);
        if (resultat.ok) router.refresh();
        else setListeFeil(resultat.feilmelding);
      } catch {
        setListeFeil(UVENTET);
      }
    });
  }

  // Hurtigknappen på kortet: pause uten dato, eller ta oppgaven av pause. Dato settes i skjemaet.
  function byttPause(oppgave: OppgaveKort) {
    setListeFeil("");
    startOvergang(async () => {
      try {
        const resultat = await settOppgavePauseAction(oppgave.eiendomId, oppgave.id, { pauset: !erPaPause(oppgave, iDag), pauseTil: null });
        if (resultat.ok) router.refresh();
        else setListeFeil(resultat.feilmelding);
      } catch {
        setListeFeil(UVENTET);
      }
    });
  }

  function tomtSkjema(forrige?: Skjema): Skjema {
    const eiendomId = forrige?.eiendomId ?? (valgtEiendom ? String(valgtEiendom.id) : eiendommer.length === 1 ? String(eiendommer[0].id) : "");
    return {
      eiendomId,
      tittel: "",
      beskrivelse: "",
      // Behold prosjekt og ansvarlige: oppgaver legges ofte inn flere på rad.
      delprosjektId: forrige?.delprosjektId ?? (prosjekt !== ALLE && prosjekt !== INGEN ? prosjekt : ""),
      ansvarligIder: forrige?.ansvarligIder ?? [],
      estimerteTimer: "",
      estimertKostnad: "",
      start: "",
      frist: "",
      status: "apen",
      prosentFerdig: "0",
      pauset: false,
      pauseFra: "",
      pauseTil: "",
      avhengerAvIder: [],
      ekstern: false,
      firma: "",
    };
  }

  function nyOppgave(status: OppgaveStatus = "apen") {
    setRedigerId(null);
    setSkjema({ ...tomtSkjema(), status });
    setFeil("");
  }

  function startRedigering(oppgave: OppgaveKort) {
    const start: Skjema = {
      eiendomId: String(oppgave.eiendomId),
      tittel: oppgave.tittel,
      beskrivelse: oppgave.beskrivelse ?? "",
      delprosjektId: oppgave.delprosjektId != null ? String(oppgave.delprosjektId) : "",
      ansvarligIder: oppgave.ansvarlige.map((a) => a.id),
      estimerteTimer: oppgave.estimerteTimer != null ? String(oppgave.estimerteTimer).replace(".", ",") : "",
      estimertKostnad: oppgave.estimertKostnad != null ? String(oppgave.estimertKostnad) : "",
      start: oppgave.start ?? "",
      frist: oppgave.frist ?? "",
      status: oppgave.status,
      prosentFerdig: String(oppgave.prosentFerdig),
      pauset: oppgave.pauset,
      pauseFra: oppgave.pauseFra ?? "",
      pauseTil: oppgave.pauseTil ?? "",
      avhengerAvIder: oppgave.avhengerAv.map((a) => a.id),
      ekstern: oppgave.ekstern,
      firma: oppgave.firma ?? "",
    };
    const lagring = tilLagring(start);
    setRedigerId(oppgave.id);
    setSkjema(start);
    // Det som står i skjemaet nå er det som er lagret; bare endringer lagres.
    setLagretNokkel("nokkel" in lagring ? lagring.nokkel : "");
    setHarAutolagret(false);
    setFeil("");
  }

  // En lenke med ?oppgave=<id> (fra et varsel) åpner oppgaven.
  const apnetFraLenke = useRef(false);
  useEffect(() => {
    if (apnetFraLenke.current || !start.oppgave) return;
    apnetFraLenke.current = true;
    const oppgave = oppgaver.find((o) => String(o.id) === start.oppgave);
    if (oppgave) startRedigering(oppgave);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function lukkSkjema() {
    setSkjema(null);
    setRedigerId(null);
    setFeil("");
    setHarAutolagret(false);
  }

  // Lagrer en endret oppgave uten å lukke skjemaet. Én lagring om gangen: kommer det
  // en ny endring mens en lagring pågår, sendes den siste når den første er ferdig.
  async function autolagre(eiendomId: number, id: number, input: OppgaveInput, nokkel: string) {
    if (autolagring.current.pagar) {
      autolagring.current.neste = () => void autolagre(eiendomId, id, input, nokkel);
      return;
    }
    autolagring.current.pagar = true;
    setAutolagrer(true);
    try {
      const resultat = await oppdaterOppgaveAction(eiendomId, id, input);
      if (resultat.ok) {
        setLagretNokkel(nokkel);
        setHarAutolagret(true);
        setFeil("");
        router.refresh();
      } else {
        setFeil(resultat.feilmelding);
      }
    } catch {
      setFeil(UVENTET);
    } finally {
      autolagring.current.pagar = false;
      const neste = autolagring.current.neste;
      autolagring.current.neste = null;
      if (neste) neste();
      else setAutolagrer(false);
    }
  }

  // Endringer i en eksisterende oppgave lagres av seg selv kort tid etter siste endring.
  const utkast = redigerId != null && skjema ? tilLagring(skjema) : null;
  const ulagret = utkast != null && "nokkel" in utkast && utkast.nokkel !== lagretNokkel;
  useEffect(() => {
    if (redigerId == null || !skjema) return;
    const lagring = tilLagring(skjema);
    if ("feil" in lagring || lagring.nokkel === lagretNokkel) return;
    const eiendomId = Number(skjema.eiendomId);
    const timer = setTimeout(() => void autolagre(eiendomId, redigerId, lagring.input, lagring.nokkel), AUTOLAGRING_MS);
    return () => clearTimeout(timer);
    // autolagre leser bare argumentene sine og stabile settere.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [skjema, redigerId, lagretNokkel]);

  // Lukker skjemaet for en oppgave som endres. Det som ikke er lagret ennå, lagres først.
  function lukkRedigering() {
    if (redigerId != null && skjema) {
      const lagring = tilLagring(skjema);
      if ("feil" in lagring) {
        if (!window.confirm(`Siste endring er ikke lagret: ${lagring.feil}\n\nLukke likevel?`)) return;
      } else if (lagring.nokkel !== lagretNokkel) {
        void autolagre(Number(skjema.eiendomId), redigerId, lagring.input, lagring.nokkel);
      }
    }
    lukkSkjema();
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!skjema) return;
    if (redigerId != null) return lukkRedigering();
    const fortsett = fortsettEtterLagring.current;
    fortsettEtterLagring.current = false;
    if (!skjema.eiendomId) return setFeil("Velg hvilket hus oppgaven gjelder.");
    const input = tilInput(skjema);
    if (typeof input === "string") return setFeil(input);
    if (skjema.start && skjema.frist && skjema.start > skjema.frist) return setFeil("Start kan ikke være etter ferdig.");

    setLaster(true);
    setFeil("");
    try {
      const eiendomId = Number(skjema.eiendomId);
      const resultat =
        redigerId != null ? await oppdaterOppgaveAction(eiendomId, redigerId, input) : await opprettOppgaveAction(eiendomId, input);
      if (resultat.ok) {
        if (fortsett && redigerId == null) setSkjema(tomtSkjema(skjema));
        else lukkSkjema();
        router.refresh();
      } else {
        setFeil(resultat.feilmelding);
      }
    } catch {
      setFeil(UVENTET);
    } finally {
      setLaster(false);
    }
  }

  async function slett(oppgave: OppgaveKort) {
    if (!window.confirm(`Slette oppgaven «${oppgave.tittel}»?`)) return;
    setLaster(true);
    try {
      const resultat = await slettOppgaveAction(oppgave.eiendomId, oppgave.id);
      if (resultat.ok) {
        lukkSkjema();
        router.refresh();
      } else {
        setFeil(resultat.feilmelding);
      }
    } catch {
      setFeil(UVENTET);
    } finally {
      setLaster(false);
    }
  }

  function Merkelapper({ oppgave, visProsjekt = true }: { oppgave: OppgaveKort; visProsjekt?: boolean }) {
    const forfalt = erForfalt(oppgave);
    return (
      <p className="text-xs text-[var(--muted)] flex flex-wrap gap-x-3 gap-y-1">
        {!valgtEiendom && <BoligLenke id={oppgave.eiendomId} tittel={oppgave.eiendomTittel} className="font-medium text-[var(--foreground)]" />}
        {visProsjekt && oppgave.delprosjektNavn && <span>{oppgave.delprosjektNavn}</span>}
        {oppgave.start && <span>Start {formaterDato(oppgave.start)}</span>}
        {oppgave.frist && (
          <span className={forfalt ? "text-red-600 dark:text-red-400 font-semibold" : ""}>
            {forfalt ? "Forfalt" : "Ferdig innen"} {formaterDato(oppgave.frist)}
          </span>
        )}
        {oppgave.ansvarlige.length > 0 && <span>{oppgave.ansvarlige.map((a) => a.navn).join(", ")}</span>}
        {oppgave.ekstern && (
          <span data-ekstern title="Gjøres av et eksternt firma. Teller ikke i timene deres." className="px-2 py-0.5 rounded-full font-semibold bg-violet-100 text-violet-800 dark:bg-violet-400/15 dark:text-violet-300">
            {oppgave.firma ? `Ekstern: ${oppgave.firma}` : "Ekstern"}
          </span>
        )}
        {!oppgave.ekstern && oppgave.estimerteTimer != null && <span>{timerFormat.format(oppgave.estimerteTimer)} t</span>}
        {oppgave.estimertKostnad != null && <span>{formatHeleKr(oppgave.estimertKostnad)}</span>}
        {meldinger[oppgave.id] > 0 && (
          <span data-chat-merke title="Meldinger i chatten på oppgaven" className="inline-flex items-center gap-1">
            <MessageSquare className="w-3 h-3" aria-hidden="true" />
            {meldinger[oppgave.id]}
            <span className="sr-only"> meldinger</span>
          </span>
        )}
        {erPaPause(oppgave, iDag) && (
          <span className="px-2 py-0.5 rounded-full font-semibold bg-amber-100 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300">
            {oppgave.pauseTil ? `På pause til ${formaterDato(oppgave.pauseTil)}` : "På pause"}
          </span>
        )}
        {oppgave.pauset && oppgave.status !== "ferdig" && oppgave.pauseFra != null && oppgave.pauseFra > iDag && (
          <span className="px-2 py-0.5 rounded-full font-semibold bg-amber-100 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300">
            Pause fra {formaterDato(oppgave.pauseFra)}
          </span>
        )}
        {oppgave.status !== "ferdig" && venterPa(oppgave).length > 0 && (
          <span data-venter-merke className="px-2 py-0.5 rounded-full font-semibold bg-violet-100 text-violet-800 dark:bg-violet-400/15 dark:text-violet-300">
            Venter på: {venterPa(oppgave).map((a) => a.tittel).join(", ")}
          </span>
        )}
        {starterForTidlig(oppgave).map((a) => (
          <span key={a.id} className="text-red-600 dark:text-red-400 font-semibold">
            Starter før «{a.tittel}» er ferdig ({formaterDato(a.frist as string)})
          </span>
        ))}
      </p>
    );
  }

  function Pauseknapp({ oppgave }: { oppgave: OppgaveKort }) {
    if (oppgave.status === "ferdig") return null;
    const paPause = erPaPause(oppgave, iDag);
    return (
      <button
        type="button"
        onClick={() => byttPause(oppgave)}
        aria-label={paPause ? `Gjenoppta «${oppgave.tittel}»` : `Sett «${oppgave.tittel}» på pause`}
        className="px-2 py-1 border border-[var(--border)] rounded-md text-xs bg-[var(--card)] hover:bg-[var(--surface)]"
      >
        {paPause ? "Gjenoppta" : "Pause"}
      </button>
    );
  }

  function Statusvelger({ oppgave }: { oppgave: OppgaveKort }) {
    return (
      <select
        aria-label={`Status for «${oppgave.tittel}»`}
        value={oppgave.status}
        onChange={(e) => byttStatus(oppgave, e.target.value as OppgaveStatus)}
        className="px-2 py-1 border border-[var(--border)] rounded-md text-xs bg-[var(--card)]"
      >
        {OPPGAVE_STATUSER.map((s) => (
          <option key={s} value={s}>{OPPGAVE_STATUS_LABELS[s]}</option>
        ))}
      </select>
    );
  }

  function Tavle() {
    return (
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-start">
        {OPPGAVE_STATUSER.map((status) => {
          const kort = synlige.filter((o) => o.status === status);
          return (
            <section
              key={status}
              aria-label={OPPGAVE_STATUS_LABELS[status]}
              onDragOver={(e) => {
                if (drattId == null) return;
                e.preventDefault();
                setOverKolonne(status);
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOverKolonne(null);
              }}
              onDrop={(e) => {
                e.preventDefault();
                const oppgave = synkrone.find((o) => o.id === drattId);
                setDrattId(null);
                setOverKolonne(null);
                if (oppgave) byttStatus(oppgave, status);
              }}
              className={`rounded-xl border p-3 min-h-40 transition-colors ${
                overKolonne === status ? "border-[var(--primary-text)] bg-[var(--surface)]" : "border-[var(--border)] bg-gray-100/70 dark:bg-white/5"
              }`}
            >
              <div className="flex items-center justify-between px-1 mb-3">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-[var(--foreground)]">
                  <span className={`w-2.5 h-2.5 rounded-full ${KOLONNE_FARGE[status]}`} aria-hidden />
                  {OPPGAVE_STATUS_LABELS[status]}
                  <span className="font-normal text-[var(--muted)] tabular-nums">{kort.length}</span>
                </h2>
                <button
                  type="button"
                  onClick={() => nyOppgave(status)}
                  aria-label={`Ny oppgave i «${OPPGAVE_STATUS_LABELS[status]}»`}
                  className="w-7 h-7 rounded-md text-[var(--muted)] hover:bg-[var(--card)] hover:text-[var(--foreground)]"
                >
                  +
                </button>
              </div>
              <ul className="space-y-2">
                {kort.map((oppgave) => (
                  <li
                    key={oppgave.id}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", String(oppgave.id));
                      setDrattId(oppgave.id);
                    }}
                    onDragEnd={() => {
                      setDrattId(null);
                      setOverKolonne(null);
                    }}
                    className={`rounded-lg border border-l-4 p-3 shadow-sm cursor-grab active:cursor-grabbing space-y-2 ${KORT_FARGE[status]} ${
                      drattId === oppgave.id ? "opacity-40" : ""
                    } ${erForfalt(oppgave) ? "!border-l-red-500" : ""} ${erPaPause(oppgave, iDag) ? "opacity-70" : ""}`}
                  >
                    <button
                      type="button"
                      onClick={() => startRedigering(oppgave)}
                      className={`block w-full text-left text-sm font-medium hover:text-[var(--primary-text)] ${
                        status === "ferdig" ? "text-[var(--muted)] line-through" : "text-[var(--foreground)]"
                      }`}
                    >
                      {oppgave.tittel}
                    </button>
                    <Merkelapper oppgave={oppgave} />
                    {status !== "ferdig" && <Fremdriftsvelger tittel={oppgave.tittel} estimerteTimer={oppgave.estimerteTimer} prosentFerdig={oppgave.prosentFerdig} onLagre={(prosent) => byttFremdrift(oppgave, prosent)} />}
                    <div className="flex flex-wrap items-center gap-2">
                      <Statusvelger oppgave={oppgave} />
                      <Pauseknapp oppgave={oppgave} />
                    </div>
                  </li>
                ))}
              </ul>
              {kort.length === 0 && <p className="text-xs text-[var(--muted)] px-1 py-4">Ingen oppgaver her.</p>}
            </section>
          );
        })}
      </div>
    );
  }

  function Liste() {
    const listeGrupper = grupper(synlige);
    return (
      <div className="space-y-4">
        <label className="flex items-center gap-2 text-sm text-[var(--foreground)]">
          <input type="checkbox" checked={visFerdige} onChange={(e) => setVisFerdige(e.target.checked)} className="w-4 h-4" />
          Vis ferdige oppgaver
        </label>
        {listeGrupper.map((gruppe) => {
          const f = tellFremdrift(gruppe.oppgaver);
          const rader = gruppe.oppgaver.filter((o) => visFerdige || o.status !== "ferdig");
          return (
            <section key={gruppe.nokkel} className="bg-[var(--card)] rounded-xl border border-[var(--border)]">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3 border-b border-[var(--border)]">
                <h2 className="font-semibold text-[var(--foreground)]">{gruppe.navn}</h2>
                <span className="text-sm text-[var(--muted)] tabular-nums">
                  {f.ferdig} av {f.totalt} ferdig
                </span>
                <Fremdriftslinje oppgaver={gruppe.oppgaver} className="w-32 ml-auto" />
              </div>
              {rader.length === 0 ? (
                <p className="text-sm text-[var(--muted)] px-5 py-3">Alt er ferdig her.</p>
              ) : (
                <ul className="divide-y divide-[var(--border)]">
                  {rader.map((oppgave) => {
                    const ferdig = oppgave.status === "ferdig";
                    return (
                      <li key={oppgave.id} className="px-5 py-3 flex items-start gap-3">
                        <input
                          type="checkbox"
                          aria-label={`Marker «${oppgave.tittel}» som ${ferdig ? "ikke ferdig" : "ferdig"}`}
                          checked={ferdig}
                          onChange={(e) => byttStatus(oppgave, e.target.checked ? "ferdig" : "apen")}
                          className="w-5 h-5 mt-0.5 shrink-0"
                        />
                        <div className="flex-1 min-w-0 space-y-1">
                          <button
                            type="button"
                            onClick={() => startRedigering(oppgave)}
                            className={`text-left text-sm font-medium hover:text-[var(--primary-text)] ${
                              ferdig ? "text-[var(--muted)] line-through" : "text-[var(--foreground)]"
                            }`}
                          >
                            {oppgave.tittel}
                          </button>
                          {oppgave.beskrivelse && <p className="text-sm text-[var(--muted)] whitespace-pre-line">{oppgave.beskrivelse}</p>}
                          <Merkelapper oppgave={oppgave} visProsjekt={!valgtEiendom} />
                          {!ferdig && (
                            <div className="max-w-sm">
                              <Fremdriftsvelger tittel={oppgave.tittel} estimerteTimer={oppgave.estimerteTimer} prosentFerdig={oppgave.prosentFerdig} onLagre={(prosent) => byttFremdrift(oppgave, prosent)} />
                            </div>
                          )}
                        </div>
                        <div className="shrink-0 flex flex-wrap items-center justify-end gap-2">
                          <Pauseknapp oppgave={oppgave} />
                          <Statusvelger oppgave={oppgave} />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          );
        })}
        {listeGrupper.length === 0 && (
          <p className="bg-[var(--card)] rounded-xl border border-[var(--border)] px-5 py-4 text-sm text-[var(--muted)]">Ingen oppgaver i dette utvalget.</p>
        )}
      </div>
    );
  }

  const skjemaEiendom = skjema ? eiendommer.find((e) => String(e.id) === skjema.eiendomId) ?? null : null;
  // Huset velges bare når det ikke allerede er gitt: en ny oppgave mens alle hus vises.
  // Inne på et hus hører oppgaven til det huset, og en oppgave flyttes ikke mellom hus.
  const visHusvelger = !valgtEiendom && redigerId == null;
  const redigert = redigerId != null ? synkrone.find((o) => o.id === redigerId) ?? null : null;

  return (
    <div className="space-y-6">
      <section aria-label="Fremdrift" className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-semibold text-[var(--foreground)]">
            {valgtEiendom ? (laast ? "Fremdrift per prosjekt" : `Fremdrift per prosjekt i ${valgtEiendom.tittel}`) : "Fremdrift per hus"}
          </h2>
          <p className="text-sm text-[var(--muted)] tabular-nums">
            {samlet.ferdig} av {samlet.totalt} oppgaver ferdig ({samlet.prosent} %)
          </p>
        </div>
        {fremdriftGrupper.length === 0 ? (
          <p className="text-sm text-[var(--muted)]">Ingen oppgaver ennå. Legg inn det som mangler med «Ny oppgave».</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {fremdriftGrupper.map((gruppe) => {
              const f = tellFremdrift(gruppe.oppgaver);
              const forfalt = gruppe.oppgaver.filter(erForfalt).length;
              const valgt = valgtEiendom != null && prosjekt === gruppe.nokkel;
              return (
                <button
                  key={gruppe.nokkel}
                  type="button"
                  aria-pressed={valgtEiendom ? valgt : undefined}
                  onClick={() => (valgtEiendom ? velg({ prosjekt: valgt ? ALLE : gruppe.nokkel }) : velg({ hus: gruppe.nokkel }))}
                  className={`text-left bg-[var(--card)] rounded-xl border p-4 transition-colors hover:border-[var(--primary-text)] ${
                    valgt ? "border-[var(--primary-text)] ring-1 ring-[var(--primary)]" : "border-[var(--border)]"
                  }`}
                >
                  <div className="flex items-baseline justify-between gap-2 mb-2">
                    <span className="text-sm font-semibold text-[var(--foreground)] truncate">{gruppe.navn}</span>
                    <span className="text-sm font-bold tabular-nums text-[var(--foreground)]">{f.prosent} %</span>
                  </div>
                  <Fremdriftslinje oppgaver={gruppe.oppgaver} />
                  <p className="text-xs text-[var(--muted)] mt-2 tabular-nums">
                    {f.ferdig} av {f.totalt} ferdig · {f.pagar} pågår
                    {forfalt > 0 && <span className="text-red-600 dark:text-red-400 font-semibold"> · {forfalt} forfalt</span>}
                  </p>
                </button>
              );
            })}
          </div>
        )}
      </section>

      <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-3">
        {!laast && (
          <select aria-label="Hus" value={hus} onChange={(e) => velg({ hus: e.target.value })} className={filterKlasse}>
            <option value={ALLE}>Alle hus</option>
            {eiendommer.map((e) => (
              <option key={e.id} value={e.id}>{e.tittel}</option>
            ))}
          </select>
        )}
        <select
          aria-label="Prosjekt"
          value={prosjekt}
          disabled={!valgtEiendom}
          title={valgtEiendom ? undefined : "Velg et hus for å filtrere på prosjekt"}
          onChange={(e) => velg({ prosjekt: e.target.value })}
          className={filterKlasse}
        >
          <option value={ALLE}>Alle prosjekter</option>
          {valgtEiendom?.delprosjekter.map((d) => (
            <option key={d.id} value={d.id}>{d.navn}</option>
          ))}
          <option value={INGEN}>Uten prosjekt</option>
        </select>
        <select aria-label="Ansvarlig" value={ansvarlig} onChange={(e) => velg({ ansvarlig: e.target.value })} className={filterKlasse}>
          <option value={ALLE}>Alle ansvarlige</option>
          {brukere.map((b) => (
            <option key={b.id} value={b.id}>{b.navn}</option>
          ))}
          <option value={INGEN}>Uten ansvarlig</option>
        </select>

        <select aria-label="Vis" value={utvalg} onChange={(e) => velg({ utvalg: e.target.value as Utvalg })} className={filterKlasse}>
          <option value="alle">Alle oppgaver</option>
          <option value="klare">Kan gjøres nå</option>
          <option value="venter">Venter på andre</option>
          <option value="pause">På pause</option>
        </select>

        <div className="col-span-2 sm:ml-auto flex flex-wrap items-center justify-between gap-3">
          <div role="group" aria-label="Visning" className="inline-flex rounded-md border border-[var(--border)] bg-[var(--card)] p-0.5">
            {(kalender ? (["tavle", "liste", "kalender"] as const) : (["tavle", "liste"] as const)).map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={visning === v}
                onClick={() => velg({ visning: v })}
                className={`px-3 py-1.5 rounded text-sm ${
                  visning === v ? "bg-[var(--primary)] text-white font-semibold" : "text-[var(--muted)] hover:text-[var(--foreground)]"
                }`}
              >
                {VISNING_NAVN[v]}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => nyOppgave()}
            disabled={eiendommer.length === 0}
            className="px-4 py-2 bg-[var(--primary)] text-white rounded-md text-sm font-semibold hover:bg-[var(--primary-light)] transition-colors disabled:opacity-50"
          >
            + Ny oppgave
          </button>
        </div>
      </div>

      {listeFeil && <p role="alert" className="text-red-600 dark:text-red-400 text-sm">{listeFeil}</p>}

      {visning === "kalender" ? Kalender() : visning === "tavle" ? Tavle() : Liste()}

      {skjema && (
        <div
          className="fixed inset-0 z-50 bg-black/40 flex items-start justify-center overflow-y-auto p-4 sm:py-12"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) lukkRedigering();
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-labelledby="oppgave-skjema-tittel"
            onSubmit={handleSubmit}
            onKeyDown={(e) => {
              if (e.key === "Escape") lukkRedigering();
            }}
            className="bg-[var(--card)] rounded-xl shadow-xl w-full max-w-2xl p-6 space-y-4"
          >
            <h2 id="oppgave-skjema-tittel" className="font-semibold text-lg text-[var(--foreground)]">
              {redigerId != null ? "Endre oppgave" : "Ny oppgave"}
              {!laast && !visHusvelger && skjemaEiendom && <span className="font-normal text-[var(--muted)]"> i {skjemaEiendom.tittel}</span>}
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label className={labelKlasse} htmlFor="oppgave-tittel">Hva mangler / skal gjøres? *</label>
                <input
                  id="oppgave-tittel"
                  required
                  autoFocus
                  value={skjema.tittel}
                  onChange={(e) => setSkjema({ ...skjema, tittel: e.target.value })}
                  className={inputKlasse}
                  placeholder="F.eks. Lister rundt vinduet i stua"
                />
              </div>
              {visHusvelger && (
                <div>
                  <label className={labelKlasse} htmlFor="oppgave-hus">Hus *</label>
                  <select
                    id="oppgave-hus"
                    required
                    value={skjema.eiendomId}
                    onChange={(e) => setSkjema({ ...skjema, eiendomId: e.target.value, delprosjektId: "", avhengerAvIder: [] })}
                    className={inputKlasse}
                  >
                    <option value="">Velg hus</option>
                    {eiendommer.map((e) => (
                      <option key={e.id} value={e.id}>{e.tittel}</option>
                    ))}
                  </select>
                </div>
              )}
              <div>
                <label className={labelKlasse} htmlFor="oppgave-delprosjekt">Prosjekt</label>
                <select
                  id="oppgave-delprosjekt"
                  value={skjema.delprosjektId}
                  onChange={(e) => setSkjema({ ...skjema, delprosjektId: e.target.value })}
                  className={inputKlasse}
                >
                  <option value="">Ingen</option>
                  {skjemaEiendom?.delprosjekter.map((d) => (
                    <option key={d.id} value={d.id}>{d.navn}</option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2 flex flex-wrap items-end gap-x-4 gap-y-2">
                <label className="flex items-center gap-2 text-sm text-[var(--foreground)] py-2">
                  <input
                    type="checkbox"
                    className="w-4 h-4"
                    checked={skjema.ekstern}
                    onChange={(e) => setSkjema({ ...skjema, ekstern: e.target.checked })}
                  />
                  Gjøres av eksternt firma
                </label>
                {skjema.ekstern && (
                  <div className="flex-1 min-w-[12rem]">
                    <label className={labelKlasse} htmlFor="oppgave-firma">Firma</label>
                    <input
                      id="oppgave-firma"
                      list="oppgave-firmaer"
                      maxLength={100}
                      value={skjema.firma}
                      onChange={(e) => setSkjema({ ...skjema, firma: e.target.value })}
                      className={inputKlasse}
                      placeholder="F.eks. Rørlegger Hansen AS"
                    />
                    <datalist id="oppgave-firmaer">
                      {firmaer.map((navn) => (
                        <option key={navn} value={navn} />
                      ))}
                    </datalist>
                  </div>
                )}
                {skjema.ekstern && (
                  <p className="basis-full text-xs text-[var(--muted)]">
                    Teller ikke i timene deres. Start og ferdig under er når firmaet gjør jobben.
                  </p>
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelKlasse} htmlFor="oppgave-start">{skjema.ekstern ? "Firmaet starter" : "Start"}</label>
                  <input id="oppgave-start" type="date" value={skjema.start} max={skjema.frist || undefined} onChange={(e) => setSkjema({ ...skjema, start: e.target.value })} className={inputKlasse} />
                </div>
                <div>
                  <label className={labelKlasse} htmlFor="oppgave-frist">{skjema.ekstern ? "Firmaet er ferdig" : "Ferdig innen"}</label>
                  <input id="oppgave-frist" type="date" value={skjema.frist} min={skjema.start || undefined} onChange={(e) => setSkjema({ ...skjema, frist: e.target.value })} className={inputKlasse} />
                </div>
              </div>
              <div>
                <label className={labelKlasse} htmlFor="oppgave-status">Status</label>
                <select id="oppgave-status" value={skjema.status} onChange={(e) => setSkjema({ ...skjema, status: e.target.value as OppgaveStatus })} className={inputKlasse}>
                  {OPPGAVE_STATUSER.map((s) => (
                    <option key={s} value={s}>{OPPGAVE_STATUS_LABELS[s]}</option>
                  ))}
                </select>
              </div>
              <div className="sm:col-span-2 flex flex-wrap items-end gap-x-4 gap-y-2">
                <label className="flex items-center gap-2 text-sm text-[var(--foreground)] py-2">
                  <input
                    type="checkbox"
                    className="w-4 h-4"
                    checked={skjema.pauset}
                    onChange={(e) => setSkjema({ ...skjema, pauset: e.target.checked })}
                  />
                  På pause
                </label>
                {skjema.pauset && (
                  <div>
                    <label className={labelKlasse} htmlFor="oppgave-pause-fra">Pause fra (valgfritt)</label>
                    <input
                      id="oppgave-pause-fra"
                      type="date"
                      value={skjema.pauseFra}
                      onChange={(e) => setSkjema({ ...skjema, pauseFra: e.target.value })}
                      className={inputKlasse}
                    />
                  </div>
                )}
                {skjema.pauset && (
                  <div>
                    <label className={labelKlasse} htmlFor="oppgave-pause-til">Tas opp igjen (valgfritt)</label>
                    <input
                      id="oppgave-pause-til"
                      type="date"
                      value={skjema.pauseTil}
                      onChange={(e) => setSkjema({ ...skjema, pauseTil: e.target.value })}
                      className={inputKlasse}
                    />
                  </div>
                )}
              </div>
              {(() => {
                // Andre uferdige oppgaver på samme hus, pluss det som alt er valgt.
                const kandidater = synkrone.filter(
                  (o) =>
                    String(o.eiendomId) === skjema.eiendomId &&
                    o.id !== redigerId &&
                    (o.status !== "ferdig" || skjema.avhengerAvIder.includes(o.id))
                );
                if (kandidater.length === 0) return null;
                const rekkefolge = redigerId != null ? maGjoresForst(synkrone, redigerId) : [];
                return (
                  <fieldset className="sm:col-span-2">
                    <legend className={labelKlasse}>Må gjøres først (oppgaver denne venter på)</legend>
                    <div className="flex flex-wrap gap-2 max-h-40 overflow-y-auto">
                      {kandidater.map((kandidat) => {
                        const valgt = skjema.avhengerAvIder.includes(kandidat.id);
                        return (
                          <label
                            key={kandidat.id}
                            className={`px-3 py-1.5 rounded-full border text-sm cursor-pointer select-none ${
                              valgt ? "bg-[var(--primary)] border-[var(--primary-text)] text-white" : "border-[var(--border)] text-[var(--foreground)] hover:bg-[var(--surface)]"
                            }`}
                          >
                            <input
                              type="checkbox"
                              className="sr-only"
                              checked={valgt}
                              onChange={() =>
                                setSkjema({
                                  ...skjema,
                                  avhengerAvIder: valgt ? skjema.avhengerAvIder.filter((id) => id !== kandidat.id) : [...skjema.avhengerAvIder, kandidat.id],
                                })
                              }
                            />
                            {kandidat.tittel}
                          </label>
                        );
                      })}
                    </div>
                    {rekkefolge.length > 0 && (
                      <div className="mt-3 text-sm text-[var(--foreground)]">
                        <p className="font-medium">Dette må være ferdig før oppgaven kan starte, i denne rekkefølgen:</p>
                        <ol className="list-decimal pl-5 text-[var(--muted)]">
                          {rekkefolge.map((o) => (
                            <li key={o.id}>
                              {o.tittel}
                              {o.frist ? ` (ferdig innen ${formaterDato(o.frist)})` : ""}
                              {erPaPause(o, iDag) ? " · på pause" : ""}
                            </li>
                          ))}
                        </ol>
                      </div>
                    )}
                  </fieldset>
                );
              })()}
              <fieldset className="sm:col-span-2">
                <legend className={labelKlasse}>{skjema.ekstern ? "Følges opp av (valgfritt)" : "Ansvarlig (én eller flere)"}</legend>
                <div className="flex flex-wrap gap-2">
                  {brukere.map((bruker) => {
                    const valgt = skjema.ansvarligIder.includes(bruker.id);
                    return (
                      <label
                        key={bruker.id}
                        className={`px-3 py-1.5 rounded-full border text-sm cursor-pointer select-none ${
                          valgt ? "bg-[var(--primary)] border-[var(--primary-text)] text-white" : "border-[var(--border)] text-[var(--foreground)] hover:bg-[var(--surface)]"
                        }`}
                      >
                        <input
                          type="checkbox"
                          className="sr-only"
                          checked={valgt}
                          onChange={() =>
                            setSkjema({
                              ...skjema,
                              ansvarligIder: valgt ? skjema.ansvarligIder.filter((id) => id !== bruker.id) : [...skjema.ansvarligIder, bruker.id],
                            })
                          }
                        />
                        {bruker.navn}
                      </label>
                    );
                  })}
                </div>
              </fieldset>
              {skjema.ekstern ? (
                <div>
                  <p className={labelKlasse}>Estimerte timer</p>
                  <p className="py-2 text-sm text-[var(--muted)]">Ingen. Firmaet gjør jobben.</p>
                </div>
              ) : (
                <div>
                  <label className={labelKlasse} htmlFor="oppgave-timer">Estimerte timer</label>
                  <input id="oppgave-timer" inputMode="decimal" value={skjema.estimerteTimer} onChange={(e) => setSkjema({ ...skjema, estimerteTimer: e.target.value })} className={inputKlasse} placeholder="F.eks. 2,5" />
                </div>
              )}
              <div>
                <label className={labelKlasse} htmlFor="oppgave-prosent">Prosent ferdig</label>
                <input id="oppgave-prosent" type="number" min={0} max={100} step={5} inputMode="numeric" value={skjema.prosentFerdig} onChange={(e) => setSkjema({ ...skjema, prosentFerdig: e.target.value })} className={inputKlasse} />
                {(() => {
                  const timer = tolkBelop(skjema.estimerteTimer);
                  const prosent = Number(skjema.prosentFerdig);
                  if (skjema.ekstern || timer == null || !Number.isFinite(prosent) || prosent < 0 || prosent > 100) return null;
                  return <p className="text-xs text-[var(--muted)] mt-1">{timerFormat.format((timer * (100 - prosent)) / 100)} t igjen av {timerFormat.format(timer)} t</p>;
                })()}
              </div>
              <div>
                <label className={labelKlasse} htmlFor="oppgave-kostnad">Estimert kostnad (kr)</label>
                <input id="oppgave-kostnad" inputMode="numeric" value={skjema.estimertKostnad} onChange={(e) => setSkjema({ ...skjema, estimertKostnad: e.target.value })} className={inputKlasse} placeholder={skjema.ekstern ? "Det firmaet skal ha" : "Materialer o.l."} />
              </div>
              <div className="sm:col-span-2">
                <label className={labelKlasse} htmlFor="oppgave-beskrivelse">Detaljer</label>
                <textarea id="oppgave-beskrivelse" rows={3} value={skjema.beskrivelse} onChange={(e) => setSkjema({ ...skjema, beskrivelse: e.target.value })} className={inputKlasse} placeholder="Valgfritt" />
              </div>
            </div>

            {redigerId != null && <OppgaveChat oppgaveId={redigerId} antall={meldinger[redigerId] ?? 0} />}

            {feil && <p role="alert" className="text-red-600 dark:text-red-400 text-sm">{feil}</p>}
            {redigerId != null && (
              <p role="status" aria-live="polite" data-autolagring className="text-sm text-[var(--muted)] min-h-[1.25rem]">
                {utkast && "feil" in utkast ? (
                  <span className="text-red-600 dark:text-red-400">Ikke lagret: {utkast.feil}</span>
                ) : autolagrer || ulagret ? (
                  "Lagrer…"
                ) : harAutolagret && !feil ? (
                  "Alle endringer er lagret."
                ) : (
                  "Endringer lagres av seg selv."
                )}
              </p>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button type="submit" disabled={laster} className="px-4 py-2 bg-[var(--primary)] text-white rounded-md text-sm font-semibold hover:bg-[var(--primary-light)] transition-colors disabled:opacity-50">
                {redigerId != null ? "Ferdig" : laster ? "Lagrer..." : "Legg til oppgave"}
              </button>
              {redigerId == null && (
                <button
                  type="submit"
                  disabled={laster}
                  onClick={() => {
                    fortsettEtterLagring.current = true;
                  }}
                  className="px-4 py-2 border border-[var(--border)] rounded-md text-sm font-medium text-[var(--foreground)] hover:bg-[var(--surface)] disabled:opacity-50"
                >
                  Legg til og lag en til
                </button>
              )}
              {redigerId == null && (
                <button type="button" onClick={lukkSkjema} className="text-sm text-[var(--muted)] hover:text-[var(--foreground)]">
                  Avbryt
                </button>
              )}
              {redigert && (
                <button type="button" disabled={laster} onClick={() => void slett(redigert)} className="ml-auto text-sm text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 disabled:opacity-50">
                  Slett oppgave
                </button>
              )}
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
