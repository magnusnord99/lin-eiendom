"use client";

import { useState } from "react";
import { forslagMengde, PAKKE_ENHET_LABELS, type PakkeEnhet, type PakkeRad } from "@/lib/oppussingspakke";
import type { Kalkyle, Stresstest } from "@/lib/kalkyle";
import { EGEN_ENHET, STRATEGIER, STRATEGI_LABELS, type ScenarioVisning, type Strategi } from "@/lib/kandidat/kandidat";
import {
  opprettScenarioAction, oppdaterScenarioAction, slettScenarioAction, settScenarioPostAction, slettScenarioPostAction, settEgenPostAction, leggTilEgenPostAction,
} from "../actions";
import { TallFelt, Kildeetikett, kjor, kr, formatTall, inputKlasse } from "./KandidatPanel";

type Post = ScenarioVisning["poster"][number];

const enhetLabel = (enhet: string) => PAKKE_ENHET_LABELS[enhet as PakkeEnhet] ?? enhet;
const pst = (verdi: number | null) =>
  verdi == null ? "–" : `${verdi.toLocaleString("nb-NO", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;
const rodHvisNegativ = (verdi: number | null) => (verdi != null && verdi < 0 ? "text-red-600 dark:text-red-400" : "");

// Rader for poster som ikke lenger har en aktiv pakke i katalogen. De kan bare fjernes.
type Foreldrelos = { nokkel: string; navn: string; enhet: string; finnes: (s: ScenarioVisning) => Post | undefined };

function foreldreloseRader(scenarier: ScenarioVisning[], aktive: Set<number>): Foreldrelos[] {
  const rader = new Map<string, Foreldrelos>();
  for (const s of scenarier) {
    for (const p of s.poster) {
      if (p.pakkeId != null && aktive.has(p.pakkeId)) continue;
      if (p.pakkeId == null && p.enhet === EGEN_ENHET) continue;
      const nokkel = p.pakkeId != null ? `pakke-${p.pakkeId}` : `navn-${p.navn}-${p.enhet}`;
      if (rader.has(nokkel)) continue;
      rader.set(nokkel, {
        nokkel,
        navn: p.navn,
        enhet: p.enhet,
        finnes: (sc) =>
          sc.poster.find((q) => (p.pakkeId != null ? q.pakkeId === p.pakkeId : q.pakkeId == null && q.navn === p.navn && q.enhet === p.enhet)),
      });
    }
  }
  return [...rader.values()];
}

type Nokkeltall = { label: string; verdi: (k: Kalkyle) => string; rod?: (k: Kalkyle) => number | null; sterk?: boolean };

const FELLES: Nokkeltall[] = [
  { label: "Totalinvestering", verdi: (k) => kr(k.totalinvestering), sterk: true },
  { label: "herav renter og drift til boligen gir inntekt, minus leie underveis", verdi: (k) => kr(k.baerekostnad) },
  { label: "Lån", verdi: (k) => kr(k.laan) },
  { label: "Egenkapitalbehov", verdi: (k) => kr(k.egenkapital), sterk: true },
];
const VERDI: Nokkeltall[] = [
  { label: "Verdiskaping", verdi: (k) => kr(k.verdi.verdiskaping), rod: (k) => k.verdi.verdiskaping, sterk: true },
  { label: "Egenkapital i boligen", verdi: (k) => kr(k.verdi.egenkapitalIBoligen), rod: (k) => k.verdi.egenkapitalIBoligen },
  { label: "Belåningsgrad etter oppussing", verdi: (k) => pst(k.verdi.belaaningsgrad) },
  {
    label: "Verdiøkning per oppussingskrone",
    verdi: (k) => (k.salg.verdiPerOppussingskrone == null ? "–" : `${formatTall(k.salg.verdiPerOppussingskrone)} kr`),
  },
];
const LEIE: Nokkeltall[] = [
  { label: "Netto yield før skatt", verdi: (k) => pst(k.leie.nettoYield), rod: (k) => k.leie.nettoYield, sterk: true },
  { label: "Brutto yield før skatt", verdi: (k) => pst(k.leie.bruttoYield) },
  { label: "Kontantstrøm per mnd før skatt", verdi: (k) => kr(k.leie.kontantstromMnd), rod: (k) => k.leie.kontantstromMnd, sterk: true },
  { label: "Avkastning på egenkapital før skatt", verdi: (k) => pst(k.leie.egenkapitalavkastning), rod: (k) => k.leie.egenkapitalavkastning },
];
const SALG: Nokkeltall[] = [
  { label: "Fortjeneste etter skatt", verdi: (k) => kr(k.salg.fortjeneste), rod: (k) => k.salg.fortjeneste, sterk: true },
  { label: "Fortjeneste før skatt", verdi: (k) => kr(k.salg.fortjenesteForSkatt), rod: (k) => k.salg.fortjenesteForSkatt },
  { label: "Skatt", verdi: (k) => kr(k.salg.skatt) },
  { label: "Avkastning på egenkapital etter skatt", verdi: (k) => pst(k.salg.egenkapitalavkastning), rod: (k) => k.salg.egenkapitalavkastning },
];
const STRESS: Array<{ label: string; velg: (s: Stresstest) => Kalkyle }> = [
  { label: "Rente +3 prosentpoeng", velg: (s) => s.rente },
  { label: "Oppussing +20 %", velg: (s) => s.oppussing },
  { label: "Leie −10 %", velg: (s) => s.leie },
];

const celle = "px-3 py-2 align-top";
const tallcelle = `${celle} text-right tabular-nums`;
const forsteKolonne = `${celle} text-left sticky left-0 bg-[var(--card)] z-10 min-w-36 md:min-w-48`;

export default function ScenarioTabell({
  kandidatId, braI, harFellesgjeld, mangler, scenarier, pakker,
}: {
  kandidatId: number;
  braI: number | null;
  harFellesgjeld: boolean;
  // Norske navn på påkrevde kostnadsfelt som står tomme og teller som 0.
  mangler: string[];
  scenarier: ScenarioVisning[];
  pakker: PakkeRad[];
}) {
  const [feil, setFeil] = useState("");
  const [kopierFra, setKopierFra] = useState("");
  const [jobber, setJobber] = useState(false);
  // På mobil vises ett scenario om gangen, så tallene får plass ved siden av radnavnet.
  const [mobilValgt, setMobilValgt] = useState(0);
  const mobilKol = Math.min(mobilValgt, Math.max(0, scenarier.length - 1));
  // Rader som bare gjelder utleie eller salg, vises når minst ett scenario har den planen.
  const harLeie = scenarier.some((s) => s.strategi === "leie");
  const harSalg = scenarier.some((s) => s.strategi === "salg");

  const foreldrelose = foreldreloseRader(scenarier, new Set(pakker.map((p) => p.id)));
  // Egne kostnader: én rad per navn, i den rekkefølgen de ble lagt inn.
  const egne = [...new Set(scenarier.flatMap((s) => s.poster.filter((p) => p.pakkeId == null && p.enhet === EGEN_ENHET).map((p) => p.navn)))];
  const egenPost = (s: ScenarioVisning, navn: string) => s.poster.find((p) => p.pakkeId == null && p.enhet === EGEN_ENHET && p.navn === navn);
  const [nyNavn, setNyNavn] = useState("");
  const [nyBelop, setNyBelop] = useState("");
  const [nyUker, setNyUker] = useState("");

  async function leggTilEgen(e: React.FormEvent) {
    e.preventDefault();
    const belop = Number(nyBelop.replace(/\s/g, ""));
    const uker = nyUker.trim() === "" ? null : Number(nyUker.replace(",", "."));
    if (!nyNavn.trim() || !Number.isInteger(belop) || belop < 0) return setFeil("Skriv et navn og et beløp i hele kroner.");
    if (uker != null && !(uker >= 0)) return setFeil("Tiden må være et tall.");
    if (await utfor(() => leggTilEgenPostAction(kandidatId, nyNavn, { belop, uker }))) {
      setNyNavn("");
      setNyBelop("");
      setNyUker("");
    }
  }
  const kanSlette = scenarier.length > 1;

  async function utfor(handling: Parameters<typeof kjor>[0]) {
    setJobber(true);
    const feilmelding = (await kjor(handling)) ?? "";
    setFeil(feilmelding);
    setJobber(false);
    return feilmelding === "";
  }

  function krysset(scenario: ScenarioVisning, pakke: PakkeRad, paa: boolean) {
    if (!paa) return utfor(() => settScenarioPostAction(scenario.id, pakke.id, null));
    // forslagMengde gir 0 når mengden skal følge BRA-i og den mangler; da foreslås 1.
    const mengde = forslagMengde(pakke, braI) || 1;
    return utfor(() => settScenarioPostAction(scenario.id, pakke.id, { mengde, enhetspris: pakke.enhetspris }));
  }

  function nyttScenario() {
    const kilde = scenarier.find((s) => String(s.id) === kopierFra);
    const navn = kilde ? `Kopi av ${kilde.navn}`.slice(0, 100) : `Scenario ${scenarier.length + 1}`;
    return utfor(() => opprettScenarioAction(kandidatId, navn, kilde?.id));
  }

  function slett(scenario: ScenarioVisning) {
    if (!window.confirm(`Slette scenariet «${scenario.navn}»?`)) return;
    return utfor(() => slettScenarioAction(scenario.id));
  }

  const lagreScenario = (id: number, endring: Parameters<typeof oppdaterScenarioAction>[1]) =>
    kjor(() => oppdaterScenarioAction(id, endring));

  function seksjon(tittel: string, merknad?: string) {
    return (
      <tr key={tittel} className="border-t-2 border-[var(--border)]">
        <th colSpan={scenarier.length + 1} className={`${forsteKolonne} pt-4 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]`}>
          {tittel}
          {merknad && <span className="ml-2 normal-case tracking-normal font-normal italic">{merknad}</span>}
        </th>
      </tr>
    );
  }

  // Med `bare` vises tallene kun for scenarier med den strategien; de andre får en strek.
  function nokkeltallrader(rader: Nokkeltall[], gjettet: (s: ScenarioVisning) => boolean, bare?: Strategi) {
    return rader.map((r) => (
      <tr key={r.label} className="border-t border-[var(--border)]">
        <th scope="row" className={`${forsteKolonne} font-normal ${r.sterk ? "text-[var(--foreground)]" : "text-[var(--muted)]"}`}>{r.label}</th>
        {scenarier.map((s) =>
          bare != null && s.strategi !== bare ? (
            <td key={s.id} className={`${tallcelle} text-[var(--muted)]`}>–</td>
          ) : (
            <td
              key={s.id}
              className={`${tallcelle} ${r.sterk ? "font-semibold" : ""} ${gjettet(s) ? "italic" : ""} ${rodHvisNegativ(r.rod?.(s.kalkyle) ?? null) || "text-[var(--foreground)]"}`}
            >
              {r.verdi(s.kalkyle)}
            </td>
          )
        )}
      </tr>
    ));
  }

  return (
    <section className="bg-[var(--card)] rounded-xl border border-[var(--border)]">
      <div className="flex flex-wrap items-center justify-between gap-3 p-5 pb-3">
        <div>
          <h2 className="font-semibold text-[var(--foreground)]">Oppsett og kalkyle</h2>
          <p className="text-xs text-[var(--muted)]">Kryss av pakkene, anslå tiden og velg om boligen skal leies ut eller selges. Endringer lagres når du forlater feltet.</p>
        </div>
        <div className="flex items-center gap-2 max-w-full">
          <select
            aria-label="Nytt scenario"
            value={kopierFra}
            onChange={(e) => setKopierFra(e.target.value)}
            className="min-w-0 px-2 py-1.5 border border-[var(--border)] rounded-md text-sm bg-[var(--card)] text-[var(--foreground)]"
          >
            <option value="">Tomt scenario</option>
            {scenarier.map((s) => (
              <option key={s.id} value={s.id}>Kopi av «{s.navn}»</option>
            ))}
          </select>
          <button
            type="button"
            disabled={jobber}
            onClick={() => void nyttScenario()}
            className="shrink-0 whitespace-nowrap px-3 py-1.5 bg-[var(--primary)] text-white rounded-md text-sm font-semibold hover:bg-[var(--primary-light)] transition-colors disabled:opacity-50"
          >
            + Scenario
          </button>
        </div>
      </div>
      {mangler.length > 0 && (
        <p role="status" className="mx-5 mb-3 text-sm px-3 py-2 rounded-md border border-red-300 text-red-700 bg-red-50 dark:border-red-400/40 dark:text-red-300 dark:bg-red-400/10">
          Mangler: {mangler.join(", ")}. Tallene under er for gode til disse er fylt inn.
        </p>
      )}
      {feil && <p className="px-5 pb-2 text-sm text-red-600 dark:text-red-400">{feil}</p>}

      {scenarier.length > 1 && (
        <div className="md:hidden px-5 pb-3">
          <p className="text-xs text-[var(--muted)] mb-1.5">Viser ett scenario om gangen</p>
          <div role="group" aria-label="Velg scenario" className="flex flex-wrap gap-1.5">
            {scenarier.map((s, i) => (
              <button
                key={s.id}
                type="button"
                aria-pressed={i === mobilKol}
                onClick={() => setMobilValgt(i)}
                className={`px-3 py-2 rounded-md border text-sm ${
                  i === mobilKol
                    ? "bg-[var(--primary)] border-[var(--primary)] text-white font-semibold"
                    : "border-[var(--border)] text-[var(--muted)]"
                }`}
              >
                {s.navn}
              </button>
            ))}
          </div>
          {/* Skjuler de andre scenariokolonnene. Rader som går over hele bredden (colspan) vises alltid. */}
          <style>{`@media (max-width: 767px) { #scenario-tabell tr > :not(:first-child):not(:nth-child(${mobilKol + 2})):not([colspan]) { display: none; } }`}</style>
        </div>
      )}

      <div className="overflow-x-auto">
        <table id="scenario-tabell" className="w-full text-sm border-collapse">
          <thead>
            <tr>
              <th className={`${forsteKolonne} text-xs font-medium text-[var(--muted)]`}>Pakke</th>
              {scenarier.map((s) => (
                <th key={s.id} className={`${celle} min-w-48 md:min-w-56 text-left font-normal`}>
                  <div className="flex items-center gap-2">
                    <input
                      key={s.navn}
                      type="text"
                      aria-label="Navn på scenariet"
                      defaultValue={s.navn}
                      onBlur={async (e) => {
                        if (e.target.value.trim() === s.navn) return;
                        setFeil((await lagreScenario(s.id, { navn: e.target.value })) ?? "");
                      }}
                      onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                      className={`${inputKlasse} text-left font-semibold`}
                    />
                    {kanSlette && (
                      <button
                        type="button"
                        disabled={jobber}
                        onClick={() => void slett(s)}
                        title="Slett scenariet"
                        aria-label={`Slett scenariet ${s.navn}`}
                        className="text-[var(--muted)] hover:text-red-600 dark:hover:text-red-400 disabled:opacity-50 px-1"
                      >
                        ✕
                      </button>
                    )}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr className="border-t border-[var(--border)]">
              <th scope="row" className={`${forsteKolonne} font-normal text-[var(--foreground)]`}>
                Oppussing
                <span className="block text-xs text-[var(--muted)]">Velg «Ingen» når boligen leies ut eller selges som den er</span>
              </th>
              {scenarier.map((s) => (
                <td key={s.id} className={celle}>
                  <div role="group" aria-label={`Oppussing i ${s.navn}`} className="inline-flex rounded-md border border-[var(--border)] overflow-hidden">
                    {([false, true] as const).map((uten) => (
                      <button
                        key={String(uten)}
                        type="button"
                        aria-pressed={s.utenOppussing === uten}
                        disabled={jobber}
                        onClick={() => s.utenOppussing !== uten && void utfor(() => oppdaterScenarioAction(s.id, { utenOppussing: uten }))}
                        className={`px-3 py-1.5 text-sm disabled:opacity-50 ${
                          s.utenOppussing === uten ? "bg-[var(--primary)] text-white font-semibold" : "text-[var(--muted)] hover:text-[var(--foreground)]"
                        }`}
                      >
                        {uten ? "Ingen" : "Pusse opp"}
                      </button>
                    ))}
                  </div>
                </td>
              ))}
            </tr>
            {pakker.map((pakke) => (
              <tr key={pakke.id} className="border-t border-[var(--border)]">
                <th scope="row" className={`${forsteKolonne} font-normal`}>
                  <span className="text-[var(--foreground)]">{pakke.navn}</span>
                  <span className="block text-xs text-[var(--muted)]">
                    {enhetLabel(pakke.enhet)} · {kr(pakke.enhetspris)}{pakke.enhet === "fast" ? "" : ` per ${enhetLabel(pakke.enhet)}`}
                  </span>
                </th>
                {scenarier.map((s) => {
                  if (s.utenOppussing) return <td key={s.id} className={`${celle} text-[var(--muted)]`}>–</td>;
                  const post = s.poster.find((p) => p.pakkeId === pakke.id);
                  return (
                    <td key={s.id} className={celle}>
                      <div className="flex items-start gap-2">
                        <input
                          type="checkbox"
                          aria-label={`${pakke.navn} i ${s.navn}`}
                          checked={post != null}
                          disabled={jobber}
                          onChange={(e) => void krysset(s, pakke, e.target.checked)}
                          className="mt-1.5 h-4 w-4 accent-[var(--primary)]"
                        />
                        {post && (
                          <div className="flex flex-col items-end gap-0.5">
                            <div className="flex items-center gap-1">
                              <TallFelt
                                aria={`Mengde ${pakke.navn}`}
                                verdi={post.mengde}
                                etikett={null}
                                desimaler
                                bredde="w-16"
                                lagre={async (mengde) =>
                                  mengde == null
                                    ? "Skriv en mengde, eller fjern krysset."
                                    : kjor(() => settScenarioPostAction(s.id, pakke.id, { mengde, enhetspris: post.enhetspris }))
                                }
                              />
                              <span className="text-[var(--muted)]">×</span>
                              <TallFelt
                                aria={`Enhetspris ${pakke.navn}`}
                                verdi={post.enhetspris}
                                etikett={null}
                                bredde="w-24"
                                lagre={async (enhetspris) =>
                                  enhetspris == null
                                    ? "Skriv en enhetspris, eller fjern krysset."
                                    : kjor(() => settScenarioPostAction(s.id, pakke.id, { mengde: post.mengde, enhetspris }))
                                }
                              />
                            </div>
                            <span className="text-xs text-[var(--muted)] tabular-nums">= {kr(post.mengde * post.enhetspris)}</span>
                            <TallFelt
                              aria={`Tid ${pakke.navn}`}
                              verdi={post.uker}
                              etikett={null}
                              desimaler
                              enhet="uker"
                              bredde="w-16"
                              lagre={(uker) =>
                                kjor(() => settScenarioPostAction(s.id, pakke.id, { mengde: post.mengde, enhetspris: post.enhetspris, uker }))
                              }
                            />
                          </div>
                        )}
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}

            {foreldrelose.map((rad) => (
              <tr key={rad.nokkel} className="border-t border-[var(--border)]">
                <th scope="row" className={`${forsteKolonne} font-normal`}>
                  <span className="text-[var(--foreground)]">{rad.navn}</span>
                  <span className="block text-xs text-[var(--muted)]">{enhetLabel(rad.enhet)} · ikke lenger i katalogen</span>
                </th>
                {scenarier.map((s) => {
                  if (s.utenOppussing) return <td key={s.id} className={`${celle} text-[var(--muted)]`}>–</td>;
                  const post = rad.finnes(s);
                  return (
                    <td key={s.id} className={celle}>
                      {post && (
                        <div className="flex items-start gap-2">
                          <input
                            type="checkbox"
                            aria-label={`${rad.navn} i ${s.navn}`}
                            checked
                            disabled={jobber}
                            onChange={() => void utfor(() => slettScenarioPostAction(post.id))}
                            className="mt-0.5 h-4 w-4 accent-[var(--primary)]"
                          />
                          <span className="tabular-nums text-[var(--foreground)]">
                            {formatTall(post.mengde)} × {kr(post.enhetspris)}
                            <span className="block text-xs text-[var(--muted)]">= {kr(post.mengde * post.enhetspris)}</span>
                          </span>
                        </div>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}

            {egne.map((navn) => (
              <tr key={`egen-${navn}`} className="border-t border-[var(--border)]">
                <th scope="row" className={`${forsteKolonne} font-normal`}>
                  <span className="text-[var(--foreground)] break-words">{navn}</span>
                  <span className="block text-xs text-[var(--muted)]">egen kostnad</span>
                </th>
                {scenarier.map((s) => {
                  if (s.utenOppussing) return <td key={s.id} className={`${celle} text-[var(--muted)]`}>–</td>;
                  const post = egenPost(s, navn);
                  // Et nytt kryss henter beløp og tid fra et scenario som har kostnaden.
                  const mal = scenarier.map((sc) => egenPost(sc, navn)).find(Boolean);
                  return (
                    <td key={s.id} className={celle}>
                      <div className="flex items-start gap-2">
                        <input
                          type="checkbox"
                          aria-label={`${navn} i ${s.navn}`}
                          checked={post != null}
                          disabled={jobber}
                          onChange={() =>
                            void utfor(() =>
                              settEgenPostAction(s.id, navn, post ? null : { belop: mal?.enhetspris ?? 0, uker: mal?.uker ?? null })
                            )
                          }
                          className="mt-2 h-4 w-4 accent-[var(--primary)]"
                        />
                        {post && (
                          <div className="flex flex-col items-end gap-1">
                            <TallFelt aria={`Beløp ${navn} i ${s.navn}`} verdi={post.enhetspris} etikett={null} enhet="kr" bredde="w-28"
                              lagre={(v) => kjor(() => settEgenPostAction(s.id, navn, { belop: v ?? 0 }))} />
                            <TallFelt aria={`Tid ${navn} i ${s.navn}`} verdi={post.uker} etikett={null} desimaler enhet="uker" bredde="w-16"
                              lagre={(uker) => kjor(() => settEgenPostAction(s.id, navn, { belop: post.enhetspris, uker }))} />
                          </div>
                        )}
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
            <tr className="border-t border-[var(--border)]">
              <td colSpan={scenarier.length + 1} className={celle}>
                <form onSubmit={leggTilEgen} className="flex flex-wrap items-end gap-2">
                  <label className="block">
                    <span className="block text-xs text-[var(--muted)] mb-1">Egen kostnad</span>
                    <input type="text" value={nyNavn} maxLength={100} placeholder="F.eks. rigg og container" onChange={(e) => setNyNavn(e.target.value)}
                      className={`${inputKlasse} w-56 text-left`} />
                  </label>
                  <label className="block">
                    <span className="block text-xs text-[var(--muted)] mb-1">Beløp (kr)</span>
                    <input type="text" inputMode="numeric" value={nyBelop} onChange={(e) => setNyBelop(e.target.value)} className={`${inputKlasse} w-28`} />
                  </label>
                  <label className="block">
                    <span className="block text-xs text-[var(--muted)] mb-1">Tid (uker)</span>
                    <input type="text" inputMode="decimal" value={nyUker} placeholder="–" onChange={(e) => setNyUker(e.target.value)} className={`${inputKlasse} w-20`} />
                  </label>
                  <button type="submit" disabled={jobber || !nyNavn.trim() || !nyBelop.trim()}
                    className="px-3 py-2 rounded-md text-sm font-medium border border-[var(--border)] text-[var(--foreground)] hover:bg-[var(--surface)] disabled:opacity-50">
                    + Legg til
                  </button>
                  {scenarier.length > 1 && <span className="text-xs text-[var(--muted)] pb-2">Legges inn i alle scenariene. Fjern krysset der den ikke gjelder.</span>}
                </form>
              </td>
            </tr>

            <tr className="border-t border-[var(--border)]">
              <th scope="row" className={`${forsteKolonne} font-semibold text-[var(--foreground)]`}>Oppussing</th>
              {scenarier.map((s) => (
                <td key={s.id} className={`${tallcelle} font-semibold text-[var(--foreground)]`}>{s.utenOppussing ? "Ingen" : kr(s.kalkyle.oppussing)}</td>
              ))}
            </tr>
            <tr className="border-t border-[var(--border)]">
              <th scope="row" className={`${forsteKolonne} font-normal text-[var(--foreground)]`}>
                Oppussingstid
                <span className="block text-xs text-[var(--muted)]">Tom: summen av tidene over</span>
              </th>
              {scenarier.map((s) => (
                <td key={s.id} className={tallcelle}>
                  {s.utenOppussing ? <span className="text-[var(--muted)]">–</span> :
                  <TallFelt aria={`Oppussingstid ${s.navn}`} verdi={s.byggetidAuto ? null : s.byggetidMnd} reserve={s.byggetidFraPakker}
                    etikett={null} desimaler enhet="mnd" bredde="w-16"
                    lagre={(v) => lagreScenario(s.id, { byggetidMnd: v })} />}
                </td>
              ))}
            </tr>
            <tr className="border-t border-[var(--border)]">
              <th scope="row" className={`${forsteKolonne} font-normal text-[var(--foreground)]`}>
                Leie under oppussingen
                <span className="block text-xs text-[var(--muted)]">Per måned mens arbeidet pågår. Tom: ingen</span>
              </th>
              {scenarier.map((s) => (
                <td key={s.id} className={tallcelle}>
                  {s.utenOppussing ? <span className="text-[var(--muted)]">–</span> :
                  <TallFelt aria={`Leie under oppussingen ${s.navn}`} verdi={s.leieUnderOppussingMnd > 0 ? s.leieUnderOppussingMnd : null}
                    etikett={null} bredde="w-28"
                    lagre={(v) => lagreScenario(s.id, { leieUnderOppussingMnd: v })} />}
                </td>
              ))}
            </tr>

            {seksjon("Etter oppussingen", "leie eller salgssum kommer først inn når oppussingen er ferdig")}
            <tr className="border-t border-[var(--border)]">
              <th scope="row" className={`${forsteKolonne} font-normal text-[var(--foreground)]`}>Plan</th>
              {scenarier.map((s) => (
                <td key={s.id} className={tallcelle}>
                  <div role="radiogroup" aria-label={`Plan for ${s.navn}`} className="inline-flex rounded-md border border-[var(--border)] overflow-hidden">
                    {STRATEGIER.map((strategi) => (
                      <button
                        key={strategi}
                        type="button"
                        role="radio"
                        aria-checked={s.strategi === strategi}
                        disabled={jobber}
                        onClick={() => s.strategi !== strategi && void utfor(() => oppdaterScenarioAction(s.id, { strategi }))}
                        className={`px-3 py-1.5 text-sm font-medium transition-colors disabled:opacity-50 ${
                          s.strategi === strategi
                            ? "bg-[var(--primary)] text-white"
                            : "bg-[var(--card)] text-[var(--muted)] hover:text-[var(--foreground)]"
                        }`}
                      >
                        {STRATEGI_LABELS[strategi]}
                      </button>
                    ))}
                  </div>
                </td>
              ))}
            </tr>
            {harLeie && (
            <tr className="border-t border-[var(--border)]">
              <th scope="row" className={`${forsteKolonne} font-normal text-[var(--foreground)]`}>
                Leie per mnd
                <span className="block text-xs text-[var(--muted)]">Tom: BRA-i × standard leie per m²</span>
              </th>
              {scenarier.map((s) => (
                <td key={s.id} className={tallcelle}>
                  {s.strategi === "leie" ? (
                    <TallFelt aria={`Leie per måned ${s.navn}`} verdi={s.leieGjettet ? null : s.leieMnd} reserve={s.leieMnd}
                      etikett={s.leieGjettet ? "gjettet" : null} etikettForan bredde="w-28"
                      lagre={(v) => lagreScenario(s.id, { leieMnd: v })} />
                  ) : (
                    <span className="text-[var(--muted)]">–</span>
                  )}
                </td>
              ))}
            </tr>
            )}
            <tr className="border-t border-[var(--border)]">
              <th scope="row" className={`${forsteKolonne} font-normal text-[var(--foreground)]`}>
                Verdi etter oppussing
                <span className="block text-xs text-[var(--muted)]">
                  {harSalg ? "Salgsprisen når boligen selges. " : ""}Tom: kjøpesum + oppussing
                </span>
              </th>
              {scenarier.map((s) => (
                <td key={s.id} className={tallcelle}>
                  <TallFelt aria={`Verdi etter oppussing ${s.navn}`} verdi={s.verdiEtterGjettet ? null : s.verdiEtter} reserve={s.verdiEtter}
                    etikett={s.verdiEtterGjettet ? "gjettet" : null} etikettForan bredde="w-28"
                    lagre={(v) => lagreScenario(s.id, { verdiEtter: v })} />
                </td>
              ))}
            </tr>
            {harSalg && (
            <tr className="border-t border-[var(--border)]">
              <th scope="row" className={`${forsteKolonne} font-normal text-[var(--foreground)]`}>
                Salgstid
                <span className="block text-xs text-[var(--muted)]">Fra ferdig oppusset til pengene er på konto</span>
              </th>
              {scenarier.map((s) => (
                <td key={s.id} className={tallcelle}>
                  {s.strategi === "salg" ? (
                    <TallFelt aria={`Salgstid ${s.navn}`} verdi={s.salgstidMnd} etikett={null} desimaler enhet="mnd" bredde="w-16"
                      lagre={(v) => lagreScenario(s.id, { salgstidMnd: v ?? 0 })} />
                  ) : (
                    <span className="text-[var(--muted)]">–</span>
                  )}
                </td>
              ))}
            </tr>
            )}

            {seksjon("Investering")}
            {nokkeltallrader(FELLES, () => false)}
            {seksjon("Verdi", "verdien etter oppussing minus det dere har lagt ut, før salgskostnader og skatt")}
            {nokkeltallrader(VERDI, (s) => s.verdiEtterGjettet)}
            {harLeie && seksjon("Leie ut")}
            {harLeie && nokkeltallrader(LEIE, (s) => s.leieGjettet, "leie")}
            {harSalg && seksjon("Selge", harFellesgjeld ? "Fellesgjelden følger boligen ved salg og er holdt utenfor." : undefined)}
            {harSalg && nokkeltallrader(SALG, (s) => s.verdiEtterGjettet, "salg")}
            {seksjon(
              "Stresstest",
              harLeie && harSalg
                ? "kontantstrøm per mnd før skatt ved utleie, fortjeneste etter skatt ved salg"
                : harSalg ? "fortjeneste etter skatt" : "kontantstrøm per mnd før skatt",
            )}
            {STRESS.map((st) => (
                <tr key={st.label} className="border-t border-[var(--border)]">
                  <th scope="row" className={`${forsteKolonne} font-normal text-[var(--foreground)]`}>{st.label}</th>
                  {scenarier.map((s) => {
                    const k = st.velg(s.stresstest);
                    return (
                      <td key={s.id} className={tallcelle}>
                        {s.strategi === "leie" ? (
                          <span className={`block ${s.leieGjettet ? "italic" : ""} ${rodHvisNegativ(k.leie.kontantstromMnd) || "text-[var(--foreground)]"}`}>
                            {kr(k.leie.kontantstromMnd)} /mnd
                          </span>
                        ) : (
                          <span className={`block ${s.verdiEtterGjettet ? "italic" : ""} ${rodHvisNegativ(k.salg.fortjeneste) || "text-[var(--foreground)]"}`}>
                            {kr(k.salg.fortjeneste)}
                          </span>
                        )}
                      </td>
                    );
                  })}
                </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-[var(--muted)] p-5 pt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="inline-flex items-center gap-1"><Kildeetikett etikett="gjettet" /> og tall i kursiv bygger på et gjettet tall.</span>
        <span>Skriv inn egen leie eller verdi for å erstatte gjetningen; tøm feltet for å gå tilbake til den.</span>
        <span>Rødt er negativt.</span>
      </p>
    </section>
  );
}
