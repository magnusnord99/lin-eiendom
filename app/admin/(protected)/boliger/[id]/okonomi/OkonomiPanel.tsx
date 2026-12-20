"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import {
  LAAN_TYPER, LAAN_TYPE_LABELS, POST_SIKKERHETER, POST_SIKKERHET_LABELS, perManed, erAktiv,
  type LaanInput, type LaanRad, type LaanStatus, type LaanType, type PostInput, type PostPeriode, type PostRad, type PostSikkerhet, type PostType,
} from "@/lib/okonomi";
import { formatHeleKr, tolkBelop } from "@/lib/penger";
import { lagreLaanAction, slettLaanAction, lagrePostAction, slettPostAction, type HandlingResultat } from "./actions";

type LaanSkjema = { navn: string; belop: string; rente: string; type: LaanType; lopetidAar: string; startDato: string; termingebyr: string };
type PostSkjema = {
  type: PostType; navn: string; belop: string; per: PostPeriode;
  fraDato: string; tilDato: string; sikkerhet: PostSikkerhet; notat: string;
};

const UVENTET = "Noe gikk galt. Prøv igjen.";
const inputKlasse =
  "w-full px-3 py-2 border border-[var(--border)] rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)] focus:border-transparent bg-[var(--card)]";
const labelKlasse = "block text-sm font-medium text-[var(--foreground)] mb-1";
const knappKlasse =
  "px-4 py-2 bg-[var(--primary)] text-white rounded-md text-sm font-semibold hover:bg-[var(--primary-light)] transition-colors disabled:opacity-50";
const kr = (verdi: number) => formatHeleKr(Math.round(verdi));
const prosent = (verdi: number) => `${verdi.toLocaleString("nb-NO", { maximumFractionDigits: 2 })} %`;

function formaterDato(iso: string): string {
  const [aar, maaned, dag] = iso.split("-");
  return `${dag}.${maaned}.${aar}`;
}

function tilLaanInput(skjema: LaanSkjema): LaanInput | string {
  const belop = tolkBelop(skjema.belop);
  if (belop == null || !Number.isInteger(belop)) return "Lånebeløpet må være et helt kronebeløp.";
  const rente = Number(skjema.rente.replace(",", ".").replace("%", "").trim());
  if (skjema.rente.trim() === "" || !Number.isFinite(rente)) return "Renten må være et tall, f.eks. 5,6.";
  const lopetidAar = Number(skjema.lopetidAar);
  if (!Number.isInteger(lopetidAar)) return "Løpetiden må være et helt antall år.";
  const termingebyr = skjema.termingebyr.trim() === "" ? 0 : tolkBelop(skjema.termingebyr);
  if (termingebyr == null || !Number.isInteger(termingebyr)) return "Termingebyret må være et helt kronebeløp.";
  return { navn: skjema.navn, belop, rente, type: skjema.type, lopetidAar, startDato: skjema.startDato, termingebyr };
}

function tilPostInput(skjema: PostSkjema): PostInput | string {
  const belop = tolkBelop(skjema.belop);
  if (belop == null || !Number.isInteger(belop)) return "Beløpet må være et helt kronebeløp.";
  if (skjema.per === "engang" && !skjema.fraDato) return "Velg datoen beløpet kommer.";
  return {
    type: skjema.type, navn: skjema.navn, belop, per: skjema.per,
    fraDato: skjema.fraDato || null,
    tilDato: skjema.per === "engang" ? null : skjema.tilDato || null,
    sikkerhet: skjema.sikkerhet,
    notat: skjema.notat.trim() || null,
  };
}

const PER_LABEL: Record<PostPeriode, string> = { maned: "/ mnd", aar: "/ år", engang: "én gang" };

// Når posten gjelder, i klartekst. Tom streng for en løpende post uten datoer.
function periodeTekst(post: PostRad, iDag: string): string {
  if (post.per === "engang") return post.fraDato ? `${post.fraDato < iDag ? "kom" : "kommer"} ${formaterDato(post.fraDato)}` : "";
  const deler: string[] = [];
  if (post.fraDato) deler.push(`${post.fraDato > iDag ? "starter" : "fra"} ${formaterDato(post.fraDato)}`);
  if (post.tilDato) deler.push(`${post.tilDato < iDag ? "sluttet" : "til"} ${formaterDato(post.tilDato)}`);
  return deler.join(" ");
}

