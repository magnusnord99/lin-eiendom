"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LAAN_TYPER, LAAN_TYPE_LABELS } from "@/lib/okonomi";
import { formatHeleKr, tolkBelop } from "@/lib/penger";
import BildeGalleri from "./BildeGalleri";
import Link from "next/link";
import {
  KANDIDAT_STATUSER, KANDIDAT_STATUS_LABELS, paakrevdeKostnadsfelt,
  type KandidatRad, type KandidatStatus, type Feltkilde, type ScenarioVisning, type Kostnadsfelt, type KandidatGrunnlag,
} from "@/lib/kandidat/kandidat";
import GjorOmDialog from "./GjorOmDialog";
import type { KalkyleStandard } from "@/lib/innstilling";
import { oppdaterKandidatAction, oppdaterFraFinnAction, settStatusAction, slettKandidatAction, type HandlingResultat } from "../actions";

// Norske navn på felt som kan endre seg ved oppdatering fra FINN.
const FELT_NAVN: Record<string, string> = {
  tittel: "tittel", adresse: "adresse", postnummer: "postnummer", poststed: "poststed", lat: "breddegrad", lng: "lengdegrad",
  boligtype: "boligtype", eieform: "eieform", braI: "BRA-i", bra: "BRA", tomteareal: "tomteareal", rom: "rom",
  soverom: "soverom", byggeaar: "byggeår", energimerke: "energimerke", beskrivelse: "beskrivelse", bilder: "bilder",
  prisantydning: "prisantydning", omkostninger: "omkostninger", fellesgjeld: "fellesgjeld", formuesverdi: "formuesverdi",
  felleskostMnd: "felleskostnader", kommunaleAvgAar: "kommunale avgifter", eiendomsskattAar: "eiendomsskatt",
};

const UVENTET = "Noe gikk galt. Prøv igjen.";
export const inputKlasse =
  "w-full px-2 py-1 border border-[var(--border)] rounded-md text-sm text-right tabular-nums focus:outline-none focus:ring-2 focus:ring-[var(--primary)] focus:border-transparent bg-[var(--card)] text-[var(--foreground)] placeholder:italic placeholder:text-[var(--muted)]";
const tekstKlasse =
  "w-full px-2 py-1 border border-[var(--border)] rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)] focus:border-transparent bg-[var(--card)] text-[var(--foreground)]";

export const kr = (verdi: number) => formatHeleKr(verdi);

export function formatTall(verdi: number, gruppering = true): string {
  return verdi.toLocaleString("nb-NO", { maximumFractionDigits: 2, useGrouping: gruppering });
}

// Kjører en action og gir feilmeldingen tilbake, eller null når det gikk bra.
export async function kjor(handling: () => Promise<HandlingResultat>): Promise<string | null> {
  try {
    const resultat = await handling();
    return resultat.ok ? null : resultat.feilmelding;
  } catch {
    return UVENTET;
  }
}

// Hvor et tall kommer fra. «standard» og «gjettet» brukes når feltet står tomt og
// kalkylen bruker en reserveverdi; «FINN» når verdien er hentet fra annonsen.
// «mangler» brukes for påkrevde kostnadsfelt som står tomme og teller som 0.
export type Etikett = "FINN" | "standard" | "gjettet" | "prisantydning" | "mangler";

// Varselstil for tall som mangler. Skiller seg fra kildeetikettene, og virker i lys og mørk modus.
export const advarselKlasse =
  "text-[10px] font-semibold px-1.5 py-0.5 rounded border border-red-300 text-red-700 bg-red-50 dark:border-red-400/40 dark:text-red-300 dark:bg-red-400/10 whitespace-nowrap";

export function Kildeetikett({ etikett }: { etikett: Etikett | null }) {
  if (!etikett) return null;
  if (etikett === "mangler") return <span className={advarselKlasse}>mangler, teller som 0</span>;
  if (etikett === "FINN") {
    return (
      <span className="text-[10px] font-semibold uppercase tracking-wide px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300">
        FINN
      </span>
    );
  }
  return <span className={`text-xs text-[var(--muted)] ${etikett === "gjettet" ? "italic" : ""}`}>{etikett}</span>;
}

type Tolking = { verdi: number | null } | { feil: string };

function tolkTall(tekst: string, desimaler: boolean): Tolking {
  if (tekst.trim() === "") return { verdi: null };
  const verdi = tolkBelop(tekst.replace("%", ""));
  if (verdi == null) return { feil: "Skriv et tall." };
  if (!desimaler && !Number.isInteger(verdi)) return { feil: "Skriv et helt tall." };
  return { verdi };
}

