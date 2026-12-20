"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, ChevronLeft, ChevronRight, ImageOff, X } from "lucide-react";
import { BILDE_KATEGORI, BILDE_TEMAER, STANDARD_ROM, TEMA_LABELS, VISBARE_BILDETYPER, filtypeFor, type BildeTema } from "@/lib/dokument";
import { forminskBilde, iKo, jpegNavn, lastOppTilLagring, registrerOpplasting } from "@/components/admin/opplasting";
import { oppdaterBildeAction } from "./actions";

// Bildedokumentasjon for en bolig: bilder av rør, elektrisk og annet som blir skjult
// bak vegger og gulv, merket med rom og hva de viser.

export type Bilde = {
  id: number;
  navn: string;
  mimeType: string;
  harMiniatyr: boolean;
  rom: string | null;
  temaer: BildeTema[];
  beskrivelse: string | null;
  opprettet: string;
  opplastetAvNavn: string;
};

type Fremdrift = { totalt: number; ferdig: number; feil: Array<{ navn: string; grunn: string }> };

const ALLE = "alle";
const UTEN_ROM = "Uten rom";
// Stort nok til å se detaljer i et koblingsskap, lite nok til å lastes raskt på mobilnett.
const FULL_STORRELSE = 2400;
const MINIATYR_STORRELSE = 480;

const sammenlign = (a: string, b: string) => a.localeCompare(b, "nb-NO", { numeric: true, sensitivity: "base" });
const flertall = (antall: number, en: string, flere: string) => `${antall} ${antall === 1 ? en : flere}`;

function valgKlasse(valgt: boolean): string {
  return `px-3 py-2 rounded-lg border text-sm font-medium transition-colors ${
    valgt
      ? "bg-[var(--primary)] border-[var(--primary-text)] text-white"
      : "bg-[var(--card)] border-[var(--border)] text-[var(--foreground)] hover:border-[var(--primary-text)]"
  }`;
}

const felt = "px-3 py-2 border border-[var(--border)] rounded-lg text-sm bg-[var(--card)] text-[var(--foreground)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]";
const overskrift = "block text-sm font-semibold text-[var(--foreground)] mb-2";

const miniatyr = (b: Bilde) => (b.harMiniatyr ? `/api/dokumenter/${b.id}?mini=1` : VISBARE_BILDETYPER.includes(b.mimeType) ? `/api/dokumenter/${b.id}?vis=1` : null);

// Rom og temaer som knapper. Brukes både ved opplasting og når et bilde rettes.
function Merking({
  id,
  romvalg,
  rom,
  settRom,
  temaer,
  settTemaer,
}: {
  id: string;
  romvalg: string[];
  rom: string;
  settRom: (rom: string) => void;
  temaer: BildeTema[];
  settTemaer: (temaer: BildeTema[]) => void;
}) {
  const eget = rom !== "" && !romvalg.includes(rom);
  const [visEget, setVisEget] = useState(eget);
  return (
    <>
      <fieldset>
        <legend className={overskrift}>Rom</legend>
        <div className="flex flex-wrap gap-2">
          {romvalg.map((r) => (
            <button
              key={r}
              type="button"
              aria-pressed={rom === r && !visEget}
              onClick={() => {
                settRom(r);
                setVisEget(false);
              }}
              className={valgKlasse(rom === r && !visEget)}
            >
              {r}
            </button>
          ))}
          <button
            type="button"
            aria-pressed={visEget}
            onClick={() => {
              setVisEget(true);
              settRom("");
            }}
            className={valgKlasse(visEget)}
          >
            Annet rom
          </button>
        </div>
        {visEget && (
          <input
            autoFocus
            aria-label="Navn på rommet"
            id={`${id}-rom`}
            value={rom}
            maxLength={60}
            onChange={(e) => settRom(e.target.value)}
            placeholder="F.eks. Soverom 2 eller Bad kjeller"
            className={`${felt} mt-3 w-full sm:w-80`}
          />
        )}
      </fieldset>
      <fieldset>
        <legend className={overskrift}>
          Hva viser bildene? <span className="font-normal text-[var(--muted)]">(velg ett eller flere)</span>
        </legend>
        <div className="flex flex-wrap gap-2">
          {BILDE_TEMAER.map((t) => {
            const valgt = temaer.includes(t);
            return (
              <button key={t} type="button" aria-pressed={valgt} onClick={() => settTemaer(valgt ? temaer.filter((x) => x !== t) : [...temaer, t])} className={valgKlasse(valgt)}>
                {TEMA_LABELS[t]}
              </button>
            );
          })}
        </div>
      </fieldset>
    </>
  );
}

