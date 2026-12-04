"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { BudsjettDelprosjekt } from "@/lib/budsjett";
import { DELPROSJEKT_STATUSER, DELPROSJEKT_STATUS_LABELS, delprosjektStatusLabel } from "@/lib/delprosjekt";
import { formatHeleKr, formatKr, tolkBelop } from "@/lib/penger";
import {
  opprettBudsjettpostAction,
  oppdaterBudsjettpostAction,
  slettBudsjettpostAction,
  oppdaterDelprosjektAction,
} from "./actions";

const inputKlasse =
  "w-full px-2 py-1.5 border border-[var(--border)] rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)] focus:border-transparent bg-[var(--card)]";
const antallFormat = new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 2 });

type PostUtkast = { kategori: string; beskrivelse: string; pris: string; antall: string };
const TOM_POST: PostUtkast = { kategori: "", beskrivelse: "", pris: "", antall: "1" };

function tolkPost(utkast: PostUtkast): { kategori: string; beskrivelse: string; pris: number; antall: number } | null {
  const pris = tolkBelop(utkast.pris);
  const antall = tolkBelop(utkast.antall);
  if (pris == null || antall == null) return null;
  return { kategori: utkast.kategori, beskrivelse: utkast.beskrivelse, pris, antall };
}

function PostFelter({
  utkast,
  settUtkast,
  kategoriListeId,
}: {
  utkast: PostUtkast;
  settUtkast: (utkast: PostUtkast) => void;
  kategoriListeId: string;
}) {
  return (
    <>
      <input
        aria-label="Post"
        list={kategoriListeId}
        value={utkast.kategori}
        onChange={(e) => settUtkast({ ...utkast, kategori: e.target.value })}
        className={inputKlasse}
        placeholder="Post, f.eks. Gulv"
      />
      <input
        aria-label="Beskrivelse"
        value={utkast.beskrivelse}
        onChange={(e) => settUtkast({ ...utkast, beskrivelse: e.target.value })}
        className={inputKlasse}
        placeholder="Beskrivelse, f.eks. Laminat"
      />
      <input
        aria-label="Pris"
        inputMode="decimal"
        value={utkast.pris}
        onChange={(e) => settUtkast({ ...utkast, pris: e.target.value })}
        className={`${inputKlasse} text-right`}
        placeholder="Pris"
      />
      <input
        aria-label="Antall"
        inputMode="decimal"
        value={utkast.antall}
        onChange={(e) => settUtkast({ ...utkast, antall: e.target.value })}
        className={`${inputKlasse} text-right`}
        placeholder="Antall"
      />
    </>
  );
}

