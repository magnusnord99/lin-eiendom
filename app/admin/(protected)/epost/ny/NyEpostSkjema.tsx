"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Send } from "lucide-react";
import Link from "next/link";
import { sendNyEpostAction } from "../actions";
import { lagSignatur, type Signaturinfo } from "@/lib/signatur";

type Postkasse = { id: number; navn: string; adresse: string };

export default function NyEpostSkjema({
  postkasser,
  valgtPostkasse,
  signatur,
}: {
  postkasser: Postkasse[];
  valgtPostkasse: number;
  signatur: Signaturinfo | null;
}) {
  const router = useRouter();
  // Én nøkkel per skjema: sendes skjemaet to ganger, blir det likevel bare én e-post.
  const [nokkel] = useState(() => crypto.randomUUID());
  const [postkasseId, setPostkasseId] = useState(valgtPostkasse);
  const [til, setTil] = useState("");
  const [kopi, setKopi] = useState("");
  const [visKopi, setVisKopi] = useState(false);
  const [emne, setEmne] = useState("");
  const [tekst, setTekst] = useState("");
  const [brukSignatur, setBrukSignatur] = useState(signatur != null);
  const [laster, setLaster] = useState(false);
  const [feil, setFeil] = useState("");

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (laster) return;
    setLaster(true);
    setFeil("");
    try {
      const resultat = await sendNyEpostAction({ postkasseId, til, kopi: visKopi ? kopi : "", emne, tekst, nokkel, medSignatur: brukSignatur });
      if (resultat.ok) {
        router.push(`/admin/epost/${resultat.tradId}`);
        router.refresh();
        return;
      }
      setFeil(resultat.feilmelding);
    } catch {
      setFeil("Noe gikk galt. Sjekk under Sendt om e-posten gikk ut før du prøver igjen.");
    }
    setLaster(false);
  }

  const felt =
    "w-full px-3 py-2 border border-[var(--border)] rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)] focus:border-transparent bg-[var(--card)]";
  const etikett = "block text-sm font-medium text-[var(--foreground)] mb-1";

  return (
    <form onSubmit={handleSubmit} className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-5 space-y-4">
      <div>
        <label htmlFor="epost-fra" className={etikett}>Fra</label>
        <select id="epost-fra" value={postkasseId} onChange={(e) => setPostkasseId(Number(e.target.value))} className={felt}>
          {postkasser.map((p) => (
            <option key={p.id} value={p.id}>
              {p.navn} &lt;{p.adresse}&gt;
            </option>
          ))}
        </select>
      </div>

      <div>
        <div className="flex items-baseline justify-between">
          <label htmlFor="epost-til" className={etikett}>Til</label>
          {!visKopi && (
            <button type="button" onClick={() => setVisKopi(true)} className="text-xs text-[var(--primary-text)] hover:underline">
              Legg til kopi
            </button>
          )}
        </div>
        <input
          id="epost-til"
          required
          autoFocus
          value={til}
          onChange={(e) => setTil(e.target.value)}
          placeholder="navn@example.com"
          autoComplete="off"
          className={felt}
        />
        <p className="text-xs text-[var(--muted)] mt-1">Flere mottakere skilles med komma.</p>
      </div>

      {visKopi && (
        <div>
          <label htmlFor="epost-kopi" className={etikett}>Kopi</label>
          <input id="epost-kopi" value={kopi} onChange={(e) => setKopi(e.target.value)} autoComplete="off" className={felt} />
        </div>
      )}

      <div>
        <label htmlFor="epost-emne" className={etikett}>Emne</label>
        <input id="epost-emne" value={emne} onChange={(e) => setEmne(e.target.value)} maxLength={300} className={felt} />
      </div>

      <div>
        <label htmlFor="epost-tekst" className={etikett}>Melding</label>
        <textarea id="epost-tekst" rows={14} value={tekst} onChange={(e) => setTekst(e.target.value)} className={`${felt} leading-relaxed`} />
      </div>

      {signatur && (
        <div>
          <label className="inline-flex items-center gap-2 text-sm text-[var(--foreground)]">
            <input type="checkbox" checked={brukSignatur} onChange={(e) => setBrukSignatur(e.target.checked)} className="w-4 h-4" />
            Legg til signatur
          </label>
          {brukSignatur && (
            <pre className="mt-2 whitespace-pre-wrap font-sans text-sm leading-relaxed text-[var(--muted)] border-l-2 border-[var(--border)] pl-3">
              {lagSignatur(signatur, postkasser.find((p) => p.id === postkasseId)?.adresse ?? "")}
            </pre>
          )}
          <p className="text-xs text-[var(--muted)] mt-1">
            Rolle og telefon endres på <Link href="/admin/profil" className="text-[var(--primary-text)] hover:underline">profilen din</Link>.
          </p>
        </div>
      )}

      {feil && <p role="alert" className="text-red-600 dark:text-red-400 text-sm">{feil}</p>}

      <button
        type="submit"
        disabled={laster}
        className="inline-flex items-center gap-2 px-4 py-2 bg-[var(--primary)] text-white rounded-md text-sm font-semibold hover:bg-[var(--primary-light)] transition-colors disabled:opacity-50"
      >
        <Send className="w-4 h-4" aria-hidden="true" />
        {laster ? "Sender..." : "Send"}
      </button>
    </form>
  );
}
