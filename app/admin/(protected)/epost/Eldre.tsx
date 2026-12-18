"use client";

import { useState } from "react";

// Lange samtaler: de midterste e-postene samles i én rad til man vil se dem.
export default function Eldre({ antall, children }: { antall: number; children: React.ReactNode }) {
  const [vis, setVis] = useState(false);
  if (vis) return <>{children}</>;
  return (
    <button
      type="button"
      onClick={() => setVis(true)}
      className="w-full flex items-center gap-3 px-4 md:px-6 py-3 border-b border-[var(--border)] text-sm font-semibold text-[var(--accent)] hover:bg-[var(--surface)]/60"
    >
      <span className="w-10 h-10 rounded-full border border-[var(--border)] flex items-center justify-center text-[var(--muted)] tabular-nums" aria-hidden="true">
        {antall}
      </span>
      Vis {antall} eldre e-poster
    </button>
  );
}
