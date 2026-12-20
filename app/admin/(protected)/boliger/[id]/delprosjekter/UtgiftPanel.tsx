"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { registrerUtgiftAction, oppdaterUtgiftAction, slettUtgiftAction } from "./actions";
import { formatKr, summerBelop, tolkBelop } from "@/lib/penger";

interface UtgiftPanelProps {
  eiendomId: number;
  delprosjekter: { id: number; navn: string }[];
  eiere: { id: number; navn: string }[];
  utgifter: {
    id: number;
    dato: string;
    kategori: string;
    beskrivelse: string | null;
    leverandor: string | null;
    belop: number;
    harKvittering: boolean;
    delprosjektId: number | null;
    delprosjektNavn: string | null;
    betaltAvBrukerId: number | null;
    betaltAvNavn: string | null;
  }[];
  kategoriforslag: string[];
}

type Utgift = UtgiftPanelProps["utgifter"][number];
const ALLE = "alle";
const SIDE = 50;

const INGEN_DELPROSJEKT = "";
const DRIFTSKONTO = "";

function dagensDatoOslo(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Oslo" }).format(new Date());
}

function formaterDatoNorsk(iso: string): string {
  const [aar, maaned, dag] = iso.split("-");
  return `${dag}.${maaned}.${aar}`;
}

