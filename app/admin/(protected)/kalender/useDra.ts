"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { nyPeriodeVedDrag, type Kant, type Periode } from "@/lib/kalenderstriper";
import type { StripeRef } from "./kalenderTyper";

// En kant som dras akkurat nå: hvilken stripe, hvor den var, og hvor den er nå.
export type Dra = { ref: StripeRef; kant: Kant; opprinnelig: Periode; forhandsvisning: Periode };

// Dagen under pekeren. Stripene ligger oppå dagene, så vi leter gjennom alt som
// ligger på punktet og tar første element som er merket med `data-dato`.
function datoUnderPeker(x: number, y: number): string | null {
  for (const el of document.elementsFromPoint(x, y)) {
    const dato = el.getAttribute("data-dato");
    if (dato) return dato;
  }
  return null;
}

// Dra i start- eller sluttkanten på en stripe. Kalenderen viser `dra.forhandsvisning`
// mens det pågår. `onSlipp` kalles bare når perioden faktisk er endret. Escape eller
// avbrutt peker gir ingen endring, og utenfor dagene beholdes siste gyldige dag.
export function useDra(opts: {
  finnPeriode: (ref: StripeRef) => Periode | null;
  onSlipp: (dra: Dra) => void;
  // Når sann (f.eks. mens forrige endring lagres) kan ingen ny draing starte.
  sperret?: boolean;
}): { dra: Dra | null; startDra: (ref: StripeRef, kant: Kant, e: React.PointerEvent) => void } {
  const [dra, setDra] = useState<Dra | null>(null);
  const draRef = useRef<Dra | null>(null);
  const optsRef = useRef(opts);
  const ryddRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    optsRef.current = opts;
  });
  useEffect(() => () => ryddRef.current?.(), []);

  const startDra = useCallback((ref: StripeRef, kant: Kant, e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (draRef.current || optsRef.current.sperret) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const opprinnelig = optsRef.current.finnPeriode(ref);
    if (!opprinnelig) return;

    const start: Dra = { ref, kant, opprinnelig, forhandsvisning: opprinnelig };
    draRef.current = start;
    setDra(start);

    const flytt = (ev: PointerEvent) => {
      const naa = draRef.current;
      const dato = datoUnderPeker(ev.clientX, ev.clientY);
      if (!naa || !dato) return;
      const ny = nyPeriodeVedDrag(opprinnelig, kant, dato);
      if (ny.fra === naa.forhandsvisning.fra && ny.til === naa.forhandsvisning.til) return;
      draRef.current = { ...naa, forhandsvisning: ny };
      setDra(draRef.current);
    };
    const avslutt = (lagre: boolean) => {
      ryddRef.current?.();
      const ferdig = draRef.current;
      draRef.current = null;
      setDra(null);
      if (!lagre || !ferdig) return;
      if (ferdig.forhandsvisning.fra === opprinnelig.fra && ferdig.forhandsvisning.til === opprinnelig.til) return;
      optsRef.current.onSlipp(ferdig);
    };
    const slipp = (ev: PointerEvent) => {
      flytt(ev);
      avslutt(true);
    };
    const avbryt = () => avslutt(false);
    const tast = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") avslutt(false);
    };

    window.addEventListener("pointermove", flytt);
    window.addEventListener("pointerup", slipp);
    window.addEventListener("pointercancel", avbryt);
    window.addEventListener("keydown", tast);
    ryddRef.current = () => {
      window.removeEventListener("pointermove", flytt);
      window.removeEventListener("pointerup", slipp);
      window.removeEventListener("pointercancel", avbryt);
      window.removeEventListener("keydown", tast);
      ryddRef.current = null;
    };
  }, []);

  return { dra, startDra };
}