export default function OkonomiPanel({
  eiendomId,
  iDag,
  laan,
  poster,
}: {
  eiendomId: number;
  iDag: string;
  laan: Array<LaanRad & { status: LaanStatus }>;
  poster: PostRad[];
}) {
  const router = useRouter();
  const tomtLaan: LaanSkjema = { navn: "", belop: "", rente: "", type: "annuitet", lopetidAar: "25", startDato: iDag, termingebyr: "" };
  const tomPost = (type: PostType): PostSkjema => ({ type, navn: "", belop: "", per: "maned", fraDato: "", tilDato: "", sikkerhet: "avtalt", notat: "" });

  const [laanSkjema, setLaanSkjema] = useState<LaanSkjema>(tomtLaan);
  const [laanId, setLaanId] = useState<number | null>(null);
  const [laanFeil, setLaanFeil] = useState("");
  const [postSkjema, setPostSkjema] = useState<PostSkjema>(tomPost("inntekt"));
  const [postId, setPostId] = useState<number | null>(null);
  const [postFeil, setPostFeil] = useState("");
  const [laster, setLaster] = useState(false);

  async function kjor(handling: () => Promise<HandlingResultat>, settFeil: (feil: string) => void, etter: () => void) {
    setLaster(true);
    settFeil("");
    try {
      const resultat = await handling();
      if (resultat.ok) {
        etter();
        router.refresh();
      } else {
        settFeil(resultat.feilmelding);
      }
    } catch {
      settFeil(UVENTET);
    } finally {
      setLaster(false);
    }
  }

  function lagreLaan(e: React.FormEvent) {
    e.preventDefault();
    const input = tilLaanInput(laanSkjema);
    if (typeof input === "string") return setLaanFeil(input);
    void kjor(() => lagreLaanAction(eiendomId, laanId, input), setLaanFeil, () => {
      setLaanId(null);
      setLaanSkjema(tomtLaan);
    });
  }

  function lagrePost(e: React.FormEvent) {
    e.preventDefault();
    const input = tilPostInput(postSkjema);
    if (typeof input === "string") return setPostFeil(input);
    void kjor(() => lagrePostAction(eiendomId, postId, input), setPostFeil, () => {
      setPostId(null);
      setPostSkjema(tomPost(postSkjema.type));
    });
  }

  const inntekter = poster.filter((p) => p.type === "inntekt");
  const kostnader = poster.filter((p) => p.type === "kostnad");

  function Postliste({ tittel, rader, tom }: { tittel: string; rader: PostRad[]; tom: string }) {
    return (
      <div className="min-w-0">
        <div className="flex items-baseline justify-between gap-3 mb-1">
          <h3 className="text-sm font-semibold text-[var(--foreground)]">{tittel}</h3>
          <span className="text-sm tabular-nums text-[var(--muted)]">{kr(rader.filter((p) => erAktiv(p, iDag)).reduce((sum, p) => sum + perManed(p), 0))} / mnd nå</span>
        </div>
        {rader.length === 0 ? (
          <p className="text-sm text-[var(--muted)] py-2">{tom}</p>
        ) : (
          <ul className="divide-y divide-[var(--border)]">
            {rader.map((post) => {
              const periode = periodeTekst(post, iDag);
              const lopende = erAktiv(post, iDag);
              const detaljer = [periode, post.sikkerhet !== "avtalt" ? POST_SIKKERHET_LABELS[post.sikkerhet].toLowerCase() : "", post.notat ?? ""].filter(Boolean);
              return (
              <li key={post.id} className={`py-2 flex items-center justify-between gap-3 text-sm ${postId === post.id ? "bg-[var(--surface)] -mx-2 px-2 rounded" : ""}`}>
                <span className="min-w-0">
                  <span className={`block truncate ${lopende ? "text-[var(--foreground)]" : "text-[var(--muted)]"}`}>{post.navn}</span>
                  {detaljer.length > 0 && <span className="block text-xs text-[var(--muted)] truncate">{detaljer.join(" · ")}</span>}
                </span>
                <span className="flex items-center gap-3 shrink-0">
                  <span className={`tabular-nums ${lopende ? "" : "text-[var(--muted)]"}`}>
                    {kr(post.belop)} {PER_LABEL[post.per]}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setPostId(post.id);
                      setPostSkjema({
                        type: post.type, navn: post.navn, belop: String(post.belop), per: post.per,
                        fraDato: post.fraDato ?? "", tilDato: post.tilDato ?? "", sikkerhet: post.sikkerhet, notat: post.notat ?? "",
                      });
                      setPostFeil("");
                    }}
                    className="text-[var(--primary-text)] hover:underline"
                  >
                    Endre
                  </button>
                  <button
                    type="button"
                    disabled={laster}
                    onClick={() => {
                      if (window.confirm(`Slette «${post.navn}»?`)) void kjor(() => slettPostAction(eiendomId, post.id), setPostFeil, () => setPostId(null));
                    }}
                    className="text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 disabled:opacity-50"
                  >
                    Slett
                  </button>
                </span>
              </li>
              );
            })}
          </ul>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <section className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-6 space-y-5">
        <h2 className="font-semibold text-[var(--foreground)]">Lån</h2>
        {laan.length === 0 ? (
          <p className="text-sm text-[var(--muted)]">Ingen lån lagt inn på denne boligen.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm whitespace-nowrap">
              <thead>
                <tr className="text-left text-xs text-[var(--muted)]">
                  <th className="py-1.5 pr-4 font-medium">Lån</th>
                  <th className="py-1.5 px-2 font-medium text-right">Rente</th>
                  <th className="py-1.5 px-2 font-medium text-right">Restgjeld</th>
                  <th className="py-1.5 px-2 font-medium text-right">Renter / mnd</th>
                  <th className="py-1.5 px-2 font-medium text-right">Avdrag / mnd</th>
                  <th className="py-1.5 px-2 font-medium text-right">Terminbeløp</th>
                  <th className="py-1.5 pl-2" />
                </tr>
              </thead>
              <tbody>
                {laan.map((l) => (
                  <tr key={l.id} className={`border-t border-[var(--border)] ${laanId === l.id ? "bg-[var(--surface)]" : ""}`}>
                    <td className="py-2 pr-4">
                      <span className="font-medium text-[var(--foreground)]">{l.navn}</span>
                      <span className="block text-xs text-[var(--muted)]">
                        {LAAN_TYPE_LABELS[l.type]} · {kr(l.belop)} over {l.lopetidAar} år fra {formaterDato(l.startDato)}
                        {l.type !== "avdragsfri" ? ` · ${l.status.terminerBetalt} av ${l.status.terminerTotalt} terminer` : ""}
                      </span>
                    </td>
                    <td className="py-2 px-2 text-right tabular-nums">{prosent(l.rente)}</td>
                    <td className="py-2 px-2 text-right tabular-nums">{kr(l.status.restgjeld)}</td>
                    <td className="py-2 px-2 text-right tabular-nums">{kr(l.status.renter)}</td>
                    <td className="py-2 px-2 text-right tabular-nums">{kr(l.status.avdrag)}</td>
                    <td className="py-2 px-2 text-right tabular-nums font-semibold">{kr(l.status.terminbelop)}</td>
                    <td className="py-2 pl-2 text-right">
                      <button
                        type="button"
                        onClick={() => {
                          setLaanId(l.id);
                          setLaanSkjema({
                            navn: l.navn, belop: String(l.belop), rente: String(l.rente).replace(".", ","), type: l.type,
                            lopetidAar: String(l.lopetidAar), startDato: l.startDato, termingebyr: l.termingebyr ? String(l.termingebyr) : "",
                          });
                          setLaanFeil("");
                        }}
                        className="text-[var(--primary-text)] hover:underline mr-3"
                      >
                        Endre
                      </button>
                      <button
                        type="button"
                        disabled={laster}
                        onClick={() => {
                          if (window.confirm(`Slette lånet «${l.navn}»?`)) void kjor(() => slettLaanAction(eiendomId, l.id), setLaanFeil, () => setLaanId(null));
                        }}
                        className="text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 disabled:opacity-50"
                      >
                        Slett
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <form onSubmit={lagreLaan} className="border-t border-[var(--border)] pt-5 space-y-4">
          <h3 className="text-sm font-semibold text-[var(--foreground)]">{laanId != null ? "Endre lån" : "Nytt lån"}</h3>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div className="col-span-2">
              <label className={labelKlasse} htmlFor="laan-navn">Navn / långiver *</label>
              <input id="laan-navn" required value={laanSkjema.navn} onChange={(e) => setLaanSkjema({ ...laanSkjema, navn: e.target.value })} className={inputKlasse} placeholder="F.eks. Boliglån Sparebanken" />
            </div>
            <div>
              <label className={labelKlasse} htmlFor="laan-belop">Lånebeløp (kr) *</label>
              <input id="laan-belop" required inputMode="numeric" value={laanSkjema.belop} onChange={(e) => setLaanSkjema({ ...laanSkjema, belop: e.target.value })} className={inputKlasse} />
            </div>
            <div>
              <label className={labelKlasse} htmlFor="laan-rente">Rente (% per år) *</label>
              <input id="laan-rente" required inputMode="decimal" value={laanSkjema.rente} onChange={(e) => setLaanSkjema({ ...laanSkjema, rente: e.target.value })} className={inputKlasse} placeholder="F.eks. 5,6" />
            </div>
            <div>
              <label className={labelKlasse} htmlFor="laan-type">Type</label>
              <select id="laan-type" value={laanSkjema.type} onChange={(e) => setLaanSkjema({ ...laanSkjema, type: e.target.value as LaanType })} className={inputKlasse}>
                {LAAN_TYPER.map((t) => (
                  <option key={t} value={t}>{LAAN_TYPE_LABELS[t]}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelKlasse} htmlFor="laan-lopetid">Løpetid (år) *</label>
              <input id="laan-lopetid" required inputMode="numeric" value={laanSkjema.lopetidAar} onChange={(e) => setLaanSkjema({ ...laanSkjema, lopetidAar: e.target.value })} className={inputKlasse} />
            </div>
            <div>
              <label className={labelKlasse} htmlFor="laan-start">Utbetalt dato *</label>
              <input id="laan-start" type="date" required value={laanSkjema.startDato} onChange={(e) => setLaanSkjema({ ...laanSkjema, startDato: e.target.value })} className={inputKlasse} />
            </div>
            <div>
              <label className={labelKlasse} htmlFor="laan-gebyr">Termingebyr (kr / mnd)</label>
              <input id="laan-gebyr" inputMode="numeric" value={laanSkjema.termingebyr} onChange={(e) => setLaanSkjema({ ...laanSkjema, termingebyr: e.target.value })} className={inputKlasse} placeholder="0" />
            </div>
          </div>
          {laanFeil && <p role="alert" className="text-red-600 dark:text-red-400 text-sm">{laanFeil}</p>}
          <div>
            <button type="submit" disabled={laster} className={knappKlasse}>
              {laster ? "Lagrer..." : laanId != null ? "Lagre endringer" : "Legg til lån"}
            </button>
            {laanId != null && (
              <button type="button" onClick={() => { setLaanId(null); setLaanSkjema(tomtLaan); setLaanFeil(""); }} className="ml-3 text-sm text-[var(--muted)] hover:text-[var(--foreground)]">
                Avbryt
              </button>
            )}
          </div>
        </form>
      </section>

      <section className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-6 space-y-5">
        <div>
          <h2 className="font-semibold text-[var(--foreground)]">Inntekter og kostnader</h2>
          <p className="text-sm text-[var(--muted)] mt-1">
            Legg inn både det som løper nå og det dere venter, f.eks. leie fra den dagen leiligheten er ferdig. Poster som ikke har startet vises i grått og regnes med i prognosen fra datoen sin.
          </p>
        </div>
        <div className="grid md:grid-cols-2 gap-8">
          <Postliste tittel="Inntekter" rader={inntekter} tom="Ingen inntekter lagt inn, f.eks. leie eller forventet leie." />
          <Postliste tittel="Driftskostnader" rader={kostnader} tom="Ingen kostnader lagt inn, f.eks. forsikring, kommunale avgifter og strøm." />
        </div>

        <form onSubmit={lagrePost} className="border-t border-[var(--border)] pt-5 space-y-4">
          <h3 className="text-sm font-semibold text-[var(--foreground)]">{postId != null ? "Endre post" : "Ny post"}</h3>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div>
              <label className={labelKlasse} htmlFor="post-type">Type</label>
              <select id="post-type" value={postSkjema.type} onChange={(e) => setPostSkjema({ ...postSkjema, type: e.target.value as PostType })} className={inputKlasse}>
                <option value="inntekt">Inntekt</option>
                <option value="kostnad">Driftskostnad</option>
              </select>
            </div>
            <div>
              <label className={labelKlasse} htmlFor="post-navn">Hva *</label>
              <input id="post-navn" required value={postSkjema.navn} onChange={(e) => setPostSkjema({ ...postSkjema, navn: e.target.value })} className={inputKlasse} placeholder={postSkjema.type === "inntekt" ? "F.eks. Leie hybel" : "F.eks. Forsikring"} />
            </div>
            <div>
              <label className={labelKlasse} htmlFor="post-belop">Beløp (kr) *</label>
              <input id="post-belop" required inputMode="numeric" value={postSkjema.belop} onChange={(e) => setPostSkjema({ ...postSkjema, belop: e.target.value })} className={inputKlasse} />
            </div>
            <div>
              <label className={labelKlasse} htmlFor="post-per">Hvor ofte</label>
              <select id="post-per" value={postSkjema.per} onChange={(e) => setPostSkjema({ ...postSkjema, per: e.target.value as PostPeriode })} className={inputKlasse}>
                <option value="maned">Per måned</option>
                <option value="aar">Per år</option>
                <option value="engang">Én gang</option>
              </select>
            </div>
            <div>
              <label className={labelKlasse} htmlFor="post-fra">{postSkjema.per === "engang" ? "Dato *" : "Fra dato"}</label>
              <input id="post-fra" type="date" required={postSkjema.per === "engang"} value={postSkjema.fraDato} onChange={(e) => setPostSkjema({ ...postSkjema, fraDato: e.target.value })} className={inputKlasse} />
              {postSkjema.per !== "engang" && <p className="text-xs text-[var(--muted)] mt-1">Tom = løper allerede</p>}
            </div>
            {postSkjema.per !== "engang" && (
              <div>
                <label className={labelKlasse} htmlFor="post-til">Til dato</label>
                <input id="post-til" type="date" value={postSkjema.tilDato} min={postSkjema.fraDato || undefined} onChange={(e) => setPostSkjema({ ...postSkjema, tilDato: e.target.value })} className={inputKlasse} />
                <p className="text-xs text-[var(--muted)] mt-1">Tom = uten sluttdato</p>
              </div>
            )}
            <div>
              <label className={labelKlasse} htmlFor="post-sikkerhet">Hvor sikkert</label>
              <select id="post-sikkerhet" value={postSkjema.sikkerhet} onChange={(e) => setPostSkjema({ ...postSkjema, sikkerhet: e.target.value as PostSikkerhet })} className={inputKlasse}>
                {POST_SIKKERHETER.map((sikkerhet) => (
                  <option key={sikkerhet} value={sikkerhet}>{POST_SIKKERHET_LABELS[sikkerhet]}</option>
                ))}
              </select>
            </div>
            <div className="col-span-2 md:col-span-4">
              <label className={labelKlasse} htmlFor="post-notat">Notat</label>
              <input id="post-notat" maxLength={500} value={postSkjema.notat} onChange={(e) => setPostSkjema({ ...postSkjema, notat: e.target.value })} className={inputKlasse} placeholder="F.eks. forutsetter at badet er ferdig i februar" />
            </div>
          </div>
          {postFeil && <p role="alert" className="text-red-600 dark:text-red-400 text-sm">{postFeil}</p>}
          <div>
            <button type="submit" disabled={laster} className={knappKlasse}>
              {laster ? "Lagrer..." : postId != null ? "Lagre endringer" : "Legg til"}
            </button>
            {postId != null && (
              <button type="button" onClick={() => { setPostId(null); setPostSkjema(tomPost(postSkjema.type)); setPostFeil(""); }} className="ml-3 text-sm text-[var(--muted)] hover:text-[var(--foreground)]">
                Avbryt
              </button>
            )}
          </div>
        </form>
      </section>
    </div>
  );
}
