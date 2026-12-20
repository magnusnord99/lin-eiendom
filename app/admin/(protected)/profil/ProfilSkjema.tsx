"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { signOut } from "next-auth/react";
import { Moon, Sun } from "lucide-react";
import { oppdaterNavnAction, byttEpostAction, byttPassordAction, oppdaterSignaturAction, type ProfilResultat } from "./actions";
import { SIGNATUR_TITLER, lagSignatur, normaliserTelefon } from "@/lib/signatur";

const inputKlasse =
  "w-full px-3 py-2 border border-[var(--border)] rounded-md text-sm text-[var(--foreground)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)] focus:border-transparent bg-[var(--card)]";
const labelKlasse = "block text-sm font-medium text-[var(--foreground)] mb-1";
const knappKlasse =
  "px-4 py-2 rounded-md text-sm font-medium bg-[var(--primary)] text-white hover:opacity-90 transition-opacity disabled:opacity-50";

// Felles tilstand for et skjema som sender til en action og viser svaret.
function useSkjema() {
  const [laster, setLaster] = useState(false);
  const [feil, setFeil] = useState("");
  const [lagret, setLagret] = useState("");

  async function send(handling: () => Promise<ProfilResultat>, melding: string): Promise<boolean> {
    setLaster(true);
    setFeil("");
    setLagret("");
    try {
      const resultat = await handling();
      if (resultat.ok) setLagret(melding);
      else setFeil(resultat.feilmelding);
      return resultat.ok;
    } catch {
      setFeil("Noe gikk galt. Prøv igjen.");
      return false;
    } finally {
      setLaster(false);
    }
  }
  return { laster, feil, lagret, setFeil, send };
}

function Status({ feil, lagret }: { feil: string; lagret: string }) {
  return (
    <p role="status" aria-live="polite" className="text-sm min-h-[1.25rem]">
      {feil && <span className="text-red-600 dark:text-red-400">{feil}</span>}
      {!feil && lagret && <span className="text-green-700 dark:text-green-400">{lagret}</span>}
    </p>
  );
}

export function NavnSkjema({ navn }: { navn: string }) {
  const router = useRouter();
  const [verdi, setVerdi] = useState(navn);
  const { laster, feil, lagret, send } = useSkjema();

  return (
    <form
      className="space-y-3 max-w-md"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await send(() => oppdaterNavnAction(verdi), "Navnet er lagret.")) router.refresh();
      }}
    >
      <div>
        <label htmlFor="profil-navn" className={labelKlasse}>Navn</label>
        <input id="profil-navn" type="text" required maxLength={100} autoComplete="name" value={verdi}
          onChange={(e) => setVerdi(e.target.value)} className={inputKlasse} />
      </div>
      <button type="submit" disabled={laster || verdi.trim() === navn || verdi.trim() === ""} className={knappKlasse}>
        {laster ? "Lagrer…" : "Lagre navn"}
      </button>
      <Status feil={feil} lagret={lagret} />
    </form>
  );
}

export function EpostSkjema({ epost }: { epost: string }) {
  const router = useRouter();
  const [verdi, setVerdi] = useState(epost);
  const [passord, setPassord] = useState("");
  const { laster, feil, lagret, send } = useSkjema();
  const endret = verdi.trim().toLowerCase() !== epost;

  return (
    <form
      className="space-y-3 max-w-md"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await send(() => byttEpostAction(verdi, passord), "E-posten er byttet. Bruk den nye adressen neste gang du logger inn.")) {
          setPassord("");
          router.refresh();
        }
      }}
    >
      <div>
        <label htmlFor="profil-epost" className={labelKlasse}>E-post</label>
        <input id="profil-epost" type="email" required maxLength={200} autoComplete="email" value={verdi}
          onChange={(e) => setVerdi(e.target.value)} className={inputKlasse} />
      </div>
      {endret && (
        <div>
          <label htmlFor="profil-epost-passord" className={labelKlasse}>Passordet ditt</label>
          <input id="profil-epost-passord" type="password" required autoComplete="current-password" value={passord}
            onChange={(e) => setPassord(e.target.value)} className={inputKlasse} />
          <p className="text-xs text-[var(--muted)] mt-1">Bekreft med passordet, siden adressen brukes til innlogging.</p>
        </div>
      )}
      <button type="submit" disabled={laster || !endret} className={knappKlasse}>
        {laster ? "Lagrer…" : "Bytt e-post"}
      </button>
      <Status feil={feil} lagret={lagret} />
    </form>
  );
}

