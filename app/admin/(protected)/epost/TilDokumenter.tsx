"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Check, FileText, Image as BildeIkon } from "lucide-react";
import {
  BILDE_TEMAER, DOKUMENT_KATEGORIER, KATEGORI_LABELS, STANDARD_ROM, TEMA_LABELS, gjettKategori,
  type BildeTema, type DokumentKategori,
} from "@/lib/dokument";
import { lagreVedleggIDokumenterAction } from "./actions";

export type Boligvalg = { id: number; tittel: string; adresse: string; mapper: string[] };
export type Arkivvalg = { boliger: Boligvalg[]; foreslatt: number | null };
type Fil = { id: number; filnavn: string; mimeType: string };

const SISTE = "epost-arkiv-siste";
const NY_MAPPE = "__ny__";
const ANNET_ROM = "__annet__";

function huskSiste(): { eiendomId?: number; mapper?: Record<string, string> } {
  try {
    return JSON.parse(localStorage.getItem(SISTE) ?? "{}");
  } catch {
    return {};
  }
}

// Arket der man velger bolig, kategori og mappe (eller rom og tema for bilder).
export default function TilDokumenter({ filer, arkiv, onLukk }: { filer: Fil[]; arkiv: Arkivvalg; onLukk: () => void }) {
  const router = useRouter();
  const alleBilder = filer.every((f) => f.mimeType.startsWith("image/"));
  const gjettet = useMemo(() => {
    const kategorier = [...new Set(filer.map((f) => gjettKategori(f.filnavn, f.mimeType)))];
    return kategorier.length === 1 ? kategorier[0] : "annet";
  }, [filer]);

  const [eiendomId, setEiendomId] = useState<number>(arkiv.foreslatt ?? arkiv.boliger[0]?.id ?? 0);
  const [som, setSom] = useState<"dokument" | "bilde">("dokument");
  const [kategori, setKategori] = useState<DokumentKategori>(gjettet);
  const [mappe, setMappe] = useState("");
  const [nyMappe, setNyMappe] = useState("");
  const [rom, setRom] = useState<string>("Bad");
  const [egetRom, setEgetRom] = useState("");
  const [temaer, setTemaer] = useState<BildeTema[]>([]);
  const [lagrer, setLagrer] = useState(false);
  const [feil, setFeil] = useState("");
  const [ferdig, setFerdig] = useState<string | null>(null);

  // Uten forslag fra e-posten brukes boligen man lagret i sist.
  useEffect(() => {
    const siste = huskSiste();
    if (arkiv.foreslatt == null && siste.eiendomId && arkiv.boliger.some((b) => b.id === siste.eiendomId)) setEiendomId(siste.eiendomId);
  }, [arkiv]);

  const bolig = arkiv.boliger.find((b) => b.id === eiendomId);

  // Mappen man brukte sist for denne boligen.
  useEffect(() => {
    const sist = huskSiste().mapper?.[String(eiendomId)];
    setMappe(sist && bolig?.mapper.includes(sist) ? sist : "");
    setNyMappe("");
  }, [eiendomId, bolig]);

  useEffect(() => {
    const lukk = (e: KeyboardEvent) => e.key === "Escape" && onLukk();
    window.addEventListener("keydown", lukk);
    return () => window.removeEventListener("keydown", lukk);
  }, [onLukk]);

  async function lagre() {
    if (!bolig) return setFeil("Velg en bolig.");
    const valgtMappe = mappe === NY_MAPPE ? nyMappe.trim() : mappe;
    if (mappe === NY_MAPPE && valgtMappe === "") return setFeil("Skriv navnet på den nye mappen.");
    const valgtRom = rom === ANNET_ROM ? egetRom.trim() : rom;
    setLagrer(true);
    setFeil("");
    try {
      const resultat = await lagreVedleggIDokumenterAction({
        vedleggIder: filer.map((f) => f.id),
        eiendomId: bolig.id,
        som,
        ...(som === "bilde" ? { rom: valgtRom, temaer } : { kategori, mappe: valgtMappe }),
      });
      if (!resultat.ok) {
        setFeil(resultat.feilmelding);
        return;
      }
      try {
        const siste = huskSiste();
        localStorage.setItem(SISTE, JSON.stringify({ eiendomId: bolig.id, mapper: { ...siste.mapper, ...(som === "dokument" ? { [bolig.id]: valgtMappe } : {}) } }));
      } catch {
        // Ikke viktig.
      }
      setFerdig(som === "bilde" ? `Lagret under Bilder i ${bolig.tittel}${valgtRom ? ` · ${valgtRom}` : ""}` : `Lagret i ${bolig.tittel}${valgtMappe ? ` › ${valgtMappe.replace(/\//g, " › ")}` : ""}`);
      router.refresh();
      window.setTimeout(onLukk, 1100);
    } catch {
      setFeil("Noe gikk galt. Prøv igjen.");
    } finally {
      setLagrer(false);
    }
  }

  const felt = "w-full rounded-lg bg-[var(--surface)] border border-[var(--border)] px-3 py-2.5 text-[1rem] md:text-sm text-[var(--foreground)] focus:outline-none focus:border-[var(--accent)]";
  const chip = (valgt: boolean) =>
    `px-3 py-1.5 rounded-full text-sm border transition-colors ${valgt ? "bg-[var(--accent)] border-[var(--accent)] text-white" : "border-[var(--border)] text-[var(--foreground)] hover:bg-[var(--surface)]"}`;

  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-labelledby="til-dokumenter-tittel">
      <button type="button" aria-label="Lukk" onClick={onLukk} className="absolute inset-0 bg-black/40 ark-inn-bakgrunn" />
      <div className="absolute inset-x-0 bottom-0 md:inset-auto md:left-1/2 md:top-1/2 md:-translate-x-1/2 md:-translate-y-1/2 md:w-[28rem] max-h-[90dvh] flex flex-col rounded-t-2xl md:rounded-2xl bg-[var(--card)] shadow-2xl ark-inn">
        <div className="grid grid-cols-[1fr_auto_1fr] items-center h-12 px-3 border-b border-[var(--border)] shrink-0">
          <button type="button" onClick={onLukk} className="justify-self-start px-1 text-[1.0625rem] md:text-sm text-[var(--accent)]">
            Avbryt
          </button>
          <h2 id="til-dokumenter-tittel" className="text-[1.0625rem] md:text-base font-semibold text-[var(--foreground)]">
            Lagre i dokumenter
          </h2>
          <button
            type="button"
            onClick={lagre}
            disabled={lagrer || ferdig != null || !bolig}
            className="justify-self-end px-1 text-[1.0625rem] md:text-sm font-semibold text-[var(--accent)] disabled:opacity-50"
          >
            {lagrer ? "Lagrer…" : "Lagre"}
          </button>
        </div>

        {ferdig ? (
          <div className="flex flex-col items-center gap-3 px-6 py-10 text-center" role="status">
            <span className="w-12 h-12 rounded-full bg-green-600 text-white flex items-center justify-center">
              <Check className="w-7 h-7" strokeWidth={3} aria-hidden="true" />
            </span>
            <p className="text-[var(--foreground)] font-medium">{ferdig}</p>
          </div>
        ) : (
          <div className="overflow-y-auto px-4 py-4 space-y-5 pb-[calc(1rem+env(safe-area-inset-bottom))]">
            <ul className="space-y-1">
              {filer.map((f) => (
                <li key={f.id} className="flex items-center gap-2 text-sm text-[var(--foreground)] min-w-0">
                  {f.mimeType.startsWith("image/") ? (
                    <BildeIkon className="w-4 h-4 shrink-0 text-[var(--muted)]" aria-hidden="true" />
                  ) : (
                    <FileText className="w-4 h-4 shrink-0 text-[var(--muted)]" aria-hidden="true" />
                  )}
                  <span className="truncate">{f.filnavn}</span>
                </li>
              ))}
            </ul>

            <div>
              <label htmlFor="arkiv-bolig" className="block text-xs font-semibold uppercase tracking-wide text-[var(--muted)] mb-1.5">
                Bolig
              </label>
              {arkiv.boliger.length === 0 ? (
                <p className="text-sm text-[var(--muted)]">Det finnes ingen boliger ennå.</p>
              ) : (
                <select id="arkiv-bolig" value={eiendomId} onChange={(e) => setEiendomId(Number(e.target.value))} className={felt}>
                  {arkiv.boliger.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.tittel}
                      {b.adresse && b.adresse !== b.tittel ? ` – ${b.adresse}` : ""}
                      {b.id === arkiv.foreslatt ? " (nevnt i e-posten)" : ""}
                    </option>
                  ))}
                </select>
              )}
            </div>

            {alleBilder && (
              <div role="radiogroup" aria-label="Lagre som" className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[var(--surface)]">
                {(["dokument", "bilde"] as const).map((v) => (
                  <button
                    key={v}
                    type="button"
                    role="radio"
                    aria-checked={som === v}
                    onClick={() => setSom(v)}
                    className={`py-2 rounded-md text-sm font-medium ${som === v ? "bg-[var(--card)] text-[var(--foreground)] shadow-sm" : "text-[var(--muted)]"}`}
                  >
                    {v === "dokument" ? "Dokument" : "Bildedokumentasjon"}
                  </button>
                ))}
              </div>
            )}

            {som === "dokument" ? (
              <>
                <fieldset>
                  <legend className="block text-xs font-semibold uppercase tracking-wide text-[var(--muted)] mb-1.5">Kategori</legend>
                  <div className="flex flex-wrap gap-2">
                    {DOKUMENT_KATEGORIER.map((k) => (
                      <button key={k} type="button" aria-pressed={kategori === k} onClick={() => setKategori(k)} className={chip(kategori === k)}>
                        {KATEGORI_LABELS[k]}
                      </button>
                    ))}
                  </div>
                </fieldset>
                <div>
                  <label htmlFor="arkiv-mappe" className="block text-xs font-semibold uppercase tracking-wide text-[var(--muted)] mb-1.5">
                    Mappe
                  </label>
                  <select id="arkiv-mappe" value={mappe} onChange={(e) => setMappe(e.target.value)} className={felt}>
                    <option value="">Ingen mappe (øverst)</option>
                    {bolig?.mapper.map((m) => (
                      <option key={m} value={m}>
                        {m.replace(/\//g, " › ")}
                      </option>
                    ))}
                    <option value={NY_MAPPE}>Ny mappe …</option>
                  </select>
                  {mappe === NY_MAPPE && (
                    <input
                      autoFocus
                      value={nyMappe}
                      onChange={(e) => setNyMappe(e.target.value)}
                      placeholder="F.eks. Boligmappe/Faktura"
                      maxLength={400}
                      className={`${felt} mt-2`}
                      aria-label="Navn på ny mappe"
                    />
                  )}
                </div>
              </>
            ) : (
              <>
                <div>
                  <label htmlFor="arkiv-rom" className="block text-xs font-semibold uppercase tracking-wide text-[var(--muted)] mb-1.5">
                    Rom
                  </label>
                  <select id="arkiv-rom" value={rom} onChange={(e) => setRom(e.target.value)} className={felt}>
                    {STANDARD_ROM.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                    <option value={ANNET_ROM}>Annet rom …</option>
                  </select>
                  {rom === ANNET_ROM && (
                    <input autoFocus value={egetRom} onChange={(e) => setEgetRom(e.target.value)} placeholder="F.eks. Soverom 2" maxLength={60} className={`${felt} mt-2`} aria-label="Navn på rommet" />
                  )}
                </div>
                <fieldset>
                  <legend className="block text-xs font-semibold uppercase tracking-wide text-[var(--muted)] mb-1.5">Viser</legend>
                  <div className="flex flex-wrap gap-2">
                    {BILDE_TEMAER.map((t) => (
                      <button
                        key={t}
                        type="button"
                        aria-pressed={temaer.includes(t)}
                        onClick={() => setTemaer((n) => (n.includes(t) ? n.filter((x) => x !== t) : [...n, t]))}
                        className={chip(temaer.includes(t))}
                      >
                        {TEMA_LABELS[t]}
                      </button>
                    ))}
                  </div>
                </fieldset>
              </>
            )}

            {feil && (
              <p role="alert" className="px-3 py-2 rounded-lg text-sm bg-red-50 text-red-700 dark:bg-red-400/10 dark:text-red-300">
                {feil}
              </p>
            )}

            <button
              type="button"
              onClick={lagre}
              disabled={lagrer || !bolig}
              className="w-full py-3 rounded-xl bg-[var(--accent)] text-white font-semibold text-[1rem] md:text-sm disabled:opacity-50"
            >
              {lagrer ? "Lagrer…" : filer.length > 1 ? `Lagre ${filer.length} filer` : "Lagre"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
