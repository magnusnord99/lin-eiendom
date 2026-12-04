"use client";

import { useState } from "react";
import { signIn } from "next-auth/react";
import { useRouter } from "next/navigation";
import { PASSORD_MIN_LENGDE } from "@/lib/invitasjon";
import { velgPassordAction } from "./actions";

const inputKlasse =
  "w-full px-3 py-2 border border-[var(--border)] rounded-md text-sm focus:outline-none focus:ring-2 focus:ring-[var(--primary)] focus:border-transparent";

export default function VelgPassordSkjema({ token, epost }: { token: string; epost: string }) {
  const router = useRouter();
  const [passord, setPassord] = useState("");
  const [gjenta, setGjenta] = useState("");
  const [feil, setFeil] = useState("");
  const [laster, setLaster] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (passord !== gjenta) return setFeil("Passordene er ikke like.");

    setLaster(true);
    setFeil("");
    try {
      const resultat = await velgPassordAction(token, passord);
      if (!resultat.ok) {
        setFeil(resultat.feilmelding);
        return;
      }
      // Passordet er satt: logg rett inn.
      const innlogging = await signIn("credentials", { username: resultat.epost, password: passord, redirect: false });
      router.push(innlogging?.ok ? "/admin" : "/admin/innlogging");
      router.refresh();
    } catch {
      setFeil("Noe gikk galt. Prøv igjen.");
    } finally {
      setLaster(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      {/* Lar passordbehandlere lagre riktig brukernavn sammen med passordet. */}
      <input type="email" name="username" autoComplete="username" value={epost} readOnly hidden />
      <div>
        <label htmlFor="nytt-passord" className="block text-sm font-medium text-[var(--foreground)] mb-1">Passord</label>
        <input id="nytt-passord" type="password" required minLength={PASSORD_MIN_LENGDE} autoComplete="new-password" value={passord} onChange={(e) => setPassord(e.target.value)} className={inputKlasse} />
        <p className="text-xs text-[var(--muted)] mt-1">Minst {PASSORD_MIN_LENGDE} tegn.</p>
      </div>
      <div>
        <label htmlFor="gjenta-passord" className="block text-sm font-medium text-[var(--foreground)] mb-1">Gjenta passord</label>
        <input id="gjenta-passord" type="password" required autoComplete="new-password" value={gjenta} onChange={(e) => setGjenta(e.target.value)} className={inputKlasse} />
      </div>
      {feil && <p className="text-red-600 dark:text-red-400 text-sm">{feil}</p>}
      <button type="submit" disabled={laster} className="w-full bg-[var(--primary)] text-white py-2.5 rounded-md text-sm font-semibold hover:bg-[var(--primary-light)] transition-colors disabled:opacity-50">
        {laster ? "Lagrer..." : "Lagre passord og logg inn"}
      </button>
    </form>
  );
}
