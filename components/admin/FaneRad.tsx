"use client";

import { useEffect, useRef } from "react";

// Fanerad som ruller sidelengs når den er bredere enn skjermen. Den aktive fanen
// rulles inn i synsfeltet, så man ser hvor man er også på mobil.
export default function FaneRad({ label, className, children }: { label: string; className: string; children: React.ReactNode }) {
  const rad = useRef<HTMLElement>(null);

  useEffect(() => {
    const nav = rad.current;
    const aktiv = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !aktiv) return;
    nav.scrollLeft = aktiv.offsetLeft - (nav.clientWidth - aktiv.offsetWidth) / 2;
  });

  return (
    <nav ref={rad} aria-label={label} className={className}>
      {children}
    </nav>
  );
}
