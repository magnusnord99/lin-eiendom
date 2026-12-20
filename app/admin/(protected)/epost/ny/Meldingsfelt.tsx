"use client";

import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { delOpp, lenkemarkering, normaliserLenke } from "@/lib/innboks/lenker";

// Meldingsfeltet. Ren tekst, pluss lenker: marker tekst og trykk Cmd+K (Ctrl+K på
// Windows), eller lim inn en adresse over markert tekst. Verdien er teksten med
// lenker skrevet som [tekst](adresse); serveren lager HTML-en av det.

export type MeldingsfeltRef = {
  settInnhold: (verdi: string) => void;
  fokus: () => void;
  lenke: () => void;
};

const BLOKKER = new Set(["DIV", "P", "LI", "UL", "OL", "BLOCKQUOTE", "H1", "H2", "H3", "PRE"]);

function serialiser(rot: HTMLElement): string {
  let ut = "";
  const gaa = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      ut += (node.textContent ?? "").replace(/ /g, " ");
      return;
    }
    if (!(node instanceof HTMLElement)) return;
    if (node.tagName === "BR") {
      // En <br> sist i en linje med innhold er bare plassholder.
      const forelder = node.parentElement;
      if (forelder && forelder !== rot && BLOKKER.has(forelder.tagName) && node === forelder.lastChild && forelder.childNodes.length > 1) return;
      ut += "\n";
      return;
    }
    if (node.tagName === "A") {
      const tekst = (node.textContent ?? "").replace(/ /g, " ");
      const href = node.getAttribute("href");
      ut += href && tekst.trim() ? lenkemarkering(tekst, href) : tekst;
      return;
    }
    if (BLOKKER.has(node.tagName) && ut !== "" && !ut.endsWith("\n")) ut += "\n";
    node.childNodes.forEach(gaa);
  };
  rot.childNodes.forEach(gaa);
  return ut;
}

function bygg(rot: HTMLElement, verdi: string) {
  rot.replaceChildren();
  const tekst = (forelder: Node, t: string) =>
    t.split("\n").forEach((linje, i) => {
      if (i > 0) forelder.appendChild(document.createElement("br"));
      if (linje) forelder.appendChild(document.createTextNode(linje));
    });
  for (const del of delOpp(verdi)) {
    if (del.url) {
      const a = document.createElement("a");
      a.href = del.url;
      a.textContent = del.tekst;
      rot.appendChild(a);
    } else tekst(rot, del.tekst);
  }
  // Uten dette synes ikke en tom linje helt til slutt.
  if (verdi.endsWith("\n")) rot.appendChild(document.createElement("br"));
}