// Tallfelt som lagres når det forlates. Står det tomt, vises reserveverdien som
// plassholder i kursiv. Å tømme feltet gir reserveverdien tilbake.
export function TallFelt({
  verdi, reserve, etikett, lagre, desimaler = false, gruppering = true, enhet, bredde = "w-32", etikettForan = false, aria,
}: {
  verdi: number | null;
  reserve?: number | null;
  etikett: Etikett | null;
  lagre: (verdi: number | null) => Promise<string | null>;
  desimaler?: boolean;
  gruppering?: boolean;
  enhet?: string;
  bredde?: string;
  etikettForan?: boolean;
  aria: string;
}) {
  const [feil, setFeil] = useState("");
  const tekst = verdi == null ? "" : formatTall(verdi, gruppering);

  async function vedBlur(e: React.FocusEvent<HTMLInputElement>) {
    const tolket = tolkTall(e.target.value, desimaler);
    if ("feil" in tolket) return setFeil(tolket.feil);
    if (tolket.verdi === verdi) return setFeil("");
    setFeil((await lagre(tolket.verdi)) ?? "");
  }

  const merke = <Kildeetikett etikett={etikett} />;
  return (
    <span className="inline-flex flex-col items-end">
      <span className="inline-flex items-center gap-1.5">
        {etikettForan && merke}
        <input
          key={tekst}
          type="text"
          inputMode={desimaler ? "decimal" : "numeric"}
          aria-label={aria}
          defaultValue={tekst}
          placeholder={reserve != null ? formatTall(reserve, gruppering) : "–"}
          onBlur={vedBlur}
          onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
          className={`${inputKlasse} ${bredde} ${feil ? "border-red-500" : ""}`}
        />
        {enhet && <span className="text-xs text-[var(--muted)] whitespace-nowrap">{enhet}</span>}
        {!etikettForan && merke}
      </span>
      {feil && <span className="text-xs text-red-600 dark:text-red-400 mt-0.5">{feil}</span>}
    </span>
  );
}

function TekstFelt({
  verdi, etikett, lagre, aria, flerlinjet = false,
}: {
  verdi: string | null;
  etikett: Etikett | null;
  lagre: (verdi: string | null) => Promise<string | null>;
  aria: string;
  flerlinjet?: boolean;
}) {
  const [feil, setFeil] = useState("");
  async function vedBlur(e: React.FocusEvent<HTMLInputElement | HTMLTextAreaElement>) {
    const ny = e.target.value.trim() === "" ? null : e.target.value;
    if ((ny?.trim() ?? null) === verdi) return setFeil("");
    setFeil((await lagre(ny)) ?? "");
  }
  const felles = { "aria-label": aria, defaultValue: verdi ?? "", onBlur: vedBlur };
  return (
    <span className="flex flex-col">
      <span className="flex items-center gap-1.5">
        {flerlinjet ? (
          <textarea key={verdi ?? ""} {...felles} rows={4} className={`${tekstKlasse} ${feil ? "border-red-500" : ""}`} />
        ) : (
          <input key={verdi ?? ""} {...felles} type="text" className={`${tekstKlasse} ${feil ? "border-red-500" : ""}`} />
        )}
        <Kildeetikett etikett={etikett} />
      </span>
      {feil && <span className="text-xs text-red-600 dark:text-red-400 mt-0.5">{feil}</span>}
    </span>
  );
}

function Rad({ label, hjelp, children }: { label: string; hjelp?: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <span className="text-sm text-[var(--foreground)]">
        {label}
        {hjelp && <span className="block text-xs text-[var(--muted)]">{hjelp}</span>}
      </span>
      {children}
    </div>
  );
}

const kortKlasse = "bg-[var(--card)] rounded-xl border border-[var(--border)] p-5";

function Pristall({ label, verdi }: { label: string; verdi: string }) {
  return (
    <div className="pb-0.5">
      <p className="text-xs text-[var(--muted)]">{label}</p>
      <p className="text-base font-semibold tabular-nums text-[var(--foreground)]">{verdi}</p>
    </div>
  );
}

