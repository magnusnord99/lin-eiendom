"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowUp, Paperclip } from "lucide-react";
import { lagSignatur, type Signaturinfo } from "@/lib/signatur";
import { sendNyEpostAction, sendSvarAction } from "../actions";

type Postkasse = { id: number; navn: string; adresse: string };

export type Svargrunnlag = {
  epostId: number;
  type: "svar" | "svarAlle" | "videresend";
  // Teksten som legges under: sitatet eller den videresendte e-posten.
  original: string;
  vedlegg: string[];
};

// Adressefelt som vokser med innholdet, så alle mottakerne synes. Enter sender ikke og gir ikke ny linje.
function Adressefelt({ id, verdi, onEndre, autoFocus, className }: { id: string; verdi: string; onEndre: (v: string) => void; autoFocus?: boolean; className: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const t = ref.current;
    if (!t) return;
    t.style.height = "auto";
    t.style.height = `${t.scrollHeight}px`;
  }, [verdi]);
  return (
    <textarea
      ref={ref}
      id={id}
      rows={1}
      value={verdi}
      onChange={(e) => onEndre(e.target.value.replace(/\n/g, " "))}
      onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
      autoFocus={autoFocus}
      autoComplete="email"
      autoCapitalize="off"
      autoCorrect="off"
      spellCheck={false}
      inputMode="email"
      className={`${className} resize-none overflow-y-auto leading-snug max-h-[6.5rem] focus:max-h-[40vh]`}
    />
  );
}

const TITLER = { ny: "Ny e-post", svar: "Svar", svarAlle: "Svar alle", videresend: "Videresend" } as const;

type Utkast = { til: string; kopi: string; emne: string; tekst: string };

export default function Skriv({
  postkasser,
  valgtPostkasse,
  signatur,
  grunnlag,
  start,
  avbryt,
}: {
  postkasser: Postkasse[];
  valgtPostkasse: number;
  signatur: Signaturinfo | null;
  grunnlag: Svargrunnlag | null;
  start: Utkast;
  // Hvor «Avbryt» går.
  avbryt: string;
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
  const tekstfelt = useRef<HTMLTextAreaElement>(null);
  const endret = useRef(false);

  // Et utkast som ble liggende (f.eks. fordi telefonen låste seg), hentes fram igjen.
  useEffect(() => {
    try {
      const lagret = localStorage.getItem(utkastNokkel);
      if (lagret) {
        const u = JSON.parse(lagret) as Utkast;
        if (u.tekst?.trim() || u.emne !== start.emne || u.til !== start.til) {
          setFelt(u);
          if (u.kopi) setVisKopi(true);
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
        localStorage.setItem(utkastNokkel, JSON.stringify(felt));
      } catch {
        // Fullt lager: utkastet lagres bare ikke.
      }
    }, 400);
    return () => window.clearTimeout(tid);
  }, [felt, utkastNokkel]);

  // Tekstfeltet vokser med innholdet, så hele e-posten ruller som én side.
  useLayoutEffect(() => {
    const t = tekstfelt.current;
    if (!t) return;
    t.style.height = "auto";
    t.style.height = `${Math.max(t.scrollHeight, 192)}px`;
  }, [felt.tekst]);

  useEffect(() => {
    if (modus !== "ny" && modus !== "videresend") tekstfelt.current?.focus({ preventScroll: true });
  }, [modus]);

  function sett(navn: keyof Utkast, verdi: string) {
    endret.current = true;
    setFelt((f) => ({ ...f, [navn]: verdi }));
  }

  function forkast() {
    try {
      localStorage.removeItem(utkastNokkel);
    } catch {
      // Ingenting å gjøre.
    }
  }

  const harInnhold = felt.tekst.trim() !== "" || (modus === "ny" && (felt.til.trim() !== "" || felt.emne.trim() !== ""));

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
    if (modus === "ny" && !felt.emne.trim() && !window.confirm("E-posten har ikke noe emne. Vil du sende den likevel?")) return;
    setLaster(true);
    setFeil("");
    try {
      const kopi = visKopi ? felt.kopi : "";
      const resultat = grunnlag
        ? await sendSvarAction({ epostId: grunnlag.epostId, type: grunnlag.type, til: felt.til, kopi, emne: felt.emne, tekst: felt.tekst, nokkel, medSignatur: brukSignatur, medOriginal })
        : await sendNyEpostAction({ postkasseId, til: felt.til, kopi, emne: felt.emne, tekst: felt.tekst, nokkel, medSignatur: brukSignatur });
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
      disabled={laster}
      aria-label="Send"
      title="Send"
      className="inline-flex items-center justify-center w-9 h-9 rounded-full bg-[var(--accent)] text-white disabled:opacity-50 shrink-0"
    >
      <ArrowUp className="w-5 h-5" strokeWidth={2.5} aria-hidden="true" />
    </button>
  );

  return (
    <div className="min-h-full bg-[var(--card)] pb-24 md:pb-10">
      {/* Linjen øverst: Avbryt, tittel og send, som i Mail. */}
      <div className="sticky top-14 md:top-0 z-20 grid grid-cols-[1fr_auto_1fr] items-center gap-2 h-12 px-3 md:px-4 bg-[var(--card)]/95 backdrop-blur-md border-b border-[var(--border)]">
        <Link href={avbryt} onClick={avbrytKlikk} className="justify-self-start px-1 py-2 text-[1.0625rem] md:text-sm text-[var(--accent)]">
          Avbryt
        </Link>
        <h1 className="text-[1.0625rem] md:text-base font-semibold text-[var(--foreground)] truncate">{TITLER[modus]}</h1>
        <span className="justify-self-end flex items-center gap-2">
          {laster && <span className="text-xs text-[var(--muted)]">Sender…</span>}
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
                setFelt(start);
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
            <Adressefelt id="epost-kopi" verdi={felt.kopi} onEndre={(v) => sett("kopi", v)} className={inn} />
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

        <label htmlFor="epost-tekst" className="sr-only">Melding</label>
        <textarea
          id="epost-tekst"
          ref={tekstfelt}
          value={felt.tekst}
          onChange={(e) => sett("tekst", e.target.value)}
          className="block w-full resize-none bg-transparent px-4 md:px-6 py-4 text-[1rem] md:text-[0.95rem] leading-relaxed text-[var(--foreground)] focus:outline-none"
        />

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
              {grunnlag.vedlegg.length > 0 && (
                <ul className="mt-3 flex flex-wrap gap-2">
                  {grunnlag.vedlegg.map((v, i) => (
                    <li key={i} className="inline-flex items-center gap-1.5 max-w-full px-2.5 py-1 rounded-md bg-[var(--surface)] border border-[var(--border)] text-sm text-[var(--foreground)]">
                      <Paperclip className="w-3.5 h-3.5 shrink-0 text-[var(--muted)]" aria-hidden="true" />
                      <span className="truncate">{v}</span>
                    </li>
                  ))}
                </ul>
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
