"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ChevronRight, File as FilIkon, Folder, FolderUp, Upload } from "lucide-react";
import { DOKUMENT_KATEGORIER, KATEGORI_LABELS, MAPPE_FEIL, filtypeFor, normaliserMappe, type DokumentKategori } from "@/lib/dokument";
import { fraFilvelger, fraSlipp, iKo, lastOppTilLagring, registrerOpplasting, type Opplastingsfil } from "@/components/admin/opplasting";

interface DokumentPanelProps {
  eiendomId: number;
  delprosjekter: { id: number; navn: string }[];
  dokumenter: {
    id: number;
    kategori: string;
    navn: string;
    mimeType: string;
    storrelse: number;
    opprettet: string;
    mappe: string | null;
    delprosjektId: number | null;
    delprosjektNavn: string | null;
    opplastetAvBrukerId: number;
    opplastetAvNavn: string;
  }[];
}

type Dok = DokumentPanelProps["dokumenter"][number];
type Fremdrift = { totalt: number; ferdig: number; naa: string; feil: Array<{ navn: string; grunn: string }> };

const INGEN_DELPROSJEKT = "";
const FILTER_ALLE = "alle";
const FILTER_INGEN_DELPROSJEKT = "ingen";

function formaterDatoNorsk(iso: string): string {
  const [aar, maaned, dag] = iso.split("-");
  return `${dag}.${maaned}.${aar}`;
}

function formaterStorrelse(bytes: number): string {
  return bytes < 100_000 ? `${Math.max(1, Math.round(bytes / 1000))} kB` : `${(bytes / 1_000_000).toFixed(1).replace(".", ",")} MB`;
}

function kategoriLabel(kategori: string): string {
  return KATEGORI_LABELS[kategori as DokumentKategori] ?? kategori;
}

const flertall = (antall: number, en: string, flere: string) => `${antall} ${antall === 1 ? en : flere}`;
const sammenlign = (a: string, b: string) => a.localeCompare(b, "nb-NO", { numeric: true, sensitivity: "base" });