function DelprosjektKort({ eiendomId, delprosjekt }: { eiendomId: number; delprosjekt: BudsjettDelprosjekt }) {
  const router = useRouter();
  const [nyPost, setNyPost] = useState<PostUtkast>(TOM_POST);
  const [redigerId, setRedigerId] = useState<number | null>(null);
  const [redigerUtkast, setRedigerUtkast] = useState<PostUtkast>(TOM_POST);
  const [redigerHode, setRedigerHode] = useState(false);
  const [hode, setHode] = useState({ navn: delprosjekt.navn, status: delprosjekt.status, budsjett: delprosjekt.budsjett?.toString() ?? "" });
  const [laster, setLaster] = useState(false);
  const [feil, setFeil] = useState("");

  const listeId = `poster-${delprosjekt.id}`;
  const rest = delprosjekt.budsjett != null ? delprosjekt.budsjett - delprosjekt.faktisk : null;

  async function kjor(handling: () => Promise<{ ok: true } | { ok: false; feilmelding: string }>, etter?: () => void) {
    setLaster(true);
    setFeil("");
    try {
      const resultat = await handling();
      if (resultat.ok) {
        etter?.();
        router.refresh();
      } else {
        setFeil(resultat.feilmelding);
      }
    } catch {
      setFeil("Noe gikk galt. Prøv igjen.");
    } finally {
      setLaster(false);
    }
  }

  function leggTil(e: React.FormEvent) {
    e.preventDefault();
    const post = tolkPost(nyPost);
    if (!post) return setFeil("Pris og antall må være tall.");
    void kjor(
      () => opprettBudsjettpostAction({ ...post, eiendomId, delprosjektId: delprosjekt.id }),
      () => setNyPost({ ...TOM_POST, kategori: nyPost.kategori })
    );
  }

  function lagrePost(id: number) {
    const post = tolkPost(redigerUtkast);
    if (!post) return setFeil("Pris og antall må være tall.");
    void kjor(() => oppdaterBudsjettpostAction(id, post), () => setRedigerId(null));
  }

  function slettPost(id: number) {
    if (!window.confirm("Slette denne budsjettposten?")) return;
    void kjor(() => slettBudsjettpostAction(id));
  }

  function lagreHode(e: React.FormEvent) {
    e.preventDefault();
    const budsjett = hode.budsjett.trim() === "" ? null : tolkBelop(hode.budsjett);
    if (hode.budsjett.trim() !== "" && (budsjett == null || !Number.isInteger(budsjett))) {
      return setFeil("Budsjett må være et heltall.");
    }
    void kjor(
      () => oppdaterDelprosjektAction(delprosjekt.id, { navn: hode.navn, status: hode.status, budsjett }),
      () => setRedigerHode(false)
    );
  }

  return (
    <section className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-6">
      {redigerHode ? (
        <form onSubmit={lagreHode} className="grid grid-cols-1 md:grid-cols-[2fr_1fr_1fr_auto] gap-3 items-end mb-5">
          <label className="text-xs text-[var(--muted)]">
            Navn
            <input value={hode.navn} onChange={(e) => setHode({ ...hode, navn: e.target.value })} className={inputKlasse} required />
          </label>
          <label className="text-xs text-[var(--muted)]">
            Status
            <select value={hode.status} onChange={(e) => setHode({ ...hode, status: e.target.value })} className={inputKlasse}>
              {DELPROSJEKT_STATUSER.map((s) => (
                <option key={s} value={s}>{DELPROSJEKT_STATUS_LABELS[s]}</option>
              ))}
            </select>
          </label>
          <label className="text-xs text-[var(--muted)]">
            Budsjett (kr)
            <input
              value={delprosjekt.harPoster ? "Sum av poster" : hode.budsjett}
              onChange={(e) => setHode({ ...hode, budsjett: e.target.value })}
              disabled={delprosjekt.harPoster}
              inputMode="numeric"
              className={`${inputKlasse} disabled:bg-[var(--surface)] disabled:text-[var(--muted)]`}
            />
          </label>
          <div className="flex gap-2">
            <button type="submit" disabled={laster} className="px-3 py-1.5 bg-[var(--primary)] text-white rounded-md text-sm font-semibold disabled:opacity-50">Lagre</button>
            <button type="button" onClick={() => setRedigerHode(false)} className="px-3 py-1.5 text-sm text-[var(--muted)]">Avbryt</button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
          <div>
            <h2 className="font-semibold text-[var(--foreground)]">{delprosjekt.navn}</h2>
            <p className="text-xs text-[var(--muted)]">
              {delprosjektStatusLabel(delprosjekt.status)}
              {delprosjekt.timer > 0 && ` · ${antallFormat.format(delprosjekt.timer)} timer`}
              {" · "}
              <button type="button" onClick={() => setRedigerHode(true)} className="text-[var(--primary-text)] hover:underline">Endre</button>
            </p>
          </div>
          <div className="text-right">
            <p className="text-sm text-[var(--foreground)] tabular-nums">
              <strong>{formatHeleKr(delprosjekt.faktisk)}</strong>
              <span className="text-[var(--muted)]"> brukt av {delprosjekt.budsjett != null ? formatHeleKr(delprosjekt.budsjett) : "–"}</span>
            </p>
            {rest != null && (
              <p className={`text-xs ${rest < 0 ? "text-red-600 dark:text-red-400 font-medium" : "text-[var(--muted)]"}`}>
                {rest < 0 ? `${formatHeleKr(-rest)} over budsjett` : `${formatHeleKr(rest)} igjen`}
              </p>
            )}
          </div>
        </div>
      )}

      {delprosjekt.kategorier.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-[var(--muted)] border-b border-[var(--border)]">
                <th className="py-2 pr-3 font-medium">Post</th>
                <th className="py-2 pr-3 font-medium">Beskrivelse</th>
                <th className="py-2 pr-3 font-medium text-right">Pris</th>
                <th className="py-2 pr-3 font-medium text-right">Antall</th>
                <th className="py-2 pr-3 font-medium text-right">Budsjett</th>
                <th className="py-2 pr-3 font-medium text-right">Brukt</th>
                <th className="py-2 font-medium text-right"><span className="sr-only">Handlinger</span></th>
              </tr>
            </thead>
            {delprosjekt.kategorier.map((kategori) => (
              <tbody key={kategori.kategori} className="border-b border-[var(--border)] last:border-b-0">
                <tr className="bg-[var(--surface)]">
                  <td className="py-2 px-2 font-medium text-[var(--foreground)]" colSpan={4}>
                    {kategori.kategori}
                    {kategori.poster.length === 0 && <span className="text-xs font-normal text-[var(--muted)]"> (ikke budsjettert)</span>}
                  </td>
                  <td className="py-2 pr-3 text-right tabular-nums font-medium">{kategori.poster.length > 0 ? formatHeleKr(kategori.budsjett) : "–"}</td>
                  <td className={`py-2 pr-3 text-right tabular-nums font-medium ${kategori.faktisk > kategori.budsjett && kategori.poster.length > 0 ? "text-red-600 dark:text-red-400" : ""}`}>
                    {kategori.faktisk > 0 ? formatHeleKr(kategori.faktisk) : "–"}
                  </td>
                  <td />
                </tr>
                {kategori.poster.map((post) =>
                  redigerId === post.id ? (
                    <tr key={post.id}>
                      <td colSpan={7} className="py-2">
                        <div className="grid grid-cols-2 md:grid-cols-[1.2fr_2fr_1fr_0.8fr_auto] gap-2 items-center">
                          <PostFelter utkast={redigerUtkast} settUtkast={setRedigerUtkast} kategoriListeId={listeId} />
                          <div className="flex gap-2">
                            <button type="button" disabled={laster} onClick={() => lagrePost(post.id)} className="px-3 py-1.5 bg-[var(--primary)] text-white rounded-md text-sm font-semibold disabled:opacity-50">Lagre</button>
                            <button type="button" onClick={() => setRedigerId(null)} className="px-2 py-1.5 text-sm text-[var(--muted)]">Avbryt</button>
                          </div>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    <tr key={post.id}>
                      <td className="py-2 pr-3" />
                      <td className="py-2 pr-3 text-[var(--foreground)]">{post.beskrivelse}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{formatKr(post.pris)}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{antallFormat.format(post.antall)}</td>
                      <td className="py-2 pr-3 text-right tabular-nums">{formatHeleKr(post.sum)}</td>
                      <td className="py-2 pr-3" />
                      <td className="py-2 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            setRedigerId(post.id);
                            setRedigerUtkast({
                              kategori: kategori.kategori,
                              beskrivelse: post.beskrivelse,
                              pris: String(post.pris).replace(".", ","),
                              antall: String(post.antall).replace(".", ","),
                            });
                          }}
                          className="text-sm text-[var(--primary-text)] hover:underline mr-3"
                        >
                          Endre
                        </button>
                        <button type="button" disabled={laster} onClick={() => slettPost(post.id)} className="text-sm text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 disabled:opacity-50">
                          Slett
                        </button>
                      </td>
                    </tr>
                  )
                )}
              </tbody>
            ))}
          </table>
        </div>
      )}

      <form onSubmit={leggTil} className="grid grid-cols-2 md:grid-cols-[1.2fr_2fr_1fr_0.8fr_auto] gap-2 items-center mt-4">
        <PostFelter utkast={nyPost} settUtkast={setNyPost} kategoriListeId={listeId} />
        <button type="submit" disabled={laster} className="px-3 py-1.5 border border-[var(--primary-text)] text-[var(--primary-text)] rounded-md text-sm font-semibold hover:bg-[var(--surface)] disabled:opacity-50">
          Legg til post
        </button>
      </form>
      <datalist id={listeId}>
        {delprosjekt.kategorier.map((k) => (
          <option key={k.kategori} value={k.kategori} />
        ))}
      </datalist>

      {feil && <p className="text-red-600 dark:text-red-400 text-sm mt-3">{feil}</p>}
    </section>
  );
}

export default function BudsjettPanel({ eiendomId, delprosjekter }: { eiendomId: number; delprosjekter: BudsjettDelprosjekt[] }) {
  if (delprosjekter.length === 0) {
    return (
      <div className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-6">
        <p className="text-sm text-[var(--muted)]">Ingen delprosjekter ennå. Opprett det første nedenfor, og legg så inn budsjettposter på det.</p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {delprosjekter.map((delprosjekt) => (
        <DelprosjektKort key={`${delprosjekt.id}-${delprosjekt.navn}-${delprosjekt.status}-${delprosjekt.budsjett}`} eiendomId={eiendomId} delprosjekt={delprosjekt} />
      ))}
    </div>
  );
}