export default function KandidatPanel({
  kandidat, feltkilder, standard, grunnlag, bilder, scenarier, eiendomFinnes, resultat,
}: {
  // Resultatkortene, vist rett under overskriften.
  resultat?: React.ReactNode;
  scenarier: ScenarioVisning[];
  // Kjøpesum, løpende kostnader og lån regnet på serveren på samme måte som kalkylen.
  grunnlag: KandidatGrunnlag;
  // Om eiendommen kandidaten ble gjort om til fortsatt finnes.
  eiendomFinnes: boolean;
  kandidat: KandidatRad;
  feltkilder: Record<string, Feltkilde>;
  standard: KalkyleStandard;
  bilder: string[];
}) {
  const [feil, setFeil] = useState("");
  // Åpen fra start når BRA-i mangler; lukkes ikke av seg selv når feltet fylles ut.
  const [faktaAapen] = useState(kandidat.braI == null);
  const id = kandidat.id;

  const lagre = (felt: string) => (verdi: string | number | null) => kjor(() => oppdaterKandidatAction(id, { [felt]: verdi }));
  const fraFinn = (felt: string): Etikett | null => (feltkilder[felt] === "finn" ? "FINN" : null);
  // Tomt felt med reserveverdi viser «standard»; ellers FINN eller ingenting.
  const etikettFor = (felt: keyof KandidatRad): Etikett | null => (kandidat[felt] == null ? "standard" : fraFinn(felt));
  // Kostnadsfelt som må være satt for denne eieformen: tomt viser «mangler, teller som 0».
  const paakrevd = paakrevdeKostnadsfelt(kandidat.eieform);
  const kostnadEtikett = (felt: Kostnadsfelt): Etikett | null =>
    kandidat[felt] == null ? (paakrevd.includes(felt) ? "mangler" : null) : fraFinn(felt);

  const nokkelfakta = [
    kandidat.boligtype,
    kandidat.braI != null ? `${formatTall(kandidat.braI)} m² BRA-i` : null,
    kandidat.byggeaar != null ? String(kandidat.byggeaar) : null,
    kandidat.energimerke ? `energimerke ${kandidat.energimerke}` : null,
    kandidat.eieform,
  ].filter(Boolean);

  async function endreStatus(status: KandidatStatus) {
    setFeil((await kjor(() => settStatusAction(id, status))) ?? "");
  }

  const finnLenke = kandidat.finnkode ? `https://www.finn.no/realestate/homes/ad.html?finnkode=${kandidat.finnkode}` : null;

  return (
    <div className="space-y-6">
      <header>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold text-[var(--foreground)]">
              {kandidat.adresse}
              {kandidat.poststed && <span className="font-normal text-[var(--muted)]">, {kandidat.poststed}</span>}
            </h1>
            {kandidat.tittel && <p className="text-sm text-[var(--muted)] mt-0.5">{kandidat.tittel}</p>}
            <p className="text-sm text-[var(--foreground)] mt-1">
              {nokkelfakta.length > 0 ? nokkelfakta.join(" · ") : <span className="text-[var(--muted)]">Ingen fakta lagt inn ennå.</span>}
              {finnLenke && (
                <a href={finnLenke} target="_blank" rel="noopener noreferrer" className="ml-3 text-[var(--primary-text)] hover:underline">
                  Åpne annonsen ↗
                </a>
              )}
            </p>
            {/* Prisen kalkylen regner med, godt synlig. */}
            <div className="flex flex-wrap items-end gap-x-8 gap-y-2 mt-4">
              <div>
                <p className="text-xs text-[var(--muted)]">
                  {kandidat.kjopesum != null ? "Kjøpesum" : kandidat.prisantydning != null ? "Prisantydning" : "Pris"}
                </p>
                <p className="text-3xl font-bold tabular-nums text-[var(--foreground)]">
                  {kandidat.kjopesum != null || kandidat.prisantydning != null ? kr(grunnlag.kjopesum) : "Ikke satt"}
                </p>
              </div>
              {kandidat.kjopesum != null && kandidat.prisantydning != null && kandidat.kjopesum !== kandidat.prisantydning && (
                <Pristall label="Prisantydning" verdi={kr(kandidat.prisantydning)} />
              )}
              {(kandidat.omkostninger ?? 0) > 0 && <Pristall label="Omkostninger" verdi={kr(kandidat.omkostninger ?? 0)} />}
              {(kandidat.fellesgjeld ?? 0) > 0 && <Pristall label="Fellesgjeld" verdi={kr(kandidat.fellesgjeld ?? 0)} />}
              {(kandidat.braI ?? 0) > 0 && grunnlag.kjopesum > 0 && (
                <Pristall label="Pris per m²" verdi={kr(Math.round((grunnlag.kjopesum + (kandidat.fellesgjeld ?? 0)) / (kandidat.braI ?? 1)))} />
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {kandidat.status === "kjopt" ? (
              <span className="text-sm text-[var(--foreground)]">
                <span className="text-[var(--muted)]">Status </span>
                {KANDIDAT_STATUS_LABELS.kjopt}
              </span>
            ) : (
              <>
                <label className="text-sm text-[var(--muted)]" htmlFor="kandidat-status">Status</label>
                <select
                  id="kandidat-status"
                  value={kandidat.status}
                  onChange={(e) => void endreStatus(e.target.value as KandidatStatus)}
                  className="px-2 py-1.5 border border-[var(--border)] rounded-md text-sm bg-[var(--card)] text-[var(--foreground)]"
                >
                  {KANDIDAT_STATUSER.filter((s) => s !== "kjopt").map((s) => (
                    <option key={s} value={s}>{KANDIDAT_STATUS_LABELS[s]}</option>
                  ))}
                </select>
              </>
            )}
            <div className="flex items-start gap-2" data-plass="kandidat-handlinger">
              {kandidat.finnkode && <OppdaterFraFinn id={id} />}
              {kandidat.eiendomId == null ? (
                <GjorOmDialog
                  kandidatId={id}
                  scenarier={scenarier}
                  kjopesum={grunnlag.kjopesum}
                  harKjopesum={kandidat.kjopesum != null || kandidat.prisantydning != null}
                />
              ) : eiendomFinnes ? (
                <Link href={`/admin/boliger/${kandidat.eiendomId}`} className="px-3 py-1.5 bg-[var(--primary)] text-white rounded-md text-sm font-medium hover:opacity-90">
                  Åpne eiendommen
                </Link>
              ) : (
                <span className="text-sm text-[var(--muted)] py-1.5">Eiendommen er slettet</span>
              )}
            </div>
          </div>
        </div>
        {feil && <p className="text-sm text-red-600 dark:text-red-400 mt-2">{feil}</p>}
        <BildeGalleri bilder={bilder} />
      </header>

      {resultat}

      <details className={kortKlasse} open={faktaAapen}>
        <summary className="font-semibold text-[var(--foreground)] cursor-pointer">Fakta om boligen</summary>
        <div className="grid md:grid-cols-2 gap-x-8 mt-3">
          <Rad label="Adresse"><span className="w-44 sm:w-64"><TekstFelt aria="Adresse" verdi={kandidat.adresse} etikett={fraFinn("adresse")} lagre={lagre("adresse")} /></span></Rad>
          <Rad label="Tittel"><span className="w-44 sm:w-64"><TekstFelt aria="Tittel" verdi={kandidat.tittel} etikett={fraFinn("tittel")} lagre={lagre("tittel")} /></span></Rad>
          <Rad label="Postnummer"><span className="w-44 sm:w-64"><TekstFelt aria="Postnummer" verdi={kandidat.postnummer} etikett={fraFinn("postnummer")} lagre={lagre("postnummer")} /></span></Rad>
          <Rad label="Poststed"><span className="w-44 sm:w-64"><TekstFelt aria="Poststed" verdi={kandidat.poststed} etikett={fraFinn("poststed")} lagre={lagre("poststed")} /></span></Rad>
          <Rad label="Boligtype"><span className="w-44 sm:w-64"><TekstFelt aria="Boligtype" verdi={kandidat.boligtype} etikett={fraFinn("boligtype")} lagre={lagre("boligtype")} /></span></Rad>
          <Rad label="Eieform"><span className="w-44 sm:w-64"><TekstFelt aria="Eieform" verdi={kandidat.eieform} etikett={fraFinn("eieform")} lagre={lagre("eieform")} /></span></Rad>
          <Rad label="BRA-i" hjelp="Brukes til å gjette leie">
            <TallFelt aria="BRA-i" verdi={kandidat.braI} etikett={fraFinn("braI")} enhet="m²" bredde="w-24" lagre={lagre("braI")} />
          </Rad>
          <Rad label="BRA">
            <TallFelt aria="BRA" verdi={kandidat.bra} etikett={fraFinn("bra")} enhet="m²" bredde="w-24" lagre={lagre("bra")} />
          </Rad>
          <Rad label="Tomteareal">
            <TallFelt aria="Tomteareal" verdi={kandidat.tomteareal} etikett={fraFinn("tomteareal")} enhet="m²" bredde="w-24" lagre={lagre("tomteareal")} />
          </Rad>
          <Rad label="Rom">
            <TallFelt aria="Rom" verdi={kandidat.rom} etikett={fraFinn("rom")} bredde="w-24" lagre={lagre("rom")} />
          </Rad>
          <Rad label="Soverom">
            <TallFelt aria="Soverom" verdi={kandidat.soverom} etikett={fraFinn("soverom")} bredde="w-24" lagre={lagre("soverom")} />
          </Rad>
          <Rad label="Byggeår">
            <TallFelt aria="Byggeår" verdi={kandidat.byggeaar} etikett={fraFinn("byggeaar")} gruppering={false} bredde="w-24" lagre={lagre("byggeaar")} />
          </Rad>
          <Rad label="Energimerke"><span className="w-44 sm:w-64"><TekstFelt aria="Energimerke" verdi={kandidat.energimerke} etikett={fraFinn("energimerke")} lagre={lagre("energimerke")} /></span></Rad>
          <Rad label="Formuesverdi">
            <TallFelt aria="Formuesverdi" verdi={kandidat.formuesverdi} etikett={fraFinn("formuesverdi")} enhet="kr" lagre={lagre("formuesverdi")} />
          </Rad>
        </div>
        <div className="mt-3">
          <p className="text-sm text-[var(--foreground)] mb-1">Beskrivelse</p>
          <TekstFelt aria="Beskrivelse" verdi={kandidat.beskrivelse} etikett={fraFinn("beskrivelse")} lagre={lagre("beskrivelse")} flerlinjet />
        </div>
      </details>

      <div className="grid lg:grid-cols-2 gap-6">
        <section className={kortKlasse}>
          <h2 className="font-semibold text-[var(--foreground)] mb-2">Kjøp og finansiering</h2>
          <Rad label="Kjøpesum" hjelp="Tom betyr prisantydning">
            <TallFelt aria="Kjøpesum" verdi={kandidat.kjopesum} reserve={kandidat.prisantydning}
              etikett={kandidat.kjopesum == null && kandidat.prisantydning != null ? "prisantydning" : null}
              enhet="kr" lagre={lagre("kjopesum")} />
          </Rad>
          <Rad label="Prisantydning">
            <TallFelt aria="Prisantydning" verdi={kandidat.prisantydning} etikett={fraFinn("prisantydning")} enhet="kr" lagre={lagre("prisantydning")} />
          </Rad>
          <Rad label="Omkostninger">
            <TallFelt aria="Omkostninger" verdi={kandidat.omkostninger} etikett={kostnadEtikett("omkostninger")} enhet="kr" lagre={lagre("omkostninger")} />
          </Rad>
          <Rad label="Fellesgjeld">
            <TallFelt aria="Fellesgjeld" verdi={kandidat.fellesgjeld} etikett={kostnadEtikett("fellesgjeld")} enhet="kr" lagre={lagre("fellesgjeld")} />
          </Rad>
          <Rad label="Belåningsgrad" hjelp={`Lån ${kr(grunnlag.laan)}`}>
            <TallFelt aria="Belåningsgrad" verdi={kandidat.belaaningsgrad} reserve={standard.belaaningsgrad}
              etikett={etikettFor("belaaningsgrad")} desimaler enhet="%" bredde="w-20" lagre={lagre("belaaningsgrad")} />
          </Rad>
          <Rad label="Rente">
            <TallFelt aria="Rente" verdi={kandidat.rente} reserve={standard.rente}
              etikett={etikettFor("rente")} desimaler enhet="%" bredde="w-20" lagre={lagre("rente")} />
          </Rad>
          <Rad label="Lånetype">
            <select
              aria-label="Lånetype"
              value={kandidat.laanType}
              onChange={async (e) => setFeil((await lagre("laanType")(e.target.value)) ?? "")}
              className="px-2 py-1 border border-[var(--border)] rounded-md text-sm bg-[var(--card)] text-[var(--foreground)]"
            >
              {LAAN_TYPER.map((t) => (
                <option key={t} value={t}>{LAAN_TYPE_LABELS[t]}</option>
              ))}
            </select>
          </Rad>
          <Rad label="Løpetid">
            <TallFelt aria="Løpetid" verdi={kandidat.lopetidAar} reserve={standard.lopetidAar}
              etikett={etikettFor("lopetidAar")} enhet="år" bredde="w-20" lagre={lagre("lopetidAar")} />
          </Rad>
        </section>

        <section className={kortKlasse}>
          <h2 className="font-semibold text-[var(--foreground)] mb-2">Løpende kostnader</h2>
          <Rad label="Felleskostnader">
            <TallFelt aria="Felleskostnader per måned" verdi={kandidat.felleskostMnd} etikett={kostnadEtikett("felleskostMnd")} enhet="kr/mnd" lagre={lagre("felleskostMnd")} />
          </Rad>
          <Rad label="Kommunale avgifter">
            <TallFelt aria="Kommunale avgifter per år" verdi={kandidat.kommunaleAvgAar} etikett={kostnadEtikett("kommunaleAvgAar")} enhet="kr/år" lagre={lagre("kommunaleAvgAar")} />
          </Rad>
          <Rad label="Eiendomsskatt">
            <TallFelt aria="Eiendomsskatt per år" verdi={kandidat.eiendomsskattAar} etikett={kostnadEtikett("eiendomsskattAar")} enhet="kr/år" lagre={lagre("eiendomsskattAar")} />
          </Rad>
          <Rad label="Forsikring">
            <TallFelt aria="Forsikring per år" verdi={kandidat.forsikringAar} etikett={null} enhet="kr/år" lagre={lagre("forsikringAar")} />
          </Rad>
          <Rad label="Annet">
            <TallFelt aria="Annet per år" verdi={kandidat.annetAar} etikett={null} enhet="kr/år" lagre={lagre("annetAar")} />
          </Rad>
          <div className="flex justify-between border-t border-[var(--border)] mt-2 pt-2 text-sm font-semibold text-[var(--foreground)]">
            <span>Sum</span>
            <span className="tabular-nums">{kr(grunnlag.lopendePerAar)} /år · {kr(grunnlag.lopendePerAar / 12)} /mnd</span>
          </div>
          <p className="text-xs text-[var(--muted)] mt-3">
            Tomme felt teller som 0. Leie, verdi etter oppussing og byggetid settes per scenario under.
          </p>
        </section>
      </div>


    </div>
  );
}

export function KandidatNotat({ id, notat }: { id: number; notat: string | null }) {
  return (
    <section className={kortKlasse}>
      <h2 className="font-semibold text-[var(--foreground)] mb-2">Notat</h2>
      <TekstFelt aria="Notat" verdi={notat} etikett={null} lagre={(verdi) => kjor(() => oppdaterKandidatAction(id, { notat: verdi }))} flerlinjet />
    </section>
  );
}

function OppdaterFraFinn({ id }: { id: number }) {
  const router = useRouter();
  const [laster, setLaster] = useState(false);
  const [melding, setMelding] = useState<{ tekst: string; feil: boolean } | null>(null);

  async function oppdater() {
    setLaster(true);
    setMelding(null);
    try {
      const resultat = await oppdaterFraFinnAction(id);
      if (resultat.ok) {
        setMelding({
          tekst: resultat.endret.length > 0 ? `Endret: ${resultat.endret.map((f) => FELT_NAVN[f] ?? f).join(", ")}` : "Ingen endringer",
          feil: false,
        });
        router.refresh();
      } else {
        setMelding({ tekst: resultat.feilmelding, feil: true });
      }
    } catch {
      setMelding({ tekst: UVENTET, feil: true });
    }
    setLaster(false);
  }

  return (
    <span className="inline-flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={() => void oppdater()}
        disabled={laster}
        className="px-3 py-1.5 border border-[var(--border)] rounded-md text-sm text-[var(--foreground)] hover:bg-[var(--card)] transition-colors disabled:opacity-50"
      >
        {laster ? "Henter …" : "Oppdater fra FINN"}
      </button>
      {melding && (
        <span role="status" className={`text-xs max-w-72 text-right ${melding.feil ? "text-red-600 dark:text-red-400" : "text-[var(--muted)]"}`}>
          {melding.tekst}
        </span>
      )}
    </span>
  );
}

export function SlettKandidat({ id, adresse }: { id: number; adresse: string }) {
  const router = useRouter();
  const [feil, setFeil] = useState("");
  const [sletter, setSletter] = useState(false);

  async function slett() {
    if (!window.confirm(`Slette kandidaten «${adresse}» med alle scenarier?`)) return;
    setSletter(true);
    const melding = await kjor(() => slettKandidatAction(id));
    if (melding) {
      setFeil(melding);
      setSletter(false);
    } else {
      router.push("/admin/kandidater");
    }
  }

  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        disabled={sletter}
        onClick={() => void slett()}
        className="text-sm text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 disabled:opacity-50"
      >
        Slett kandidaten
      </button>
      {feil && <span className="text-sm text-red-600 dark:text-red-400">{feil}</span>}
    </div>
  );
}
