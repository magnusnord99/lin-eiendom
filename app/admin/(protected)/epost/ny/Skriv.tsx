"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { uploadPresigned } from "@vercel/blob/client";
import { ArrowUp, Link2, Paperclip, X } from "lucide-react";
import { lagSignatur, type Signaturinfo } from "@/lib/signatur";
import { finnForslag, somMottaker, type Kontakt } from "@/lib/innboks/kontaktforslag";
import { FARLIG_FILTYPE, MAKS_ANTALL_VEDLEGG, MAKS_VEDLEGG_TOTALT, erBlokkertFiltype, vedleggssti } from "@/lib/innboks/vedleggsregler";
import { tolkAdresse } from "@/lib/innboks/adresse";
import { sendNyEpostAction, sendSvarAction, slettOpplastetVedleggAction } from "../actions";
import Meldingsfelt, { type MeldingsfeltRef } from "./Meldingsfelt";

type Postkasse = { id: number; navn: string; adresse: string };

export type Svargrunnlag = {
  epostId: number;
  type: "svar" | "svarAlle" | "videresend";
  // Teksten som legges under: sitatet eller den videresendte e-posten.
  original: string;
  // Vedleggene som følger med en videresending.
  vedlegg: Array<{ id: number; filnavn: string; storrelse: number }>;
};

// Et vedlegg brukeren legger ved. `sti` er satt når filen er ferdig lastet opp.
type EgetVedlegg = { nokkel: string; filnavn: string; storrelse: number; sti: string | null; fremdrift: number; feil: string | null };