const Meldingsfelt = forwardRef<MeldingsfeltRef, { start: string; onEndre: (verdi: string) => void; autoFocus?: boolean }>(function Meldingsfelt(
  { start, onEndre, autoFocus },
  ref
) {
  const felt = useRef<HTMLDivElement>(null);
  const markering = useRef<Range | null>(null);
  const [dialog, setDialog] = useState<null | { tekst: string; url: string; harMarkering: boolean; lenke: HTMLAnchorElement | null }>(null);
  const [tom, setTom] = useState(start.trim() === "");

  const endret = useCallback(() => {
    const el = felt.current;
    if (!el) return;
    const verdi = serialiser(el);
    setTom(verdi.trim() === "");
    onEndre(verdi);
  }, [onEndre]);

  useEffect(() => {
    if (felt.current) bygg(felt.current, start);
    // Bare første gang; senere endringer kommer fra brukeren.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (autoFocus) felt.current?.focus({ preventScroll: true });
  }, [autoFocus]);

  // Husk markeringen, så den finnes når lenkedialogen er åpen (og fokus er borte).
  useEffect(() => {
    const lagre = () => {
      const s = window.getSelection();
      if (s && s.rangeCount > 0 && felt.current?.contains(s.anchorNode)) markering.current = s.getRangeAt(0).cloneRange();
    };
    document.addEventListener("selectionchange", lagre);
    return () => document.removeEventListener("selectionchange", lagre);
  }, []);

  const apneLenke = useCallback(() => {
    const el = felt.current;
    if (!el) return;
    // Står markøren i feltet nå, gjelder den. Ellers den som ble husket.
    const naa = window.getSelection();
    if (naa && naa.rangeCount > 0 && el.contains(naa.anchorNode)) markering.current = naa.getRangeAt(0).cloneRange();
    const r = markering.current;
    const inni = r && el.contains(r.commonAncestorContainer) ? r : null;
    const node = inni?.commonAncestorContainer;
    const lenke = (node instanceof Element ? node : node?.parentElement)?.closest("a");
    const valgt = inni?.toString() ?? "";
    const somAdresse = normaliserLenke(valgt);
    setDialog({
      tekst: lenke?.textContent ?? valgt,
      url: lenke?.getAttribute("href")?.replace(/^mailto:/, "") ?? (somAdresse && /[./@]/.test(valgt) ? valgt.trim() : ""),
      harMarkering: valgt.trim() !== "" || lenke != null,
      lenke: lenke && el.contains(lenke) ? lenke : null,
    });
  }, []);

  useImperativeHandle(
    ref,
    () => ({
      settInnhold: (verdi: string) => {
        if (felt.current) bygg(felt.current, verdi);
        setTom(verdi.trim() === "");
      },
      fokus: () => felt.current?.focus(),
      lenke: apneLenke,
    }),
    [apneLenke]
  );

  function gjenopprett() {
    const el = felt.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    const s = window.getSelection();
    if (s && markering.current) {
      s.removeAllRanges();
      s.addRange(markering.current);
    }
  }

  function settInnLenke(e: React.FormEvent) {
    e.preventDefault();
    // Ikke send e-posten: dialogen ligger (i React-treet) inne i e-postskjemaet.
    e.stopPropagation();
    if (!dialog) return;
    const url = normaliserLenke(dialog.url);
    if (!url) return;
    const tekst = dialog.tekst.trim() || dialog.url.trim();
    if (dialog.lenke) {
      dialog.lenke.setAttribute("href", url);
      if (dialog.tekst.trim() && dialog.lenke.textContent !== dialog.tekst) dialog.lenke.textContent = dialog.tekst;
      setDialog(null);
      gjenopprett();
      endret();
      return;
    }
    gjenopprett();
    const s = window.getSelection();
    if (s && !s.isCollapsed && s.toString().trim() !== "") {
      document.execCommand("createLink", false, url);
    } else {
      const a = document.createElement("a");
      a.href = url;
      a.textContent = tekst;
      document.execCommand("insertHTML", false, a.outerHTML);
    }
    // Markøren etter lenken, så det som skrives videre ikke blir en del av den.
    s?.collapseToEnd();
    setDialog(null);
    endret();
  }

  function fjernLenke() {
    const a = dialog?.lenke;
    if (a) a.replaceWith(document.createTextNode(a.textContent ?? ""));
    setDialog(null);
    gjenopprett();
    endret();
  }

  function tastetrykk(e: React.KeyboardEvent) {
    if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "k") {
      e.preventDefault();
      apneLenke();
    }
  }

  // Innlimt tekst blir ren tekst. En adresse limt inn over markert tekst blir en lenke.
  function lim(e: React.ClipboardEvent) {
    e.preventDefault();
    const tekst = e.clipboardData.getData("text/plain");
    const s = window.getSelection();
    const url = /^\s*(https?:\/\/|www\.)\S+\s*$/i.test(tekst) ? normaliserLenke(tekst) : null;
    if (url && s && !s.isCollapsed && s.toString().trim() !== "") {
      document.execCommand("createLink", false, url);
      s.collapseToEnd();
    } else {
      document.execCommand("insertText", false, tekst);
    }
    endret();
  }

  return (
    <>
      <div className="relative">
        {tom && (
          <span aria-hidden="true" className="pointer-events-none absolute left-4 md:left-6 top-4 text-[1rem] md:text-[0.95rem] text-[var(--muted)]/70">
            Skriv meldingen …
          </span>
        )}
        <div
          ref={felt}
          id="epost-tekst"
          role="textbox"
          aria-multiline="true"
          aria-label="Melding"
          aria-keyshortcuts="Meta+K Control+K"
          contentEditable
          suppressContentEditableWarning
          onInput={endret}
          onKeyDown={tastetrykk}
          onPaste={lim}
          onDrop={(e) => {
            // Filer som slippes her er vedlegg (tas imot lenger ut), ikke innhold.
            if (e.dataTransfer.types.includes("Files")) e.preventDefault();
          }}
          spellCheck
          className="block w-full min-h-48 whitespace-pre-wrap break-words px-4 md:px-6 py-4 text-[1rem] md:text-[0.95rem] leading-relaxed text-[var(--foreground)] focus:outline-none [&_a]:text-[var(--accent)] [&_a]:underline [&_a]:underline-offset-2"
        />
      </div>

      {dialog && createPortal(
        <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-labelledby="lenke-tittel">
          <button type="button" aria-label="Avbryt" onClick={() => (setDialog(null), gjenopprett())} className="absolute inset-0 bg-black/30 ark-inn-bakgrunn" />
          <form
            onSubmit={settInnLenke}
            className="absolute inset-x-2 bottom-2 md:inset-x-auto md:bottom-auto md:left-1/2 md:top-1/3 md:-translate-x-1/2 md:w-96 rounded-2xl bg-[var(--card)] shadow-2xl p-4 space-y-3 pb-[calc(1rem+env(safe-area-inset-bottom))] md:pb-4 ark-inn"
          >
            <h2 id="lenke-tittel" className="text-base font-semibold text-[var(--foreground)]">
              {dialog.lenke ? "Endre lenke" : "Legg til lenke"}
            </h2>
            {!dialog.harMarkering && (
              <input
                value={dialog.tekst}
                onChange={(e) => setDialog({ ...dialog, tekst: e.target.value })}
                placeholder="Tekst som vises"
                aria-label="Tekst som vises"
                className="w-full rounded-lg bg-[var(--surface)] border border-[var(--border)] px-3 py-2.5 text-[1rem] md:text-sm text-[var(--foreground)] focus:outline-none focus:border-[var(--accent)]"
              />
            )}
            <input
              autoFocus
              value={dialog.url}
              onChange={(e) => setDialog({ ...dialog, url: e.target.value })}
              placeholder="https://… eller e-postadresse"
              aria-label="Adresse"
              inputMode="url"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              className="w-full rounded-lg bg-[var(--surface)] border border-[var(--border)] px-3 py-2.5 text-[1rem] md:text-sm text-[var(--foreground)] focus:outline-none focus:border-[var(--accent)]"
            />
            {dialog.url.trim() !== "" && !normaliserLenke(dialog.url) && <p className="text-xs text-red-600 dark:text-red-400">Det ser ikke ut som en nettadresse.</p>}
            <div className="flex items-center gap-2 pt-1">
              {dialog.lenke && (
                <button type="button" onClick={fjernLenke} className="mr-auto text-sm text-red-600 dark:text-red-400">
                  Fjern lenke
                </button>
              )}
              <button type="button" onClick={() => (setDialog(null), gjenopprett())} className="ml-auto px-3 py-2 text-sm text-[var(--accent)]">
                Avbryt
              </button>
              <button type="submit" disabled={!normaliserLenke(dialog.url)} className="px-4 py-2 rounded-lg bg-[var(--accent)] text-white text-sm font-semibold disabled:opacity-50">
                {dialog.lenke ? "Lagre" : "Legg til"}
              </button>
            </div>
            <p className="hidden md:block text-xs text-[var(--muted)]">Tips: marker tekst og trykk ⌘K, eller lim inn en adresse over markert tekst.</p>
          </form>
        </div>,
        document.body
      )}
    </>
  );
});

export default Meldingsfelt;