export default function DokumentPanel({ eiendomId, delprosjekter, dokumenter }: DokumentPanelProps) {
  const router = useRouter();
  const [delprosjektId, setDelprosjektId] = useState(INGEN_DELPROSJEKT);
  const [kategori, setKategori] = useState<DokumentKategori>("annet");
  // Mappen som vises, som sti («Boligmappe/Tegninger»). Tom = øverste nivå.
  const [sti, setSti] = useState("");
  const [nyMappe, setNyMappe] = useState<string | null>(null);
  const [fremdrift, setFremdrift] = useState<Fremdrift | null>(null);
  const [laster, setLaster] = useState(false);
  const [dras, setDras] = useState(false);
  const [feil, setFeil] = useState("");
  const [sletter, setSletter] = useState<string | null>(null);
  const [sok, setSok] = useState("");
  const [kategoriFilter, setKategoriFilter] = useState<string>(FILTER_ALLE);
  const [delprosjektFilter, setDelprosjektFilter] = useState<string>(FILTER_ALLE);
  const filvelger = useRef<HTMLInputElement>(null);
  const mappevelger = useRef<HTMLInputElement>(null);

  const inputKlasse = "w-full px-3 py-2 border border-[var(--border)] rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)] focus:border-transparent bg-[var(--card)]";
  const labelKlasse = "block text-sm font-medium text-[var(--foreground)] mb-1";
  const knapp = "inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md text-sm font-semibold transition-colors disabled:opacity-50";

  async function lastOpp(valgte: Opplastingsfil[]) {
    if (valgte.length === 0 || laster) return;
    setLaster(true);
    setFeil("");
    const status: Fremdrift = { totalt: valgte.length, ferdig: 0, naa: "", feil: [] };
    setFremdrift({ ...status });
    await iKo(valgte, 3, async ({ fil, mappe }) => {
      status.naa = fil.name;
      setFremdrift({ ...status, feil: [...status.feil] });
      try {
        if (filtypeFor(fil.name) == null) throw new Error("Filtypen kan ikke lastes opp.");
        // Filene havner i mappen som står åpen, med undermappene de lå i.
        const malmappe = normaliserMappe([sti, mappe].filter(Boolean).join("/"));
        const pathname = await lastOppTilLagring(eiendomId, fil, fil.name);
        await registrerOpplasting({
          eiendomId, pathname, navn: fil.name, kategori, mappe: malmappe,
          delprosjektId: delprosjektId ? Number(delprosjektId) : null,
        });
      } catch (err) {
        const grunn = err instanceof Error && err.message ? err.message : "Noe gikk galt.";
        status.feil.push({ navn: mappe ? `${mappe}/${fil.name}` : fil.name, grunn: grunn === MAPPE_FEIL ? "Mappenavnet er for langt eller ugyldig." : grunn });
      }
      status.ferdig++;
      setFremdrift({ ...status, feil: [...status.feil] });
    });
    setLaster(false);
    router.refresh();
  }

  async function slett(ider: number[], nokkel: string) {
    setSletter(nokkel);
    setFeil("");
    try {
      for (const id of ider) {
        const res = await fetch(`/api/dokumenter/${id}`, { method: "DELETE" });
        if (!res.ok) {
          let melding = "Noe gikk galt. Prøv igjen.";
          try {
            melding = (await res.json()).error ?? melding;
          } catch {
            // Svaret var ikke JSON: behold den generelle meldingen.
          }
          setFeil(melding);
          break;
        }
      }
    } catch {
      setFeil("Noe gikk galt. Prøv igjen.");
    } finally {
      setSletter(null);
      router.refresh();
    }
  }

  function slettDokument(d: Dok) {
    if (!window.confirm(`Slette «${d.navn}»?`)) return;
    void slett([d.id], `d${d.id}`);
  }

  function slettMappe(navn: string, innhold: Dok[]) {
    if (!window.confirm(`Slette mappen «${navn}» med ${flertall(innhold.length, "fil", "filer")}? Dette kan ikke angres.`)) return;
    void slett(innhold.map((d) => d.id), `m${navn}`);
  }

  const filtrert = useMemo(
    () =>
      dokumenter.filter((d) => {
        if (kategoriFilter !== FILTER_ALLE && d.kategori !== kategoriFilter) return false;
        if (delprosjektFilter === FILTER_INGEN_DELPROSJEKT && d.delprosjektId !== null) return false;
        if (delprosjektFilter !== FILTER_ALLE && delprosjektFilter !== FILTER_INGEN_DELPROSJEKT && String(d.delprosjektId) !== delprosjektFilter) return false;
        return true;
      }),
    [dokumenter, kategoriFilter, delprosjektFilter]
  );

  // Med søk vises treffene fra alle mapper i én liste. Ellers vises innholdet i mappen som står åpen.
  const sokeord = sok.trim().toLocaleLowerCase("nb-NO");
  const soker = sokeord !== "";
  const prefiks = sti === "" ? "" : `${sti}/`;
  const iMappe = filtrert.filter((d) => (d.mappe ?? "") === sti).sort((a, b) => sammenlign(a.navn, b.navn));
  const undermapper = new Map<string, Dok[]>();
  for (const d of filtrert) {
    const mappe = d.mappe ?? "";
    if (mappe === sti || !mappe.startsWith(prefiks)) continue;
    const navn = mappe.slice(prefiks.length).split("/")[0];
    undermapper.set(navn, [...(undermapper.get(navn) ?? []), d]);
  }
  const mapper = [...undermapper.entries()].sort((a, b) => sammenlign(a[0], b[0]));
  const treff = soker
    ? filtrert.filter((d) => `${d.mappe ?? ""}/${d.navn}`.toLocaleLowerCase("nb-NO").includes(sokeord)).sort((a, b) => sammenlign(a.navn, b.navn))
    : iMappe;
  const stiDeler = sti === "" ? [] : sti.split("/");

  function opprettMappe(e: React.FormEvent) {
    e.preventDefault();
    try {
      const ny = normaliserMappe([sti, (nyMappe ?? "").replace(/\//g, " ")].filter(Boolean).join("/"));
      if (ny && ny !== sti) setSti(ny);
      setNyMappe(null);
      setFeil("");
    } catch {
      setFeil("Mappenavnet er for langt eller ugyldig.");
    }
  }

  const filrad = (d: Dok) => (
    <li key={d.id} className="py-3 flex items-center justify-between gap-4">
      <div className="min-w-0 flex items-start gap-3">
        <FilIkon className="w-4 h-4 mt-0.5 shrink-0 text-[var(--muted)]" aria-hidden />
        <div className="min-w-0">
          <p className="text-sm font-medium text-[var(--foreground)] break-words">
            {d.navn}{" "}
            <span className="text-xs bg-blue-100 dark:bg-blue-400/15 text-blue-700 dark:text-blue-300 px-2 py-0.5 rounded-full font-medium whitespace-nowrap">
              {kategoriLabel(d.kategori)}
            </span>
          </p>
          <p className="text-xs text-[var(--muted)]">
            {soker && d.mappe ? `${d.mappe} – ` : ""}
            {formaterDatoNorsk(d.opprettet)} – {d.delprosjektNavn ?? "Eiendom"} – {d.opplastetAvNavn} – {formaterStorrelse(d.storrelse)}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-4 shrink-0">
        <a href={`/api/dokumenter/${d.id}`} className="text-sm text-[var(--primary-text)] hover:underline">
          Last ned
        </a>
        <button type="button" onClick={() => slettDokument(d)} disabled={sletter != null} className="text-sm text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 disabled:opacity-50">
          {sletter === `d${d.id}` ? "Sletter..." : "Slett"}
        </button>
      </div>
    </li>
  );

  return (
    <div className="space-y-6">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDras(true);
        }}
        onDragLeave={() => setDras(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDras(false);
          void fraSlipp(e.dataTransfer).then(lastOpp);
        }}
        className={`rounded-xl border-2 border-dashed p-5 space-y-4 transition-colors ${dras ? "border-[var(--primary-text)] bg-[var(--surface)]" : "border-[var(--border)]"}`}
      >
        <div>
          <p className="text-sm font-semibold text-[var(--foreground)]">Last opp filer eller en hel mappe</p>
          <p className="text-sm text-[var(--muted)]">
            Dra filer eller mapper hit, eller velg dem under. En mappe lastes opp med undermappene sine.
            {sti !== "" && <> Legges i <strong className="text-[var(--foreground)]">{sti}</strong>.</>}
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="dok-kategori" className={labelKlasse}>Kategori</label>
            <select id="dok-kategori" value={kategori} onChange={(e) => setKategori(e.target.value as DokumentKategori)} className={inputKlasse}>
              {DOKUMENT_KATEGORIER.map((k) => (
                <option key={k} value={k}>{KATEGORI_LABELS[k]}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="dok-delprosjekt" className={labelKlasse}>Delprosjekt</label>
            <select id="dok-delprosjekt" value={delprosjektId} onChange={(e) => setDelprosjektId(e.target.value)} className={inputKlasse}>
              <option value={INGEN_DELPROSJEKT}>Ingen (eiendom)</option>
              {delprosjekter.map((d) => (
                <option key={d.id} value={d.id}>{d.navn}</option>
              ))}
            </select>
          </div>
        </div>
        <div className="flex flex-wrap gap-3">
          <button type="button" disabled={laster} onClick={() => mappevelger.current?.click()} className={`${knapp} bg-[var(--primary)] text-white hover:bg-[var(--primary-light)]`}>
            <FolderUp className="w-4 h-4" aria-hidden /> Velg mappe
          </button>
          <button type="button" disabled={laster} onClick={() => filvelger.current?.click()} className={`${knapp} border border-[var(--border)] text-[var(--foreground)] hover:border-[var(--primary-text)]`}>
            <Upload className="w-4 h-4" aria-hidden /> Velg filer
          </button>
        </div>
        <input
          ref={filvelger}
          type="file"
          multiple
          aria-label="Velg filer"
          className="sr-only"
          onChange={(e) => {
            void lastOpp(fraFilvelger(e.target.files));
            e.target.value = "";
          }}
        />
        <input
          ref={mappevelger}
          type="file"
          multiple
          aria-label="Velg mappe"
          className="sr-only"
          // Ikke en del av Reacts typer, men støttet i alle vanlige nettlesere.
          {...({ webkitdirectory: "" } as Record<string, string>)}
          onChange={(e) => {
            void lastOpp(fraFilvelger(e.target.files));
            e.target.value = "";
          }}
        />

        {fremdrift && (
          <div role="status" className="space-y-2">
            <p className="text-sm text-[var(--foreground)]">
              {laster
                ? `Laster opp ${Math.min(fremdrift.ferdig + 1, fremdrift.totalt)} av ${fremdrift.totalt}: ${fremdrift.naa}`
                : `${flertall(fremdrift.totalt - fremdrift.feil.length, "fil", "filer")} lastet opp${fremdrift.feil.length > 0 ? `, ${fremdrift.feil.length} feilet` : ""}.`}
            </p>
            <div className="h-2 rounded-full bg-[var(--surface)] overflow-hidden" aria-hidden>
              <div className="h-full bg-[var(--primary)] transition-[width]" style={{ width: `${Math.round((fremdrift.ferdig / fremdrift.totalt) * 100)}%` }} />
            </div>
            {fremdrift.feil.length > 0 && (
              <ul className="text-sm text-red-600 dark:text-red-400 space-y-0.5">
                {fremdrift.feil.map((f, i) => (
                  <li key={i}>{f.navn}: {f.grunn}</li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-[var(--border)]">
        <div>
          <label htmlFor="dok-sok" className={labelKlasse}>Søk</label>
          <input id="dok-sok" type="search" value={sok} onChange={(e) => setSok(e.target.value)} placeholder="Søk i alle mapper" className={inputKlasse} />
        </div>
        <div>
          <label htmlFor="dok-kategorifilter" className={labelKlasse}>Filtrer på kategori</label>
          <select id="dok-kategorifilter" value={kategoriFilter} onChange={(e) => setKategoriFilter(e.target.value)} className={inputKlasse}>
            <option value={FILTER_ALLE}>Alle kategorier</option>
            {DOKUMENT_KATEGORIER.map((k) => (
              <option key={k} value={k}>{KATEGORI_LABELS[k]}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="dok-delprosjektfilter" className={labelKlasse}>Filtrer på delprosjekt</label>
          <select id="dok-delprosjektfilter" value={delprosjektFilter} onChange={(e) => setDelprosjektFilter(e.target.value)} className={inputKlasse}>
            <option value={FILTER_ALLE}>Alle delprosjekter</option>
            <option value={FILTER_INGEN_DELPROSJEKT}>Ingen (eiendom)</option>
            {delprosjekter.map((d) => (
              <option key={d.id} value={d.id}>{d.navn}</option>
            ))}
          </select>
        </div>
      </div>

      {feil && <p role="alert" className="text-red-600 dark:text-red-400 text-sm">{feil}</p>}

      {!soker && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <nav aria-label="Mappe" className="flex flex-wrap items-center gap-1 text-sm">
            <button type="button" onClick={() => setSti("")} className={sti === "" ? "font-semibold text-[var(--foreground)]" : "text-[var(--primary-text)] hover:underline"}>
              Dokumenter
            </button>
            {stiDeler.map((del, i) => {
              const hit = stiDeler.slice(0, i + 1).join("/");
              return (
                <span key={hit} className="flex items-center gap-1">
                  <ChevronRight className="w-3.5 h-3.5 text-[var(--muted)]" aria-hidden />
                  <button type="button" onClick={() => setSti(hit)} className={hit === sti ? "font-semibold text-[var(--foreground)]" : "text-[var(--primary-text)] hover:underline"}>
                    {del}
                  </button>
                </span>
              );
            })}
          </nav>
          {nyMappe == null ? (
            <button type="button" onClick={() => setNyMappe("")} className="text-sm text-[var(--primary-text)] hover:underline">
              + Ny mappe
            </button>
          ) : (
            <form onSubmit={opprettMappe} className="flex items-center gap-2">
              <input autoFocus aria-label="Navn på ny mappe" value={nyMappe} onChange={(e) => setNyMappe(e.target.value)} maxLength={100} placeholder="Mappenavn" className={`${inputKlasse} w-44`} />
              <button type="submit" className="text-sm font-semibold text-[var(--primary-text)] hover:underline">Åpne</button>
              <button type="button" onClick={() => setNyMappe(null)} className="text-sm text-[var(--muted)] hover:underline">Avbryt</button>
            </form>
          )}
        </div>
      )}

      {soker ? (
        treff.length === 0 ? (
          <p className="text-sm text-[var(--muted)]">Ingen dokumenter passer med søket.</p>
        ) : (
          <ul className="divide-y divide-[var(--border)]">{treff.map(filrad)}</ul>
        )
      ) : mapper.length === 0 && iMappe.length === 0 ? (
        <p className="text-sm text-[var(--muted)]">
          {dokumenter.length === 0 ? "Ingen dokumenter registrert." : sti !== "" ? "Mappen er tom. Last opp filer for å legge dem her." : "Ingen dokumenter passer med filteret."}
        </p>
      ) : (
        <ul className="divide-y divide-[var(--border)]">
          {mapper.map(([navn, innhold]) => (
            <li key={`m-${navn}`} className="py-3 flex items-center justify-between gap-4">
              <button type="button" onClick={() => setSti(`${prefiks}${navn}`)} className="min-w-0 flex items-center gap-3 text-left group">
                <Folder className="w-4 h-4 shrink-0 text-[var(--primary-text)]" aria-hidden />
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-[var(--foreground)] group-hover:underline break-words">{navn}</span>
                  <span className="block text-xs text-[var(--muted)]">{flertall(innhold.length, "fil", "filer")}</span>
                </span>
              </button>
              <button type="button" onClick={() => slettMappe(navn, innhold)} disabled={sletter != null} className="text-sm text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 disabled:opacity-50 shrink-0">
                {sletter === `m${navn}` ? "Sletter..." : "Slett mappe"}
              </button>
            </li>
          ))}
          {iMappe.map(filrad)}
        </ul>
      )}
    </div>
  );
}
