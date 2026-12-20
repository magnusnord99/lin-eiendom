"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { nyPeriodeVedDrag, type Grep, type Periode } from "@/lib/kalenderstriper";
import type { StripeRef } from "./kalenderTyper";

// En stripe som dras akkurat nå: hvilken, hvor den ble tatt tak i, hvor den var, og hvor den er nå.
export type Dra = { ref: StripeRef; kant: Grep; opprinnelig: Periode; forhandsvisning: Periode };

// Dagen under pekeren. Stripene ligger oppå dagene, så vi leter gjennom alt som
// ligger på punktet og tar første element som er merket med `data-dato`.
function datoUnderPeker(x: number, y: number): string | null {
  for (const el of document.elementsFromPoint(x, y)) {
    const dato = el.getAttribute("data-dato");
    if (dato) return dato;
  }
  return null;
}

// Mens en stripe dras, endrer ukeradene høyde (stripen forlater én rad og kommer inn i
// en annen). Da ville dagen under en pekeren som står stille byttet uke, og stripen
// ville hoppet. Derfor måles dagene én gang når draingen starter, og radene får ikke
// krympe før den er over.
type Rute = { dato: string; venstre: number; hoyre: number; topp: number; bunn: number };

function maalDager(): { ruter: Rute[]; slipp: () => void } {
  const ruter: Rute[] = [];
  const rader = new Map<HTMLElement, string>();
  for (const el of document.querySelectorAll<HTMLElement>("button[data-dato]")) {
    const r = el.getBoundingClientRect();
    ruter.push({
      dato: el.dataset.dato as string,
      venstre: r.left + window.scrollX,
      hoyre: r.right + window.scrollX,
      topp: r.top + window.scrollY,
      bunn: r.bottom + window.scrollY,
    });
    const rad = el.parentElement;
    if (rad && !rader.has(rad)) {
      rader.set(rad, rad.style.minHeight);
      rad.style.minHeight = `${rad.offsetHeight}px`;
    }
  }
  return {
    ruter,
    slipp: () => {
      for (const [rad, forrige] of rader) rad.style.minHeight = forrige;
    },
  };
}

function datoIRuter(ruter: Rute[], x: number, y: number): string | null {
  const sideX = x + window.scrollX;
  const sideY = y + window.scrollY;
  return ruter.find((r) => sideX >= r.venstre && sideX < r.hoyre && sideY >= r.topp && sideY < r.bunn)?.dato ?? null;
}

// Dra i start- eller sluttkanten på en stripe, eller i selve stripen for å flytte den. Kalenderen viser `dra.forhandsvisning`
// mens det pågår. `onSlipp` kalles bare når perioden faktisk er endret. Escape eller
// avbrutt peker gir ingen endring, og utenfor dagene beholdes siste gyldige dag.
export function useDra(opts: {
  finnPeriode: (ref: StripeRef) => Periode | null;
  onSlipp: (dra: Dra) => void;
  // Når sann (f.eks. mens forrige endring lagres) kan ingen ny draing starte.
  sperret?: boolean;
}): { dra: Dra | null; startDra: (ref: StripeRef, kant: Grep, e: React.PointerEvent) => void } {
  const [dra, setDra] = useState<Dra | null>(null);
  const draRef = useRef<Dra | null>(null);
  const optsRef = useRef(opts);
  const ryddRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    optsRef.current = opts;
  });
  useEffect(() => () => ryddRef.current?.(), []);

  const startDra = useCallback((ref: StripeRef, kant: Grep, e: React.PointerEvent) => {
    // Med fingeren brukes stripen til å rulle siden og til å trykke, så flytting er
    // bare for mus og penn. Kantene har egne håndtak som også virker med berøring.
    if (kant === "flytt" && e.pointerType === "touch") return;
    const grepDato = kant === "flytt" ? datoUnderPeker(e.clientX, e.clientY) : null;
    if (kant === "flytt" && !grepDato) return;
    e.preventDefault();
    e.stopPropagation();
    if (draRef.current || optsRef.current.sperret) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const opprinnelig = optsRef.current.finnPeriode(ref);
    if (!opprinnelig) return;

    // Berøring låser pekeren til håndtaket, som kan forsvinne når kanten dras over til
    // en annen ukerad. Slipp låsen, så bevegelsene treffer det som ligger under fingeren.
    try {
      (e.target as Element).releasePointerCapture?.(e.pointerId);
    } catch {
      // Ingen lås å slippe.
    }

    const maalt = maalDager();
    const datoVed = (x: number, y: number) => datoIRuter(maalt.ruter, x, y);

    const start: Dra = { ref, kant, opprinnelig, forhandsvisning: opprinnelig };
    draRef.current = start;
    setDra(start);

    const flytt = (ev: PointerEvent) => {
      // Museknappen er sluppet uten at vi fikk det med oss (annet vindu, hurtigmeny):
      // avbryt, ellers ville neste klikk lagret en tilfeldig dag.
      if (ev.pointerType === "mouse" && ev.buttons === 0) {
        avslutt(false);
        return;
      }
      const naa = draRef.current;
      const dato = datoVed(ev.clientX, ev.clientY);
      if (!naa || !dato) return;
      const ny = nyPeriodeVedDrag(opprinnelig, kant, dato, grepDato ?? undefined);
      if (ny.fra === naa.forhandsvisning.fra && ny.til === naa.forhandsvisning.til) return;
      flyttet = true;
      draRef.current = { ...naa, forhandsvisning: ny };
      setDra(draRef.current);
    };
    // Har stripen vært flyttet, skal ikke museklikket som følger etter slippet også
    // velge oppgaven eller åpne dagen.
    let flyttet = false;
    const slukKlikk = (ev: MouseEvent) => {
      ev.stopPropagation();
      ev.preventDefault();
    };
    const avslutt = (lagre: boolean) => {
      ryddRef.current?.();
      if (flyttet) {
        window.addEventListener("click", slukKlikk, { capture: true, once: true });
        window.setTimeout(() => window.removeEventListener("click", slukKlikk, { capture: true }), 0);
      }
      const ferdig = draRef.current;
      draRef.current = null;
      setDra(null);
      if (!lagre || !ferdig) return;
      if (ferdig.forhandsvisning.fra === opprinnelig.fra && ferdig.forhandsvisning.til === opprinnelig.til) return;
      optsRef.current.onSlipp(ferdig);
    };
    const slipp = (ev: PointerEvent) => {
      const dato = datoVed(ev.clientX, ev.clientY);
      if (dato && draRef.current) draRef.current = { ...draRef.current, forhandsvisning: nyPeriodeVedDrag(opprinnelig, kant, dato, grepDato ?? undefined) };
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
    window.addEventListener("blur", avbryt);
    ryddRef.current = () => {
      window.removeEventListener("pointermove", flytt);
      window.removeEventListener("pointerup", slipp);
      window.removeEventListener("pointercancel", avbryt);
      window.removeEventListener("keydown", tast);
      window.removeEventListener("blur", avbryt);
      maalt.slipp();
      ryddRef.current = null;
    };
  }, []);

  return { dra, startDra };
}