export function PassordSkjema({ epost, minLengde }: { epost: string; minLengde: number }) {
  const [gjeldende, setGjeldende] = useState("");
  const [nytt, setNytt] = useState("");
  const [gjenta, setGjenta] = useState("");
  const { laster, feil, lagret, setFeil, send } = useSkjema();

  return (
    <form
      className="space-y-3 max-w-md"
      onSubmit={async (e) => {
        e.preventDefault();
        if (nytt !== gjenta) return setFeil("Passordene er ikke like.");
        if (await send(() => byttPassordAction(gjeldende, nytt), "Passordet er byttet.")) {
          setGjeldende("");
          setNytt("");
          setGjenta("");
        }
      }}
    >
      {/* Lar passordbehandlere lagre riktig brukernavn sammen med passordet. */}
      <input type="text" name="username" autoComplete="username" value={epost} readOnly hidden />
      <div>
        <label htmlFor="profil-passord-gjeldende" className={labelKlasse}>Passordet du har nå</label>
        <input id="profil-passord-gjeldende" type="password" required autoComplete="current-password" value={gjeldende}
          onChange={(e) => setGjeldende(e.target.value)} className={inputKlasse} />
      </div>
      <div>
        <label htmlFor="profil-passord-nytt" className={labelKlasse}>Nytt passord</label>
        <input id="profil-passord-nytt" type="password" required minLength={minLengde} maxLength={200} autoComplete="new-password" value={nytt}
          onChange={(e) => setNytt(e.target.value)} className={inputKlasse} />
      </div>
      <div>
        <label htmlFor="profil-passord-gjenta" className={labelKlasse}>Gjenta nytt passord</label>
        <input id="profil-passord-gjenta" type="password" required minLength={minLengde} maxLength={200} autoComplete="new-password" value={gjenta}
          onChange={(e) => setGjenta(e.target.value)} className={inputKlasse} />
      </div>
      <button type="submit" disabled={laster} className={knappKlasse}>
        {laster ? "Lagrer…" : "Bytt passord"}
      </button>
      <Status feil={feil} lagret={lagret} />
    </form>
  );
}

export function Utseende() {
  function sett(tema: "light" | "dark") {
    document.documentElement.dataset.theme = tema;
    try {
      localStorage.setItem("tema", tema);
    } catch {}
  }
  const knapp =
    "inline-flex items-center gap-2 px-4 py-2 rounded-md text-sm font-medium border border-[var(--border)] text-[var(--foreground)] hover:bg-[var(--surface)] transition-colors";

  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <div className="flex gap-2">
        <button type="button" onClick={() => sett("light")} className={knapp}><Sun className="w-4 h-4" aria-hidden="true" />Lys</button>
        <button type="button" onClick={() => sett("dark")} className={knapp}><Moon className="w-4 h-4" aria-hidden="true" />Mørk</button>
      </div>
      <button type="button" onClick={() => signOut({ callbackUrl: "/admin/innlogging" })}
        className="text-sm text-[var(--primary-text)] hover:underline">
        Logg ut
      </button>
    </div>
  );
}

const EGEN_TITTEL = "__egen";

// Signaturen følger en fast mal. Brukeren velger bare rolle og telefonnummer.
export function SignaturSkjema({
  navn,
  tittel,
  telefon,
  avsenderadresse,
}: {
  navn: string;
  tittel: string | null;
  telefon: string | null;
  avsenderadresse: string;
}) {
  const router = useRouter();
  const erStandard = tittel == null || (SIGNATUR_TITLER as readonly string[]).includes(tittel);
  const [valg, setValg] = useState(tittel == null ? "" : erStandard ? tittel : EGEN_TITTEL);
  const [egen, setEgen] = useState(erStandard ? "" : (tittel ?? ""));
  const [tlf, setTlf] = useState(telefon ?? "");
  const { laster, feil, lagret, send } = useSkjema();

  const valgtTittel = valg === EGEN_TITTEL ? egen.trim() : valg;
  // Forhåndsvisningen viser nummeret slik det blir lagret, når det er gyldig.
  let visTlf: string | null = tlf.trim() || null;
  try {
    visTlf = normaliserTelefon(tlf);
  } catch {
    // Ugyldig nummer: vis det som skrevet, så feilen kommer ved lagring.
  }

  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await send(() => oppdaterSignaturAction(valgtTittel, tlf), "Signaturen er lagret.")) router.refresh();
      }}
    >
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label htmlFor="signatur-rolle" className={labelKlasse}>Rolle</label>
          <select id="signatur-rolle" value={valg} onChange={(e) => setValg(e.target.value)} className={inputKlasse}>
            <option value="">Ingen rolle</option>
            {SIGNATUR_TITLER.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
            <option value={EGEN_TITTEL}>Annen rolle …</option>
          </select>
          {valg === EGEN_TITTEL && (
            <input
              aria-label="Egen rolle"
              value={egen}
              onChange={(e) => setEgen(e.target.value)}
              maxLength={60}
              placeholder="F.eks. Tømrer"
              className={`${inputKlasse} mt-2`}
            />
          )}
        </div>
        <div>
          <label htmlFor="signatur-telefon" className={labelKlasse}>Telefon</label>
          <input
            id="signatur-telefon"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            value={tlf}
            onChange={(e) => setTlf(e.target.value)}
            placeholder="912 34 567"
            className={inputKlasse}
          />
        </div>
      </div>

      <div>
        <p className={labelKlasse}>Slik blir signaturen</p>
        <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-[var(--foreground)] bg-[var(--surface)] border border-[var(--border)] rounded-md px-4 py-3">
          {lagSignatur({ navn, tittel: valgtTittel || null, telefon: visTlf }, avsenderadresse)}
        </pre>
        <p className="text-xs text-[var(--muted)] mt-1">Navnet hentes fra profilen. Adressen er postkassen e-posten sendes fra.</p>
      </div>

      <Status feil={feil} lagret={lagret} />
      <button type="submit" disabled={laster} className={knappKlasse}>
        {laster ? "Lagrer..." : "Lagre signatur"}
      </button>
    </form>
  );
}