function Visning({
  bilde,
  romvalg,
  plass,
  onLukk,
  onBla,
}: {
  bilde: Bilde;
  romvalg: string[];
  plass: string;
  onLukk: () => void;
  onBla: (retning: -1 | 1) => void;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [retter, setRetter] = useState(false);
  const [rom, setRom] = useState(bilde.rom ?? "");
  const [temaer, setTemaer] = useState<BildeTema[]>(bilde.temaer);
  const [beskrivelse, setBeskrivelse] = useState(bilde.beskrivelse ?? "");
  const [laster, setLaster] = useState(false);
  const [feil, setFeil] = useState("");
  const kanVises = VISBARE_BILDETYPER.includes(bilde.mimeType);

  useEffect(() => {
    const d = dialog.current;
    if (d && !d.open) d.showModal();
  }, []);

  async function lagre(e: React.FormEvent) {
    e.preventDefault();
    if (rom.trim() === "") return setFeil("Velg et rom.");
    setLaster(true);
    setFeil("");
    try {
      const resultat = await oppdaterBildeAction(bilde.id, { rom, temaer, beskrivelse });
      if (resultat.ok) {
        setRetter(false);
        router.refresh();
      } else setFeil(resultat.feilmelding);
    } catch {
      setFeil("Noe gikk galt. Prøv igjen.");
    } finally {
      setLaster(false);
    }
  }

  async function slett() {
    if (!window.confirm("Slette dette bildet? Det kan ikke angres.")) return;
    setLaster(true);
    setFeil("");
    try {
      const res = await fetch(`/api/dokumenter/${bilde.id}`, { method: "DELETE" });
      if (!res.ok) return setFeil("Kunne ikke slette bildet. Prøv igjen.");
      onLukk();
      router.refresh();
    } catch {
      setFeil("Kunne ikke slette bildet. Prøv igjen.");
    } finally {
      setLaster(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-label={`Bilde fra ${bilde.rom ?? UTEN_ROM}`}
      onClose={onLukk}
      onKeyDown={(e) => {
        if (retter) return;
        if (e.key === "ArrowLeft") onBla(-1);
        if (e.key === "ArrowRight") onBla(1);
      }}
      className="m-auto w-[min(100vw-1rem,64rem)] max-h-[calc(100dvh-1rem)] rounded-xl border border-[var(--border)] bg-[var(--card)] text-[var(--foreground)] p-0 backdrop:bg-black/70"
    >
      <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-[var(--border)]">
        <p className="text-sm font-semibold truncate">
          {bilde.rom ?? UTEN_ROM} <span className="font-normal text-[var(--muted)]">· {plass}</span>
        </p>
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => onBla(-1)} aria-label="Forrige bilde" className="p-2 rounded-md hover:bg-[var(--surface)]">
            <ChevronLeft className="w-5 h-5" aria-hidden />
          </button>
          <button type="button" onClick={() => onBla(1)} aria-label="Neste bilde" className="p-2 rounded-md hover:bg-[var(--surface)]">
            <ChevronRight className="w-5 h-5" aria-hidden />
          </button>
          <button type="button" onClick={onLukk} aria-label="Lukk" className="p-2 rounded-md hover:bg-[var(--surface)]">
            <X className="w-5 h-5" aria-hidden />
          </button>
        </div>
      </div>
      <div className="bg-black flex items-center justify-center min-h-[12rem]">
        {kanVises ? (
          // eslint-disable-next-line @next/next/no-img-element -- bildet ligger bak innlogging og kan ikke gå gjennom bildeoptimaliseringen
          <img src={`/api/dokumenter/${bilde.id}?vis=1`} alt={bilde.beskrivelse ?? `Bilde fra ${bilde.rom ?? "boligen"}`} className="max-w-full max-h-[65dvh] object-contain" />
        ) : (
          <p className="text-sm text-white/80 p-8 text-center">Bildet kan ikke vises i nettleseren. Last det ned for å se det.</p>
        )}
      </div>
      <div className="p-4 space-y-4">
        {retter ? (
          <form onSubmit={lagre} className="space-y-4">
            <Merking id={`rett-${bilde.id}`} romvalg={romvalg} rom={rom} settRom={setRom} temaer={temaer} settTemaer={setTemaer} />
            <label className="block">
              <span className={overskrift}>Beskrivelse</span>
              <input value={beskrivelse} maxLength={500} onChange={(e) => setBeskrivelse(e.target.value)} className={`${felt} w-full`} />
            </label>
            {feil && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{feil}</p>}
            <div className="flex items-center gap-4">
              <button type="submit" disabled={laster} className="px-4 py-2 bg-[var(--primary)] text-white rounded-lg text-sm font-semibold hover:bg-[var(--primary-light)] disabled:opacity-50">
                {laster ? "Lagrer..." : "Lagre"}
              </button>
              <button type="button" onClick={() => setRetter(false)} className="text-sm text-[var(--muted)] hover:underline">Avbryt</button>
            </div>
          </form>
        ) : (
          <>
            <div className="space-y-2">
              {bilde.temaer.length > 0 && (
                <p className="flex flex-wrap gap-1.5">
                  {bilde.temaer.map((t) => (
                    <span key={t} className="text-xs bg-blue-100 dark:bg-blue-400/15 text-blue-700 dark:text-blue-300 px-2 py-0.5 rounded-full font-medium">{TEMA_LABELS[t]}</span>
                  ))}
                </p>
              )}
              {bilde.beskrivelse && <p className="text-sm">{bilde.beskrivelse}</p>}
              <p className="text-xs text-[var(--muted)]">Lastet opp {bilde.opprettet} av {bilde.opplastetAvNavn}</p>
            </div>
            {feil && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{feil}</p>}
            <div className="flex flex-wrap items-center gap-4 text-sm">
              <button type="button" onClick={() => setRetter(true)} className="text-[var(--primary-text)] hover:underline">Endre rom og tema</button>
              <a href={`/api/dokumenter/${bilde.id}`} className="text-[var(--primary-text)] hover:underline">Last ned</a>
              <button type="button" onClick={() => void slett()} disabled={laster} className="text-red-600 dark:text-red-400 hover:underline disabled:opacity-50">Slett</button>
            </div>
          </>
        )}
      </div>
    </dialog>
  );
}

export default function BildePanel({ eiendomId, bilder }: { eiendomId: number; bilder: Bilde[] }) {
  const router = useRouter();
  const [rom, setRom] = useState("");
  const [temaer, setTemaer] = useState<BildeTema[]>([]);
  const [beskrivelse, setBeskrivelse] = useState("");
  const [laster, setLaster] = useState(false);
  const [fremdrift, setFremdrift] = useState<Fremdrift | null>(null);
  const [feil, setFeil] = useState("");
  const [romFilter, setRomFilter] = useState(ALLE);
  const [temaFilter, setTemaFilter] = useState<string>(ALLE);
  const [apentId, setApentId] = useState<number | null>(null);
  const velger = useRef<HTMLInputElement>(null);

  // Standardrommene, pluss egne rom som alt er brukt i denne boligen.
  const egneRom = [...new Set(bilder.map((b) => b.rom).filter((r): r is string => r != null && !(STANDARD_ROM as readonly string[]).includes(r)))].sort(sammenlign);
  const romvalg = [...STANDARD_ROM, ...egneRom];

  async function lastOpp(filer: File[]) {
    if (filer.length === 0 || laster) return;
    if (rom.trim() === "") return setFeil("Velg hvilket rom bildene er fra.");
    setLaster(true);
    setFeil("");
    const status: Fremdrift = { totalt: filer.length, ferdig: 0, feil: [] };
    setFremdrift({ ...status });
    // To om gangen: hvert bilde skaleres ned i nettleseren før det sendes.
    await iKo(filer, 2, async (fil) => {
      try {
        if (!fil.type.startsWith("image/") && !(filtypeFor(fil.name) ?? "").startsWith("image/")) throw new Error("Bare bilder kan lastes opp her.");
        const full = await forminskBilde(fil, FULL_STORRELSE, 0.85);
        const mini = full ? await forminskBilde(full, MINIATYR_STORRELSE, 0.75) : null;
        // Kan ikke nettleseren lese bildet, lastes originalen opp som den er.
        const navn = full ? jpegNavn(fil.name) : fil.name;
        const pathname = await lastOppTilLagring(eiendomId, full ?? fil, navn);
        const miniatyrPathname = mini ? await lastOppTilLagring(eiendomId, mini, `mini-${jpegNavn(fil.name)}`) : null;
        await registrerOpplasting({ eiendomId, pathname, miniatyrPathname, navn, kategori: BILDE_KATEGORI, rom, temaer, beskrivelse });
      } catch (err) {
        status.feil.push({ navn: fil.name, grunn: err instanceof Error && err.message ? err.message : "Noe gikk galt." });
      }
      status.ferdig++;
      setFremdrift({ ...status, feil: [...status.feil] });
    });
    setLaster(false);
    setBeskrivelse("");
    router.refresh();
  }

  const brukteRom = [...new Set(bilder.map((b) => b.rom ?? UTEN_ROM))].sort(sammenlign);
  const brukteTemaer = BILDE_TEMAER.filter((t) => bilder.some((b) => b.temaer.includes(t)));
  const synlige = bilder.filter(
    (b) => (romFilter === ALLE || (b.rom ?? UTEN_ROM) === romFilter) && (temaFilter === ALLE || b.temaer.includes(temaFilter as BildeTema))
  );
  const grupper = brukteRom.map((r) => ({ rom: r, bilder: synlige.filter((b) => (b.rom ?? UTEN_ROM) === r) })).filter((g) => g.bilder.length > 0);
  // Rekkefølgen bildene blas i: slik de står på siden.
  const rekke = grupper.flatMap((g) => g.bilder);
  const apentIndeks = rekke.findIndex((b) => b.id === apentId);
  const apent = apentIndeks >= 0 ? rekke[apentIndeks] : null;

  return (
    <div className="space-y-6">
      <section className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-5 sm:p-6 space-y-5">
        <div>
          <h2 className="font-semibold text-[var(--foreground)]">Last opp bilder</h2>
          <p className="text-sm text-[var(--muted)]">Ta bilder før vegger og gulv lukkes, så dere senere ser hvor rør og kabler går. Velg rom og hva bildene viser først.</p>
        </div>
        <Merking id="ny" romvalg={romvalg} rom={rom} settRom={setRom} temaer={temaer} settTemaer={setTemaer} />
        <label className="block">
          <span className={overskrift}>
            Beskrivelse <span className="font-normal text-[var(--muted)]">(valgfritt)</span>
          </span>
          <input value={beskrivelse} maxLength={500} onChange={(e) => setBeskrivelse(e.target.value)} placeholder="F.eks. vegg mot gang, før gips" className={`${felt} w-full`} />
        </label>
        {feil && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{feil}</p>}
        <button
          type="button"
          disabled={laster}
          onClick={() => (rom.trim() === "" ? setFeil("Velg hvilket rom bildene er fra.") : velger.current?.click())}
          className="inline-flex items-center justify-center gap-2 w-full sm:w-auto px-5 py-3 bg-[var(--primary)] text-white rounded-lg text-base font-semibold hover:bg-[var(--primary-light)] transition-colors disabled:opacity-50"
        >
          <Camera className="w-5 h-5" aria-hidden />
          {laster ? "Laster opp..." : rom.trim() === "" ? "Velg eller ta bilder" : `Velg eller ta bilder til ${rom.trim()}`}
        </button>
        <input
          ref={velger}
          type="file"
          accept="image/*"
          multiple
          aria-label="Velg bilder"
          className="sr-only"
          onChange={(e) => {
            void lastOpp([...(e.target.files ?? [])]);
            e.target.value = "";
          }}
        />
        {fremdrift && (
          <div role="status" className="space-y-2">
            <p className="text-sm text-[var(--foreground)]">
              {laster
                ? `Laster opp bilde ${Math.min(fremdrift.ferdig + 1, fremdrift.totalt)} av ${fremdrift.totalt}`
                : `${flertall(fremdrift.totalt - fremdrift.feil.length, "bilde", "bilder")} lastet opp${fremdrift.feil.length > 0 ? `, ${fremdrift.feil.length} feilet` : ""}.`}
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
      </section>

      {bilder.length === 0 ? (
        <p className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-6 text-sm text-[var(--muted)]">Ingen bilder lastet opp ennå.</p>
      ) : (
        <>
          <section aria-label="Filter" className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <button type="button" aria-pressed={romFilter === ALLE} onClick={() => setRomFilter(ALLE)} className={valgKlasse(romFilter === ALLE)}>
                Alle rom <span className="font-normal opacity-80">{bilder.length}</span>
              </button>
              {brukteRom.map((r) => (
                <button key={r} type="button" aria-pressed={romFilter === r} onClick={() => setRomFilter(r)} className={valgKlasse(romFilter === r)}>
                  {r} <span className="font-normal opacity-80">{bilder.filter((b) => (b.rom ?? UTEN_ROM) === r).length}</span>
                </button>
              ))}
            </div>
            {brukteTemaer.length > 0 && (
              <div className="flex flex-wrap gap-2">
                <button type="button" aria-pressed={temaFilter === ALLE} onClick={() => setTemaFilter(ALLE)} className={valgKlasse(temaFilter === ALLE)}>
                  Alt
                </button>
                {brukteTemaer.map((t) => (
                  <button key={t} type="button" aria-pressed={temaFilter === t} onClick={() => setTemaFilter(t)} className={valgKlasse(temaFilter === t)}>
                    {TEMA_LABELS[t]}
                  </button>
                ))}
              </div>
            )}
          </section>

          {grupper.length === 0 && <p className="text-sm text-[var(--muted)]">Ingen bilder passer med filteret.</p>}
          {grupper.map((gruppe) => (
            <section key={gruppe.rom} className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-5">
              <h2 className="font-semibold text-[var(--foreground)] mb-3">
                {gruppe.rom} <span className="font-normal text-sm text-[var(--muted)]">{flertall(gruppe.bilder.length, "bilde", "bilder")}</span>
              </h2>
              <ul className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
                {gruppe.bilder.map((b) => {
                  const kilde = miniatyr(b);
                  return (
                    <li key={b.id}>
                      <button type="button" onClick={() => setApentId(b.id)} className="block w-full text-left group">
                        <span className="block aspect-square rounded-lg overflow-hidden bg-[var(--surface)] border border-[var(--border)] group-hover:border-[var(--primary-text)]">
                          {kilde ? (
                            // eslint-disable-next-line @next/next/no-img-element -- bildet ligger bak innlogging og kan ikke gå gjennom bildeoptimaliseringen
                            <img src={kilde} alt={b.beskrivelse ?? `Bilde fra ${gruppe.rom}`} loading="lazy" className="w-full h-full object-cover" />
                          ) : (
                            <span className="w-full h-full flex items-center justify-center text-[var(--muted)]">
                              <ImageOff className="w-6 h-6" aria-label="Kan ikke forhåndsvises" />
                            </span>
                          )}
                        </span>
                        <span className="block mt-1.5 text-xs text-[var(--muted)] truncate">
                          {b.temaer.length > 0 ? b.temaer.map((t) => TEMA_LABELS[t]).join(", ") : b.opprettet}
                        </span>
                        {b.beskrivelse && <span className="block text-xs text-[var(--foreground)] truncate">{b.beskrivelse}</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </>
      )}

      {apent && (
        <Visning
          key={apent.id}
          bilde={apent}
          romvalg={romvalg}
          plass={`${apentIndeks + 1} av ${rekke.length}`}
          onLukk={() => setApentId(null)}
          onBla={(retning) => setApentId(rekke[(apentIndeks + retning + rekke.length) % rekke.length].id)}
        />
      )}
    </div>
  );
}
