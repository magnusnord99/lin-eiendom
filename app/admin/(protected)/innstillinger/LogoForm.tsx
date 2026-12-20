"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";

interface LogoFormProps {
  // Endres når logoen byttes, så forhåndsvisningen hentes på nytt.
  versjon: string;
  harEgenLogo: boolean;
}

export default function LogoForm({ versjon, harEgenLogo }: LogoFormProps) {
  const router = useRouter();
  const filInput = useRef<HTMLInputElement>(null);
  const [laster, setLaster] = useState(false);
  const [feil, setFeil] = useState("");

  async function send(metode: "POST" | "DELETE", fil?: File) {
    setLaster(true);
    setFeil("");

    try {
      let body: FormData | undefined;
      if (fil) {
        body = new FormData();
        body.append("file", fil);
      }
      const res = await fetch("/api/logo", { method: metode, body });
      if (res.ok) {
        router.refresh();
      } else {
        const data = await res.json().catch(() => null);
        setFeil(data?.error ?? "Noe gikk galt. Prøv igjen.");
      }
    } catch {
      setFeil("Noe gikk galt. Prøv igjen.");
    } finally {
      setLaster(false);
      if (filInput.current) filInput.current.value = "";
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-5">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={`/logo?v=${versjon}`}
        alt="Gjeldende logo"
        width={80}
        height={80}
        className="w-20 h-20 rounded-lg object-contain border border-[var(--border)] bg-[var(--surface)]"
      />

      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          <input
            ref={filInput}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="hidden"
            onChange={(e) => {
              const fil = e.target.files?.[0];
              if (fil) send("POST", fil);
            }}
          />
          <button
            type="button"
            disabled={laster}
            onClick={() => filInput.current?.click()}
            className="px-4 py-2 bg-[var(--primary)] text-white rounded-md text-sm font-semibold hover:bg-[var(--primary-light)] transition-colors disabled:opacity-50"
          >
            {laster ? "Lagrer..." : "Bytt logo"}
          </button>
          {harEgenLogo && (
            <button
              type="button"
              disabled={laster}
              onClick={() => send("DELETE")}
              className="px-4 py-2 border border-[var(--border)] text-[var(--foreground)] rounded-md text-sm font-semibold hover:bg-[var(--surface)] transition-colors disabled:opacity-50"
            >
              Bruk standardlogo
            </button>
          )}
        </div>
        <p className="text-xs text-[var(--muted)]">PNG, JPEG, WebP eller GIF, maks 1 MB. Kvadratisk bilde passer best.</p>
        {feil && <p className="text-red-600 dark:text-red-400 text-sm">{feil}</p>}
      </div>
    </div>
  );
}
