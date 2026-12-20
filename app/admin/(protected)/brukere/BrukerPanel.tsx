"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ROLLER, ROLLE_LABELS } from "@/lib/invitasjon";
import { inviterBrukerAction, fornyInvitasjonAction, slettInvitertBrukerAction, type InvitasjonResultat } from "./actions";

type Bruker = {
  id: number;
  navn: string;
  epost: string;
  rolle: string;
  status: "aktiv" | "invitert" | "utlopt";
  lenkeUtloper: string | null;
};

const inputKlasse =
  "w-full px-3 py-2 border border-[var(--border)] rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)] focus:border-transparent bg-[var(--card)]";
const labelKlasse = "block text-sm font-medium text-[var(--foreground)] mb-1";

const STATUS: Record<Bruker["status"], { label: string; klasse: string }> = {
  aktiv: { label: "Aktiv", klasse: "bg-green-100 dark:bg-green-400/15 text-green-700 dark:text-green-300" },
  invitert: { label: "Invitert", klasse: "bg-blue-100 dark:bg-blue-400/15 text-blue-700 dark:text-blue-300" },
  utlopt: { label: "Invitasjon utløpt", klasse: "bg-amber-100 dark:bg-amber-400/15 text-amber-800 dark:text-amber-300" },
};

function formaterDato(iso: string): string {
  return new Intl.DateTimeFormat("nb-NO", { dateStyle: "medium", timeZone: "Europe/Oslo" }).format(new Date(iso));
}