export default function UtgiftPanel({ eiendomId, delprosjekter, eiere, utgifter, kategoriforslag }: UtgiftPanelProps) {
  const router = useRouter();
  const [delprosjektId, setDelprosjektId] = useState(INGEN_DELPROSJEKT);
  const [dato, setDato] = useState(dagensDatoOslo);
  const [kategori, setKategori] = useState("");
  const [leverandor, setLeverandor] = useState("");
  const [belop, setBelop] = useState("");
  const [beskrivelse, setBeskrivelse] = useState("");
  const [betaltAvBrukerId, setBetaltAvBrukerId] = useState(DRIFTSKONTO);
  const [fil, setFil] = useState<File | null>(null);
  const [laster, setLaster] = useState(false);
  const [feil, setFeil] = useState("");
  const [slettendeId, setSlettendeId] = useState<number | null>(null);
  const [sletteFeil, setSletteFeil] = useState("");
  const [redigerId, setRedigerId] = useState<number | null>(null);
  const [sok, setSok] = useState("");
  const [filterDelprosjekt, setFilterDelprosjekt] = useState(ALLE);
  const [filterBetaler, setFilterBetaler] = useState(ALLE);
  const [antallVist, setAntallVist] = useState(SIDE);

  const inputKlasse = "w-full px-3 py-2 border border-[var(--border)] rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)] focus:border-transparent bg-[var(--card)]";
  const labelKlasse = "block text-sm font-medium text-[var(--foreground)] mb-1";

  function startRedigering(rad: Utgift) {
    setRedigerId(rad.id);
    setDelprosjektId(rad.delprosjektId != null ? String(rad.delprosjektId) : INGEN_DELPROSJEKT);
    setDato(rad.dato);
    setKategori(rad.kategori);
    setLeverandor(rad.leverandor ?? "");
    setBelop(String(rad.belop).replace(".", ","));
    setBeskrivelse(rad.beskrivelse ?? "");
    setBetaltAvBrukerId(rad.betaltAvBrukerId != null ? String(rad.betaltAvBrukerId) : DRIFTSKONTO);
    setFil(null);
    setFeil("");
    document.getElementById("utgift-skjema")?.scrollIntoView({ behavior: "smooth", block: "center" });
  }

  function avbrytRedigering() {
    setRedigerId(null);
    resetFormFelter();
    setFeil("");
  }

  function resetFormFelter() {
    setDelprosjektId(INGEN_DELPROSJEKT);
    setDato(dagensDatoOslo());
    setKategori("");
    setLeverandor("");
    setBelop("");
    setBeskrivelse("");
    setBetaltAvBrukerId(DRIFTSKONTO);
    setFil(null);
  }

  function handleFilEndret(e: React.ChangeEvent<HTMLInputElement>) {
    const valgtFil = e.target.files?.[0] ?? null;
    if (valgtFil && valgtFil.size > 4_000_000) {
      setFeil("Kvitteringsbildet er for stort (maks 4 MB).");
      setFil(null);
      e.target.value = "";
      return;
    }
    setFil(valgtFil);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLaster(true);
    setFeil("");

    const tolketBelop = tolkBelop(belop);
    if (tolketBelop == null) {
      setFeil("Beløp må være et tall, f.eks. 1234,50.");
      setLaster(false);
      return;
    }

    const felter = {
      eiendomId,
      delprosjektId: delprosjektId ? Number(delprosjektId) : undefined,
      dato,
      kategori,
      beskrivelse: beskrivelse || undefined,
      leverandor: leverandor || undefined,
      belop: tolketBelop,
      betaltAvBrukerId: betaltAvBrukerId ? Number(betaltAvBrukerId) : undefined,
    };

    try {
      if (redigerId != null) {
        const resultat = await oppdaterUtgiftAction(redigerId, felter);
        if (!resultat.ok) {
          setFeil(resultat.feilmelding);
          return;
        }
        setRedigerId(null);
        resetFormFelter();
        router.refresh();
        return;
      }

      const resultat = await registrerUtgiftAction(felter);

      if (!resultat.ok) {
        setFeil(resultat.feilmelding);
        return;
      }

      // The expense row now exists. Reset the form and refresh the list
      // immediately, regardless of what happens to the receipt below —
      // this is what proves to the user that re-submitting would create
      // a second expense, not retry a failed one.
      resetFormFelter();
      router.refresh();

      if (fil) {
        try {
          const formData = new FormData();
          formData.append("file", fil);
          const res = await fetch(`/api/utgifter/${resultat.data.id}/kvittering`, { method: "POST", body: formData });
          if (!res.ok) {
            let feilmelding = "ukjent feil";
            try {
              feilmelding = (await res.json()).error ?? feilmelding;
            } catch {
              // Non-JSON error body (e.g. an HTML error page) — keep the generic feilmelding.
            }
            setFeil(`Utgiften ble registrert, men kvitteringsbildet kunne ikke lagres: ${feilmelding}`);
          } else {
            // The first refresh (right after creation) ran before this upload
            // finished, so it could not have seen harKvittering: true yet —
            // refresh again now so the "Kvittering" link appears without
            // the admin needing to reload the page themselves.
            router.refresh();
          }
        } catch {
          // Network failure reaching the upload route at all.
          setFeil("Utgiften ble registrert, men kvitteringsbildet kunne ikke lagres (nettverksfeil).");
        }
      }
    } catch {
      setFeil("Noe gikk galt. Prøv igjen.");
    } finally {
      setLaster(false);
    }
  }

  async function handleSlett(id: number) {
    if (!window.confirm("Er du sikker på at du vil slette denne utgiften?")) {
      return;
    }

    setSlettendeId(id);
    setSletteFeil("");

    try {
      const resultat = await slettUtgiftAction(id);

      if (resultat.ok) {
        router.refresh();
      } else {
        setSletteFeil(resultat.feilmelding);
      }
    } catch {
      setSletteFeil("Noe gikk galt. Prøv igjen.");
    } finally {
      setSlettendeId(null);
    }
  }

  const sokeord = sok.trim().toLocaleLowerCase("nb-NO");
  const filtrert = utgifter.filter((rad) => {
    if (filterDelprosjekt !== ALLE && String(rad.delprosjektId ?? "") !== filterDelprosjekt) return false;
    if (filterBetaler !== ALLE && String(rad.betaltAvBrukerId ?? "") !== filterBetaler) return false;
    if (!sokeord) return true;
    return [rad.kategori, rad.beskrivelse, rad.leverandor, rad.delprosjektNavn, rad.betaltAvNavn ?? "Driftskonto"]
      .filter(Boolean)
      .some((tekst) => (tekst as string).toLocaleLowerCase("nb-NO").includes(sokeord));
  });
  const sumFiltrert = summerBelop(filtrert.map((rad) => rad.belop));
  const erFiltrert = sokeord !== "" || filterDelprosjekt !== ALLE || filterBetaler !== ALLE;
  const viste = filtrert.slice(0, antallVist);

  return (
    <div className="space-y-6">
      <form id="utgift-skjema" onSubmit={handleSubmit} className={`space-y-4 ${redigerId != null ? "ring-2 ring-[var(--primary)] rounded-lg p-4" : ""}`}>
        {redigerId != null && <p className="text-sm font-semibold text-[var(--primary-text)]">Endrer utgift</p>}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div>
            <label className={labelKlasse}>Delprosjekt</label>
            <select value={delprosjektId} onChange={(e) => setDelprosjektId(e.target.value)} className={inputKlasse}>
              <option value={INGEN_DELPROSJEKT}>Ingen (eiendom)</option>
              {delprosjekter.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.navn}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelKlasse}>Dato *</label>
            <input type="date" required value={dato} onChange={(e) => setDato(e.target.value)} className={inputKlasse} />
          </div>
          <div>
            <label className={labelKlasse}>Kategori *</label>
            <input
              type="text"
              required
              value={kategori}
              onChange={(e) => setKategori(e.target.value)}
              className={inputKlasse}
              placeholder="F.eks. Gulv"
              list="utgift-kategorier"
            />
            <datalist id="utgift-kategorier">
              {kategoriforslag.map((forslag) => (
                <option key={forslag} value={forslag} />
              ))}
            </datalist>
          </div>
          <div>
            <label className={labelKlasse}>Leverandør</label>
            <input
              type="text"
              value={leverandor}
              onChange={(e) => setLeverandor(e.target.value)}
              className={inputKlasse}
              placeholder="Valgfritt"
            />
          </div>
          <div>
            <label className={labelKlasse}>Beløp (kr) *</label>
            <input
              type="text"
              inputMode="decimal"
              required
              value={belop}
              onChange={(e) => setBelop(e.target.value)}
              className={inputKlasse}
              placeholder="0,00"
            />
          </div>
          <div>
            <label className={labelKlasse}>Beskrivelse</label>
            <input
              type="text"
              value={beskrivelse}
              onChange={(e) => setBeskrivelse(e.target.value)}
              className={inputKlasse}
              placeholder="Valgfritt"
            />
          </div>
          <div>
            <label className={labelKlasse}>Betalt av</label>
            <select value={betaltAvBrukerId} onChange={(e) => setBetaltAvBrukerId(e.target.value)} className={inputKlasse}>
              <option value={DRIFTSKONTO}>Driftskonto</option>
              {eiere.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.navn}
                </option>
              ))}
            </select>
          </div>
          <div className={redigerId != null ? "hidden" : ""}>
            <label className={labelKlasse}>Kvittering</label>
            <input
              type="file"
              accept="image/jpeg,image/png,image/gif,image/webp"
              onChange={handleFilEndret}
              className={inputKlasse}
            />
          </div>
        </div>

        {feil && <p className="text-red-600 dark:text-red-400 text-sm">{feil}</p>}

        <button
          type="submit"
          disabled={laster}
          className="px-4 py-2 bg-[var(--primary)] text-white rounded-md text-sm font-semibold hover:bg-[var(--primary-light)] transition-colors disabled:opacity-50"
        >
          {laster ? "Lagrer..." : redigerId != null ? "Lagre endringer" : "Registrer utgift"}
        </button>
        {redigerId != null && (
          <button type="button" onClick={avbrytRedigering} className="ml-3 text-sm text-[var(--muted)] hover:text-[var(--foreground)]">
            Avbryt
          </button>
        )}
      </form>

      {sletteFeil && <p className="text-red-600 dark:text-red-400 text-sm">{sletteFeil}</p>}

      {utgifter.length === 0 ? (
        <p className="text-sm text-[var(--muted)]">Ingen utgifter registrert.</p>
      ) : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-[2fr_1fr_1fr] gap-3 pt-4 border-t border-[var(--border)]">
            <input
              type="search"
              aria-label="Søk i utgifter"
              value={sok}
              onChange={(e) => { setSok(e.target.value); setAntallVist(SIDE); }}
              className={inputKlasse}
              placeholder="Søk i kategori, beskrivelse, leverandør…"
            />
            <select aria-label="Filtrer på delprosjekt" value={filterDelprosjekt} onChange={(e) => { setFilterDelprosjekt(e.target.value); setAntallVist(SIDE); }} className={inputKlasse}>
              <option value={ALLE}>Alle delprosjekter</option>
              <option value="">Uten delprosjekt</option>
              {delprosjekter.map((d) => (
                <option key={d.id} value={d.id}>{d.navn}</option>
              ))}
            </select>
            <select aria-label="Filtrer på betalt av" value={filterBetaler} onChange={(e) => { setFilterBetaler(e.target.value); setAntallVist(SIDE); }} className={inputKlasse}>
              <option value={ALLE}>Betalt av: alle</option>
              <option value="">Driftskonto</option>
              {eiere.map((e) => (
                <option key={e.id} value={e.id}>{e.navn}</option>
              ))}
            </select>
          </div>
          <p className="text-sm text-[var(--foreground)]">
            <strong className="tabular-nums">{formatKr(sumFiltrert)}</strong>{" "}
            <span className="text-[var(--muted)]">
              {erFiltrert ? `i ${filtrert.length} av ${utgifter.length} utgifter` : `totalt, ${utgifter.length} utgifter`}
            </span>
          </p>

          {filtrert.length === 0 ? (
            <p className="text-sm text-[var(--muted)]">Ingen utgifter passer søket.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs text-[var(--muted)] border-b border-[var(--border)]">
                    <th className="py-2 pr-2 md:pr-3 font-medium">Dato</th>
                    <th className="hidden md:table-cell py-2 pr-3 font-medium">Delprosjekt</th>
                    <th className="py-2 pr-2 md:pr-3 font-medium">Kategori</th>
                    <th className="hidden md:table-cell py-2 pr-3 font-medium">Beskrivelse</th>
                    <th className="hidden md:table-cell py-2 pr-3 font-medium">Leverandør</th>
                    <th className="py-2 pr-2 md:pr-3 font-medium text-right">Beløp</th>
                    <th className="hidden md:table-cell py-2 pr-3 font-medium">Betalt av</th>
                    <th className="py-2 font-medium"><span className="sr-only">Handlinger</span></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]">
                  {viste.map((rad) => (
                    <tr key={rad.id} className={redigerId === rad.id ? "bg-[var(--surface)]" : ""}>
                      <td className="py-2 pr-2 md:pr-3 whitespace-nowrap tabular-nums">{formaterDatoNorsk(rad.dato)}</td>
                      <td className="hidden md:table-cell py-2 pr-3">{rad.delprosjektNavn ?? <span className="text-[var(--muted)]">Eiendom</span>}</td>
                      <td className="py-2 pr-2 md:pr-3">
                        {rad.kategori}
                        {/* Mobil: resten av opplysningene samlet under kategorien. */}
                        <span className="md:hidden block text-xs text-[var(--muted)]">
                          {[rad.beskrivelse, rad.leverandor, rad.delprosjektNavn ?? "Eiendom", rad.betaltAvNavn ?? "Driftskonto"].filter(Boolean).join(" · ")}
                          {rad.harKvittering && (
                            <>
                              {" · "}
                              <a href={`/api/utgifter/${rad.id}/kvittering`} target="_blank" rel="noopener noreferrer" className="text-[var(--primary-text)] hover:underline">
                                Kvittering
                              </a>
                            </>
                          )}
                        </span>
                      </td>
                      <td className="hidden md:table-cell py-2 pr-3 text-[var(--muted)]">
                        {rad.beskrivelse}
                        {rad.harKvittering && (
                          <>
                            {rad.beskrivelse ? " · " : ""}
                            <a href={`/api/utgifter/${rad.id}/kvittering`} target="_blank" rel="noopener noreferrer" className="text-[var(--primary-text)] hover:underline">
                              Kvittering
                            </a>
                          </>
                        )}
                      </td>
                      <td className="hidden md:table-cell py-2 pr-3 text-[var(--muted)]">{rad.leverandor}</td>
                      <td className="py-2 pr-2 md:pr-3 text-right whitespace-nowrap tabular-nums font-medium">{formatKr(rad.belop)}</td>
                      <td className="hidden md:table-cell py-2 pr-3 whitespace-nowrap">{rad.betaltAvNavn ?? "Driftskonto"}</td>
                      <td className="py-2 text-right whitespace-nowrap">
                        <button type="button" onClick={() => startRedigering(rad)} className="block md:inline ml-auto mb-1.5 md:mb-0 md:mr-3 text-sm text-[var(--primary-text)] hover:underline">
                          Endre
                        </button>
                        <button
                          type="button"
                          onClick={() => handleSlett(rad.id)}
                          disabled={slettendeId === rad.id}
                          className="block md:inline ml-auto text-sm text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 disabled:opacity-50"
                        >
                          {slettendeId === rad.id ? "Sletter..." : "Slett"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {filtrert.length > antallVist && (
            <button type="button" onClick={() => setAntallVist(antallVist + 200)} className="text-sm text-[var(--primary-text)] hover:underline">
              Vis flere ({filtrert.length - antallVist} til)
            </button>
          )}
        </>
      )}
    </div>
  );
}