function storrelse(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${Math.round(bytes / 1000)} kB`;
  return `${(bytes / 1_000_000).toLocaleString("nb-NO", { maximumFractionDigits: 1 })} MB`;
}

// Adressefelt som vokser med innholdet, så alle mottakerne synes. Foreslår folk man har
// skrevet med før mens man skriver. Enter velger forslaget og gir ikke ny linje.
function Adressefelt({
  id, verdi, onEndre, autoFocus, className, kontakter,
}: { id: string; verdi: string; onEndre: (v: string) => void; autoFocus?: boolean; className: string; kontakter: Kontakt[] }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [fokus, setFokus] = useState(false);
  const [aktiv, setAktiv] = useState(0);
  const [lukket, setLukket] = useState(false);
  useLayoutEffect(() => {
    const t = ref.current;
    if (!t) return;
    t.style.height = "auto";
    t.style.height = `${t.scrollHeight}px`;
  }, [verdi]);

  // Det som skrives nå: alt etter siste komma.
  const skrevet = verdi.split(/[,;]/).pop() ?? "";
  const forslag = useMemo(() => {
    if (!fokus || lukket || skrevet.trim() === "") return [];
    const brukt = verdi.split(/[,;]/).slice(0, -1).map((d) => tolkAdresse(d).adresse);
    return finnForslag(kontakter, skrevet, brukt);
  }, [fokus, lukket, skrevet, verdi, kontakter]);
  const valgt = Math.min(aktiv, Math.max(0, forslag.length - 1));

  function velg(k: Kontakt) {
    const foran = verdi.slice(0, verdi.length - skrevet.length);
    onEndre(`${foran.trim() ? `${foran.trimEnd()} ` : ""}${somMottaker(k)}, `);
    setAktiv(0);
    ref.current?.focus();
  }

  function tast(e: React.KeyboardEvent) {
    if (forslag.length > 0) {
      if (e.key === "ArrowDown") return (e.preventDefault(), setAktiv((valgt + 1) % forslag.length));
      if (e.key === "ArrowUp") return (e.preventDefault(), setAktiv((valgt - 1 + forslag.length) % forslag.length));
      if (e.key === "Enter" || (e.key === "Tab" && !e.shiftKey)) return (e.preventDefault(), velg(forslag[valgt]));
      if (e.key === "Escape") return (e.preventDefault(), setLukket(true));
    }
    if (e.key === "Enter") e.preventDefault();
  }

  const listeId = `${id}-forslag`;
  return (
    <div className="relative flex-1 min-w-0 self-stretch flex items-center">
      <textarea
        ref={ref}
        id={id}
        rows={1}
        value={verdi}
        onChange={(e) => {
          setLukket(false);
          setAktiv(0);
          onEndre(e.target.value.replace(/\n/g, " "));
        }}
        onKeyDown={tast}
        onFocus={() => setFokus(true)}
        onBlur={() => setFokus(false)}
        autoFocus={autoFocus}
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        inputMode="email"
        role="combobox"
        aria-expanded={forslag.length > 0}
        aria-controls={listeId}
        aria-autocomplete="list"
        aria-activedescendant={forslag.length > 0 ? `${listeId}-${valgt}` : undefined}
        className={`${className} w-full resize-none overflow-y-auto leading-snug max-h-[6.5rem] focus:max-h-[40vh]`}
      />
      {forslag.length > 0 && (
        <ul
          id={listeId}
          role="listbox"
          className="absolute left-0 right-0 top-full z-30 -ml-1 mt-px max-h-72 overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-xl py-1"
        >
          {forslag.map((k, i) => (
            <li
              key={k.adresse}
              id={`${listeId}-${i}`}
              role="option"
              aria-selected={i === valgt}
              // Fokus blir i feltet, så tastaturet på telefonen ikke lukker seg.
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => velg(k)}
              onMouseEnter={() => setAktiv(i)}
              className={`px-3 py-2 cursor-pointer min-w-0 ${i === valgt ? "bg-[var(--accent)] text-white" : "text-[var(--foreground)]"}`}
            >
              <span className="block truncate text-[0.95rem] md:text-sm font-medium">{k.navn ?? k.adresse}</span>
              {k.navn && <span className={`block truncate text-xs ${i === valgt ? "text-white/85" : "text-[var(--muted)]"}`}>{k.adresse}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const TITLER = { ny: "Ny e-post", svar: "Svar", svarAlle: "Svar alle", videresend: "Videresend" } as const;

type Utkast = { til: string; kopi: string; emne: string; tekst: string; vedlegg?: Array<{ filnavn: string; storrelse: number; sti: string }> };

export default function Skriv({
  postkasser,
  valgtPostkasse,
  signatur,
  grunnlag,
  start,
  avbryt,
  kontakter,
  brukerId,
}: {
  postkasser: Postkasse[];
  valgtPostkasse: number;
  signatur: Signaturinfo | null;
  grunnlag: Svargrunnlag | null;
  start: Utkast;
  // Hvor «Avbryt» går.
  avbryt: string;
  kontakter: Kontakt[];
  brukerId: number;
}) {
  const router = useRouter();
  const modus = grunnlag?.type ?? "ny";
  const utkastNokkel = `epost-utkast:${modus}:${grunnlag?.epostId ?? "ny"}`;
  // Én nøkkel per skjema: sendes skjemaet to ganger, blir det likevel bare én e-post.
  const [nokkel] = useState(() => crypto.randomUUID());
  const [postkasseId, setPostkasseId] = useState(valgtPostkasse);
  const [felt, setFelt] = useState<Utkast>(start);
  const [visKopi, setVisKopi] = useState(start.kopi !== "");
  const [brukSignatur, setBrukSignatur] = useState(signatur != null);
  const [medOriginal, setMedOriginal] = useState(true);
  const [laster, setLaster] = useState(false);
  const [feil, setFeil] = useState("");
  const [gjenopprettet, setGjenopprettet] = useState(false);
  const [sporAvbryt, setSporAvbryt] = useState(false);
  const meldingsfelt = useRef<MeldingsfeltRef>(null);
  const filvelger = useRef<HTMLInputElement>(null);
  const endret = useRef(false);
  const [vedlegg, setVedlegg] = useState<EgetVedlegg[]>([]);
  const [utenVedlegg, setUtenVedlegg] = useState<number[]>([]);
  const [drar, setDrar] = useState(false);

  // Et utkast som ble liggende (f.eks. fordi telefonen låste seg), hentes fram igjen.
  useEffect(() => {
    try {
      const lagret = localStorage.getItem(utkastNokkel);
      if (lagret) {
        const u = JSON.parse(lagret) as Utkast;
        if (u.tekst?.trim() || u.emne !== start.emne || u.til !== start.til || (u.vedlegg?.length ?? 0) > 0) {
          setFelt(u);
          meldingsfelt.current?.settInnhold(u.tekst ?? "");
          if (u.kopi) setVisKopi(true);
          if (u.vedlegg?.length) setVedlegg(u.vedlegg.map((v) => ({ ...v, nokkel: v.sti, fremdrift: 100, feil: null })));
          setGjenopprettet(true);
          endret.current = true;
        }
      }
    } catch {
      // Ødelagt utkast: start på nytt.
    }
    // Bare ved første visning.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!endret.current) return;
    const tid = window.setTimeout(() => {
      try {
        const ferdige = vedlegg.filter((v) => v.sti).map((v) => ({ filnavn: v.filnavn, storrelse: v.storrelse, sti: v.sti as string }));
        localStorage.setItem(utkastNokkel, JSON.stringify({ ...felt, vedlegg: ferdige }));
      } catch {
        // Fullt lager: utkastet lagres bare ikke.
      }
    }, 400);
    return () => window.clearTimeout(tid);
  }, [felt, vedlegg, utkastNokkel]);

  function sett(navn: keyof Utkast, verdi: string) {
    endret.current = true;
    setFelt((f) => ({ ...f, [navn]: verdi }));
  }

  const settTekst = useCallback((verdi: string) => {
    endret.current = true;
    setFelt((f) => ({ ...f, tekst: verdi }));
  }, []);

  function forkast() {
    try {
      localStorage.removeItem(utkastNokkel);
    } catch {
      // Ingenting å gjøre.
    }
  }

  // Sletter opplastede filer som ikke ble sendt.
  function ryddVedlegg(liste: EgetVedlegg[] = vedlegg) {
    for (const v of liste) if (v.sti) void slettOpplastetVedleggAction(v.sti).catch(() => {});
  }

  // ---------- Vedlegg ----------

  const oppdater = (nokkel: string, endring: Partial<EgetVedlegg>) => setVedlegg((l) => l.map((v) => (v.nokkel === nokkel ? { ...v, ...endring } : v)));
  const videresendte = grunnlag?.vedlegg.filter((v) => !utenVedlegg.includes(v.id)) ?? [];
  const totalt = vedlegg.reduce((sum, v) => sum + (v.feil ? 0 : v.storrelse), 0) + videresendte.reduce((sum, v) => sum + v.storrelse, 0);
  const lasterOpp = vedlegg.some((v) => !v.sti && !v.feil);

  function leggVed(filer: FileList | File[] | null) {
    const liste = [...(filer ?? [])];
    if (liste.length === 0) return;
    endret.current = true;
    let sum = totalt;
    let antall = vedlegg.filter((v) => !v.feil).length + videresendte.length;
    for (const fil of liste) {
      const nokkel = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      let feilmelding: string | null = null;
      if (erBlokkertFiltype(fil.name)) feilmelding = FARLIG_FILTYPE;
      else if (antall >= MAKS_ANTALL_VEDLEGG) feilmelding = `Høyst ${MAKS_ANTALL_VEDLEGG} vedlegg.`;
      else if (sum + fil.size > MAKS_VEDLEGG_TOTALT) feilmelding = "For stor. Vedleggene kan være 25 MB til sammen.";
      const nytt: EgetVedlegg = { nokkel, filnavn: fil.name, storrelse: fil.size, sti: null, fremdrift: 0, feil: feilmelding };
      setVedlegg((l) => [...l, nytt]);
      if (feilmelding) continue;
      sum += fil.size;
      antall += 1;
      const sti = vedleggssti(brukerId, fil.name);
      uploadPresigned(sti, fil, {
        access: "private",
        handleUploadUrl: "/api/epost/opplasting",
        contentType: fil.type || "application/octet-stream",
        multipart: fil.size > 8_000_000,
        onUploadProgress: (e) => oppdater(nokkel, { fremdrift: Math.round(e.percentage) }),
      })
        .then((res) => oppdater(nokkel, { sti: res.pathname, fremdrift: 100 }))
        .catch((err) => {
          console.error("Opplasting av vedlegg feilet:", err);
          oppdater(nokkel, { feil: "Kunne ikke lastes opp. Fjern og prøv igjen." });
        });
    }
  }

  function fjernVedlegg(v: EgetVedlegg) {
    endret.current = true;
    setVedlegg((l) => l.filter((x) => x.nokkel !== v.nokkel));
    ryddVedlegg([v]);
  }

  const harInnhold =
    felt.tekst.trim() !== "" || vedlegg.length > 0 || (modus === "ny" && (felt.til.trim() !== "" || felt.emne.trim() !== ""));

  function avbrytKlikk(e: React.MouseEvent) {
    if (!harInnhold) {
      forkast();
      return;
    }
    e.preventDefault();
    setSporAvbryt(true);
  }

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (laster) return;
    if (!felt.til.trim()) return setFeil("Skriv minst én mottaker.");
    if (lasterOpp) return setFeil("Vent til vedleggene er lastet opp.");
    if (vedlegg.some((v) => v.feil)) return setFeil("Fjern vedleggene som ikke kunne legges ved, før du sender.");
    if (modus === "ny" && !felt.emne.trim() && !window.confirm("E-posten har ikke noe emne. Vil du sende den likevel?")) return;
    setLaster(true);
    setFeil("");
    try {
      const kopi = visKopi ? felt.kopi : "";
      const filer = vedlegg.filter((v) => v.sti).map((v) => ({ sti: v.sti as string, filnavn: v.filnavn }));
      const resultat = grunnlag
        ? await sendSvarAction({
            epostId: grunnlag.epostId, type: grunnlag.type, til: felt.til, kopi, emne: felt.emne, tekst: felt.tekst, nokkel,
            medSignatur: brukSignatur, medOriginal, vedlegg: filer, utenVedlegg,
          })
        : await sendNyEpostAction({ postkasseId, til: felt.til, kopi, emne: felt.emne, tekst: felt.tekst, nokkel, medSignatur: brukSignatur, vedlegg: filer });
      if (resultat.ok) {
        forkast();
        router.push(`/admin/epost/${resultat.tradId}`);
        router.refresh();
        return;
      }
      setFeil(resultat.feilmelding);
    } catch {
      setFeil("Noe gikk galt. Sjekk under Sendt om e-posten gikk ut før du prøver igjen.");
    }
    setLaster(false);
  }

  const fra = postkasser.find((p) => p.id === postkasseId) ?? postkasser[0];
  const rad = "flex items-center gap-2 min-h-11 px-4 md:px-6 border-b border-[var(--border)]";
  const etikett = "shrink-0 text-[var(--muted)] text-[1rem] md:text-sm";
  const inn = "flex-1 min-w-0 bg-transparent py-2.5 text-[1rem] md:text-sm text-[var(--foreground)] focus:outline-none";
  const sendKnapp = (
    <button
      type="submit"
      form="skriv-epost"
      disabled={laster || lasterOpp}
      aria-label="Send"
      title="Send"
      className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-[var(--accent)] text-white disabled:opacity-50 shrink-0"
    >
      <ArrowUp className="w-5 h-5" strokeWidth={2.5} aria-hidden="true" />
    </button>
  );

  return (
    <div
      className={`relative min-h-full bg-[var(--card)] pb-24 md:pb-10 ${drar ? "ring-2 ring-inset ring-[var(--accent)]" : ""}`}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDrar(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDrar(false);
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDrar(false);
        leggVed(e.dataTransfer.files);
      }}
    >
      {/* Linjen øverst: Avbryt, tittel og send, som i Mail. */}
      <div className="sticky top-14 md:top-0 z-20 grid grid-cols-[1fr_auto_1fr] items-center gap-2 h-12 px-3 md:px-4 bg-[var(--card)]/95 backdrop-blur-md border-b border-[var(--border)]">
        <Link href={avbryt} onClick={avbrytKlikk} className="justify-self-start px-1 py-2 text-[1.0625rem] md:text-sm text-[var(--accent)]">
          Avbryt
        </Link>
        <h1 className="text-[1.0625rem] md:text-base font-semibold text-[var(--foreground)] truncate">{TITLER[modus]}</h1>
        <span className="justify-self-end flex items-center gap-2">
          {laster ? <span className="text-xs text-[var(--muted)]">Sender…</span> : lasterOpp && <span className="text-xs text-[var(--muted)]">Laster opp…</span>}
          {sendKnapp}
        </span>
      </div>

      <form id="skriv-epost" onSubmit={send}>
        {gjenopprettet && (
          <p className="px-4 md:px-6 py-2 text-xs text-[var(--muted)] bg-[var(--surface)] border-b border-[var(--border)]">
            Utkastet ditt er hentet fram igjen.{" "}
            <button
              type="button"
              className="text-[var(--accent)] hover:underline"
              onClick={() => {
                forkast();
                ryddVedlegg();
                setVedlegg([]);
                setFelt(start);
                meldingsfelt.current?.settInnhold(start.tekst);
                setGjenopprettet(false);
              }}
            >
              Start på nytt
            </button>
          </p>
        )}

        <div className={rad}>
          <label htmlFor="epost-til" className={etikett}>Til:</label>
          <Adressefelt
            id="epost-til"
            verdi={felt.til}
            onEndre={(v) => sett("til", v)}
            autoFocus={modus === "ny" || modus === "videresend"}
            className={inn}
            kontakter={kontakter}
          />
          {!visKopi && (
            <button type="button" onClick={() => setVisKopi(true)} className="shrink-0 text-sm text-[var(--accent)]">
              Kopi
            </button>
          )}
        </div>
        {visKopi && (
          <div className={rad}>
            <label htmlFor="epost-kopi" className={etikett}>Kopi:</label>
            <Adressefelt id="epost-kopi" verdi={felt.kopi} onEndre={(v) => sett("kopi", v)} className={inn} kontakter={kontakter} />
          </div>
        )}
        <div className={rad}>
          <label htmlFor="epost-fra" className={etikett}>Fra:</label>
          {grunnlag || postkasser.length < 2 ? (
            <span className={`${inn} truncate text-[var(--muted)]`}>{fra.navn} &lt;{fra.adresse}&gt;</span>
          ) : (
            <select id="epost-fra" value={postkasseId} onChange={(e) => setPostkasseId(Number(e.target.value))} className={`${inn} appearance-none`}>
              {postkasser.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.navn} &lt;{p.adresse}&gt;
                </option>
              ))}
            </select>
          )}
        </div>
        <div className={rad}>
          <label htmlFor="epost-emne" className={etikett}>Emne:</label>
          <input id="epost-emne" value={felt.emne} onChange={(e) => sett("emne", e.target.value)} maxLength={300} className={inn} />
        </div>

        {feil && (
          <p role="alert" className="mx-4 md:mx-6 mt-3 px-3 py-2 rounded-lg text-sm bg-red-50 text-red-700 dark:bg-red-400/10 dark:text-red-300">
            {feil}
          </p>
        )}

        <Meldingsfelt ref={meldingsfelt} start={start.tekst} onEndre={settTekst} autoFocus={modus !== "ny" && modus !== "videresend"} />

        {/* Verktøy under meldingen: vedlegg og lenke. */}
        <div className="flex items-center gap-1 px-2 md:px-4 pb-2">
          <input
            ref={filvelger}
            type="file"
            multiple
            className="hidden"
            onChange={(e) => {
              leggVed(e.target.files);
              e.target.value = "";
            }}
          />
          <button
            type="button"
            onClick={() => filvelger.current?.click()}
            className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-sm text-[var(--accent)] hover:bg-[var(--surface)]"
          >
            <Paperclip className="w-4 h-4" aria-hidden="true" />
            Legg ved
          </button>
          <button
            type="button"
            // Markeringen i meldingen skal ikke forsvinne når knappen trykkes.
            onPointerDown={(e) => e.preventDefault()}
            onClick={() => meldingsfelt.current?.lenke()}
            title="Legg til lenke (⌘K)"
            className="inline-flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-sm text-[var(--accent)] hover:bg-[var(--surface)]"
          >
            <Link2 className="w-4 h-4" aria-hidden="true" />
            Lenke
          </button>
          {(vedlegg.length > 0 || videresendte.length > 0) && (
            <span className={`ml-auto pr-2 text-xs ${totalt > MAKS_VEDLEGG_TOTALT ? "text-red-600 dark:text-red-400" : "text-[var(--muted)]"}`}>
              {storrelse(totalt)} av 25 MB
            </span>
          )}
        </div>

        {(vedlegg.length > 0 || (grunnlag?.vedlegg.length ?? 0) > 0) && (
          <ul className="px-4 md:px-6 pb-4 grid grid-cols-1 sm:grid-cols-2 gap-2" aria-label="Vedlegg">
            {grunnlag?.vedlegg.map((v) => {
              const med = !utenVedlegg.includes(v.id);
              return (
                <li key={`v-${v.id}`} className={`flex items-center gap-2 min-w-0 pl-3 pr-1 py-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] ${med ? "" : "opacity-50"}`}>
                  <Paperclip className="w-4 h-4 shrink-0 text-[var(--muted)]" aria-hidden="true" />
                  <span className={`min-w-0 flex-1 truncate text-sm text-[var(--foreground)] ${med ? "" : "line-through"}`}>{v.filnavn}</span>
                  <span className="shrink-0 text-xs text-[var(--muted)]">{storrelse(v.storrelse)}</span>
                  <button
                    type="button"
                    onClick={() => setUtenVedlegg((l) => (med ? [...l, v.id] : l.filter((x) => x !== v.id)))}
                    aria-label={med ? `Ikke send ${v.filnavn}` : `Send ${v.filnavn} likevel`}
                    className="shrink-0 w-8 h-8 inline-flex items-center justify-center rounded-md text-[var(--muted)] hover:text-[var(--foreground)]"
                  >
                    {med ? <X className="w-4 h-4" aria-hidden="true" /> : <span className="text-xs text-[var(--accent)]">Angre</span>}
                  </button>
                </li>
              );
            })}
            {vedlegg.map((v) => (
              <li key={v.nokkel} className={`relative overflow-hidden flex items-center gap-2 min-w-0 pl-3 pr-1 py-1.5 rounded-lg border bg-[var(--surface)] ${v.feil ? "border-red-400" : "border-[var(--border)]"}`}>
                {!v.sti && !v.feil && (
                  <span aria-hidden="true" className="absolute left-0 bottom-0 h-0.5 bg-[var(--accent)] transition-[width]" style={{ width: `${v.fremdrift}%` }} />
                )}
                <Paperclip className="w-4 h-4 shrink-0 text-[var(--muted)]" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm text-[var(--foreground)]">{v.filnavn}</span>
                  {v.feil ? (
                    <span className="block text-xs text-red-600 dark:text-red-400">{v.feil}</span>
                  ) : !v.sti ? (
                    <span className="block text-xs text-[var(--muted)]">Laster opp … {v.fremdrift} %</span>
                  ) : null}
                </span>
                <span className="shrink-0 text-xs text-[var(--muted)]">{storrelse(v.storrelse)}</span>
                <button
                  type="button"
                  onClick={() => fjernVedlegg(v)}
                  aria-label={`Fjern ${v.filnavn}`}
                  className="shrink-0 w-8 h-8 inline-flex items-center justify-center rounded-md text-[var(--muted)] hover:text-[var(--foreground)]"
                >
                  <X className="w-4 h-4" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}

        <div className="px-4 md:px-6 space-y-4">
          {signatur && (
            <div>
              {brukSignatur && (
                <pre className="whitespace-pre-wrap font-sans text-[0.95rem] md:text-sm leading-relaxed text-[var(--muted)]">
                  {lagSignatur(signatur, fra.adresse)}
                </pre>
              )}
              <label className="mt-2 inline-flex items-center gap-2 text-sm text-[var(--muted)]">
                <input type="checkbox" checked={brukSignatur} onChange={(e) => setBrukSignatur(e.target.checked)} className="w-4 h-4 accent-[var(--accent)]" />
                Signatur
              </label>
              <Link href="/admin/profil" className="ml-3 text-xs text-[var(--accent)] hover:underline">Endre</Link>
            </div>
          )}

          {grunnlag && (
            <div>
              {grunnlag.type !== "videresend" && (
                <label className="inline-flex items-center gap-2 text-sm text-[var(--muted)] mb-2">
                  <input type="checkbox" checked={medOriginal} onChange={(e) => setMedOriginal(e.target.checked)} className="w-4 h-4 accent-[var(--accent)]" />
                  Ta med e-posten du svarer på
                </label>
              )}
              {(medOriginal || grunnlag.type === "videresend") && (
                <pre className="whitespace-pre-wrap break-words font-sans text-[0.95rem] md:text-sm leading-relaxed text-[var(--muted)] border-l-2 border-[var(--accent)]/50 pl-3 max-h-[60vh] overflow-y-auto">
                  {grunnlag.original}
                </pre>
              )}
            </div>
          )}
        </div>
      </form>

      {sporAvbryt && (
        <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Utkast">
          <button type="button" aria-label="Fortsett å skrive" onClick={() => setSporAvbryt(false)} className="absolute inset-0 bg-black/40 ark-inn-bakgrunn" />
          <div className="absolute inset-x-2 bottom-2 md:inset-x-auto md:left-1/2 md:-translate-x-1/2 md:bottom-8 md:w-80 pb-[env(safe-area-inset-bottom)] space-y-2 ark-inn">
            <div className="rounded-2xl bg-[var(--card)] overflow-hidden divide-y divide-[var(--border)] shadow-xl">
              <button
                type="button"
                onClick={() => {
                  forkast();
                  ryddVedlegg();
                  router.push(avbryt);
                }}
                className="w-full py-3.5 text-[1.0625rem] text-red-600 dark:text-red-400"
              >
                Slett utkast
              </button>
              <button type="button" onClick={() => router.push(avbryt)} className="w-full py-3.5 text-[1.0625rem] text-[var(--accent)]">
                Behold utkast
              </button>
            </div>
            <button type="button" onClick={() => setSporAvbryt(false)} className="w-full rounded-2xl bg-[var(--card)] py-3.5 text-[1.0625rem] font-semibold text-[var(--accent)] shadow-xl">
              Fortsett å skrive
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