export default function BrukerPanel({
  erEier,
  innloggetBrukerId,
  epostAktiv,
  brukere,
}: {
  erEier: boolean;
  innloggetBrukerId: number;
  epostAktiv: boolean;
  brukere: Bruker[];
}) {
  const router = useRouter();
  const [navn, setNavn] = useState("");
  const [epost, setEpost] = useState("");
  const [rolle, setRolle] = useState<string>("eier");
  const [laster, setLaster] = useState(false);
  const [feil, setFeil] = useState("");
  const [sisteLenke, setSisteLenke] = useState<Extract<InvitasjonResultat, { ok: true }> | null>(null);
  const [kopiert, setKopiert] = useState(false);

  async function haandter(handling: () => Promise<InvitasjonResultat>, etter?: () => void) {
    setLaster(true);
    setFeil("");
    setKopiert(false);
    try {
      const resultat = await handling();
      if (resultat.ok) {
        setSisteLenke(resultat);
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

  function inviter(e: React.FormEvent) {
    e.preventDefault();
    void haandter(
      () => inviterBrukerAction({ navn, epost, rolle }),
      () => {
        setNavn("");
        setEpost("");
      }
    );
  }

  async function slett(bruker: Bruker) {
    if (!window.confirm(`Trekke tilbake invitasjonen til ${bruker.navn} og slette brukeren?`)) return;
    setFeil("");
    const resultat = await slettInvitertBrukerAction(bruker.id);
    if (resultat.ok) {
      if (sisteLenke?.epost === bruker.epost) setSisteLenke(null);
      router.refresh();
    } else {
      setFeil(resultat.feilmelding);
    }
  }

  async function kopier() {
    if (!sisteLenke) return;
    try {
      await navigator.clipboard.writeText(sisteLenke.lenke);
      setKopiert(true);
    } catch {
      setKopiert(false);
    }
  }

  return (
    <div className="space-y-8">
      {sisteLenke && (
        <div className="bg-[var(--card)] rounded-xl border border-[var(--primary-text)] p-6" role="status">
          <h2 className="font-semibold text-[var(--foreground)] mb-1">Invitasjonslenke til {sisteLenke.navn}</h2>
          <p className="text-sm text-[var(--muted)] mb-3">
            {sisteLenke.epostSendt
              ? `Lenken er sendt til ${sisteLenke.epost}. Du kan også kopiere den her.`
              : `E-post ble ikke sendt. Kopier lenken og send den til ${sisteLenke.epost} selv.`}{" "}
            Den kan brukes én gang og er gyldig til {formaterDato(sisteLenke.utloper)}. Lenken vises bare nå.
          </p>
          <div className="flex gap-2">
            <input readOnly aria-label="Invitasjonslenke" value={sisteLenke.lenke} onFocus={(e) => e.target.select()} className={`${inputKlasse} font-mono text-xs`} />
            <button type="button" onClick={kopier} className="px-4 py-2 bg-[var(--primary)] text-white rounded-md text-sm font-semibold whitespace-nowrap">
              {kopiert ? "Kopiert" : "Kopier"}
            </button>
          </div>
        </div>
      )}

      {erEier && (
        <form onSubmit={inviter} className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-6">
          <h2 className="font-semibold text-[var(--foreground)] mb-5">Inviter bruker</h2>
          <div className="grid grid-cols-1 md:grid-cols-[1fr_1.4fr_1.4fr_auto] gap-4 items-end">
            <div>
              <label className={labelKlasse} htmlFor="invitasjon-navn">Navn *</label>
              <input id="invitasjon-navn" required value={navn} onChange={(e) => setNavn(e.target.value)} className={inputKlasse} placeholder="Fornavn" />
            </div>
            <div>
              <label className={labelKlasse} htmlFor="invitasjon-epost">E-post *</label>
              <input id="invitasjon-epost" type="email" required value={epost} onChange={(e) => setEpost(e.target.value)} className={inputKlasse} placeholder="navn@yappucci.no" />
            </div>
            <div>
              <label className={labelKlasse} htmlFor="invitasjon-rolle">Rolle</label>
              <select id="invitasjon-rolle" value={rolle} onChange={(e) => setRolle(e.target.value)} className={inputKlasse}>
                {ROLLER.map((r) => (
                  <option key={r} value={r}>{ROLLE_LABELS[r]}</option>
                ))}
              </select>
            </div>
            <button type="submit" disabled={laster} className="px-4 py-2 bg-[var(--primary)] text-white rounded-md text-sm font-semibold hover:bg-[var(--primary-light)] disabled:opacity-50">
              {laster ? "Inviterer..." : "Send invitasjon"}
            </button>
          </div>
          {!epostAktiv && (
            <p className="text-xs text-[var(--muted)] mt-3">
              E-postutsending er ikke satt opp, så du får en lenke du sender videre selv.
            </p>
          )}
        </form>
      )}

      {feil && <p className="text-red-600 dark:text-red-400 text-sm">{feil}</p>}

      <div className="bg-[var(--card)] rounded-xl border border-[var(--border)] overflow-x-auto relative">
        <table className="w-full text-sm">
          <thead className="bg-[var(--surface)] border-b border-[var(--border)]">
            <tr>
              <th className="text-left px-6 py-3 font-medium text-[var(--muted)]">Navn</th>
              <th className="text-left px-6 py-3 font-medium text-[var(--muted)]">E-post</th>
              <th className="text-left px-6 py-3 font-medium text-[var(--muted)]">Rolle</th>
              <th className="text-left px-6 py-3 font-medium text-[var(--muted)]">Status</th>
              <th className="text-right px-6 py-3 font-medium text-[var(--muted)]"><span className="sr-only">Handlinger</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {brukere.map((bruker) => (
              <tr key={bruker.id}>
                <td className="px-6 py-4 font-medium text-[var(--foreground)]">
                  {bruker.navn}
                  {bruker.id === innloggetBrukerId && <span className="text-xs font-normal text-[var(--muted)]"> (deg)</span>}
                </td>
                <td className="px-6 py-4 text-[var(--foreground)]">{bruker.epost}</td>
                <td className="px-6 py-4 text-[var(--foreground)]">{bruker.rolle === "eier" ? "Eier" : "Bruker"}</td>
                <td className="px-6 py-4">
                  <span className={`text-xs font-medium px-2 py-1 rounded-full ${STATUS[bruker.status].klasse}`}>{STATUS[bruker.status].label}</span>
                  {bruker.lenkeUtloper && (
                    <span className="block text-xs text-[var(--muted)] mt-1">Lenke gyldig til {formaterDato(bruker.lenkeUtloper)}</span>
                  )}
                </td>
                <td className="px-6 py-4 text-right whitespace-nowrap">
                  {erEier && (
                    <>
                      <button type="button" disabled={laster} onClick={() => haandter(() => fornyInvitasjonAction(bruker.id))} className="text-[var(--primary-text)] hover:underline disabled:opacity-50">
                        {bruker.status === "aktiv" ? "Lenke for nytt passord" : "Ny invitasjonslenke"}
                      </button>
                      {bruker.status !== "aktiv" && (
                        <button type="button" onClick={() => slett(bruker)} className="text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300 ml-4">
                          Trekk tilbake
                        </button>
                      )}
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
