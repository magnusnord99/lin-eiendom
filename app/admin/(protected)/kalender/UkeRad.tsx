"use client";

import { Fragment, useMemo } from "react";
import { pauseVist, plasserStriper, type Grep, type Kant, type Stripe, type StripeSegment, type TilgStripeData } from "@/lib/kalenderstriper";
import {
  oppgaveFarge,
  paletteFarge,
  SKRAVERT,
  tilgjengelighetTekst,
  TILG_FARGE,
  type ArbeidshendelseRad,
  type KalenderOppgave,
  type StripeRef, formaterDatoNorsk } from "./kalenderTyper";

export interface UkeRadProps {
  uke: string[];
  anker: string;
  valgtDato: string | null;
  tilgStriper: Stripe<TilgStripeData>[];
  oppgaveStriper: Stripe<KalenderOppgave>[];
  hendelserPerDag: Map<string, ArbeidshendelseRad[]>;
  ledigTelling: Record<string, number>;
  maksTelling: number;
  naavaerendeBrukerId: number | null;
  // Høyeste antall oppgavelinjer som vises. null = alle.
  maksOppgaveLinjer: number | null;
  onVelgDag: (dato: string) => void;
  // Gir oppgavestripene en knapp for å sette på pause eller ta av pause.
  onByttPause?: (id: number) => void;
  // Gir håndtak i endene av stripene når den er satt.
  onStartDra?: (ref: StripeRef, kant: Grep, e: React.PointerEvent) => void;
  // Stripen som dras akkurat nå (fremheves).
  aktivNokkel?: string | null;
  // Vises til høyre i dagens topplinje (timer i planleggingsmodus).
  dagTillegg?: (dato: string) => React.ReactNode;
  // Gjør oppgavestripene klikkbare.
  onVelgOppgave?: (id: number) => void;
  valgtOppgaveId?: number | null;
}

function Handtak({ kant, onPointerDown }: { kant: Kant; onPointerDown: (e: React.PointerEvent) => void }) {
  return (
    <span
      data-handtak={kant}
      onPointerDown={onPointerDown}
      // Et klikk på håndtaket skal ikke velge stripen under.
      onClick={(e) => e.stopPropagation()}
      aria-hidden="true"
      style={{ touchAction: "none" }}
      className={`absolute inset-y-0 w-2 pointer-coarse:w-5 cursor-ew-resize pointer-events-auto rounded-sm bg-current opacity-25 hover:opacity-70 ${
        kant === "start" ? "left-0" : "right-0"
      }`}
    />
  );
}

// Håndtak i enden av pausefeltet på en oppgavestripe.
function PauseHandtak({ kant, plass, onPointerDown }: { kant: Kant; plass: string; onPointerDown: (e: React.PointerEvent) => void }) {
  return (
    <span
      data-pause-handtak={kant}
      onPointerDown={onPointerDown}
      onClick={(e) => e.stopPropagation()}
      title={kant === "start" ? "Dra for å endre når pausen starter" : "Dra for å endre når pausen slutter"}
      aria-hidden="true"
      style={{ touchAction: "none" }}
      className={`absolute inset-y-0 w-2 pointer-coarse:w-5 cursor-ew-resize pointer-events-auto rounded-sm bg-amber-600 dark:bg-amber-400 opacity-60 hover:opacity-100 ${plass}`}
    />
  );
}

// Avrunding bare i endene der stripen faktisk begynner eller slutter.
function kantKlasser(seg: StripeSegment<unknown>): string {
  return `${seg.starterHer ? "rounded-l ml-0.5" : ""} ${seg.slutterHer ? "rounded-r mr-0.5" : ""}`;
}

// Én uke som rutenett: dagene er knapper som fyller hele høyden, og stripene ligger
// oppå som egne rader som spenner over kolonnene sine.
export default function UkeRad({
  uke,
  anker,
  valgtDato,
  tilgStriper,
  oppgaveStriper,
  hendelserPerDag,
  ledigTelling,
  maksTelling,
  naavaerendeBrukerId,
  maksOppgaveLinjer,
  onVelgDag,
  onStartDra,
  onByttPause,
  aktivNokkel,
  dagTillegg,
  onVelgOppgave,
  valgtOppgaveId,
}: UkeRadProps) {
  const tilgSegmenter = useMemo(() => plasserStriper(tilgStriper, uke), [tilgStriper, uke]);
  const alleOppgaveSegmenter = useMemo(() => plasserStriper(oppgaveStriper, uke), [oppgaveStriper, uke]);

  const oppgaveSegmenter =
    maksOppgaveLinjer == null ? alleOppgaveSegmenter : alleOppgaveSegmenter.filter((s) => s.linje < maksOppgaveLinjer);
  const skjulte = maksOppgaveLinjer == null ? [] : alleOppgaveSegmenter.filter((s) => s.linje >= maksOppgaveLinjer);
  const skjultPerKolonne = uke.map((_, i) => skjulte.filter((s) => s.kolStart <= i + 1 && i + 1 <= s.kolSlutt).length);

  const antallLinjer = (segmenter: StripeSegment<unknown>[]) => segmenter.reduce((maks, s) => Math.max(maks, s.linje + 1), 0);
  const tilgLinjer = antallLinjer(tilgSegmenter);
  const harHendelser = uke.some((dato) => (hendelserPerDag.get(dato)?.length ?? 0) > 0);
  const oppgaveLinjer = antallLinjer(oppgaveSegmenter);
  const harSkjulte = skjulte.length > 0;

  // Rad 1 er topplinja med dagnummer. Deretter ledig-markeringer, arbeidshendelser,
  // oppgaver og «+N oppgaver». Siste rad fyller resten av høyden.
  const tilgRad = 2;
  const hendelseRad = tilgRad + tilgLinjer;
  const oppgaveRad = hendelseRad + (harHendelser ? 1 : 0);
  const skjultRad = oppgaveRad + oppgaveLinjer;
  const innholdsRader = tilgLinjer + (harHendelser ? 1 : 0) + oppgaveLinjer + (harSkjulte ? 1 : 0);
  const gridTemplateRows = `1.5rem${innholdsRader > 0 ? ` repeat(${innholdsRader}, auto)` : ""} minmax(0.5rem, 1fr)`;

  return (
    <div
      className="grid grid-cols-7 gap-y-0.5 min-h-[6.5rem] border-b border-[var(--border)] last:border-b-0"
      style={{ gridTemplateRows }}
    >
      {uke.map((dato, i) => {
        const antallLedig = ledigTelling[dato] ?? 0;
        const erMaksOverlapp = maksTelling > 0 && antallLedig === maksTelling;
        return (
          <button
            type="button"
            key={dato}
            data-dato={dato}
            onClick={() => onVelgDag(dato)}
            style={{ gridColumn: i + 1, gridRow: "1 / -1" }}
            className={`p-1.5 text-left border-r border-[var(--border)] flex items-start justify-between gap-1 transition-colors ${
              i === 6 ? "border-r-0" : ""
            } ${erMaksOverlapp ? "bg-amber-50 dark:bg-amber-400/10" : "bg-[var(--card)] hover:bg-[var(--surface)]"} ${
              dato === valgtDato ? "ring-2 ring-[var(--primary)] ring-inset" : ""
            } ${dato.slice(0, 7) !== anker.slice(0, 7) ? "opacity-50" : ""}`}
          >
            <span className={`text-xs ${dato === anker ? "font-bold text-[var(--primary-text)]" : "text-[var(--foreground)]"}`}>
              {Number(dato.slice(8, 10))}
            </span>
            <span className="flex items-center gap-1">
              {dagTillegg?.(dato)}
              {antallLedig > 0 && (
                <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-[var(--primary)] text-white leading-none">{antallLedig}</span>
              )}
            </span>
          </button>
        );
      })}

      {tilgSegmenter.map((seg) => {
        const d = seg.stripe.data;
        const ledig = d.status === "ledig";
        const egen = d.brukerId === naavaerendeBrukerId;
        const tid = d.fraKl && d.tilKl ? ` ${d.fraKl}–${d.tilKl}` : "";
        return (
          <div
            key={seg.stripe.nokkel}
            data-stripe={seg.stripe.nokkel}
            title={tilgjengelighetTekst(d)}
            style={{
              gridColumn: `${seg.kolStart} / ${seg.kolSlutt + 1}`,
              gridRow: tilgRad + seg.linje,
              backgroundImage: ledig ? undefined : SKRAVERT,
            }}
            className={`relative z-10 pointer-events-none flex items-center gap-1 px-2 py-0.5 text-[10px] leading-tight ${TILG_FARGE[d.status]} ${kantKlasser(
              seg
            )} ${aktivNokkel === seg.stripe.nokkel ? "ring-2 ring-[var(--primary)]" : ""}`}
          >
            <span className="inline-block w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: paletteFarge(d.brukerId) }} />
            <span className="truncate">
              <span className="font-semibold">{d.brukerNavn}</span> {ledig ? "ledig" : "ikke ledig"}
              {tid}
            </span>
            {onStartDra && egen && seg.starterHer && (
              <Handtak kant="start" onPointerDown={(e) => onStartDra({ type: "tilg", nokkel: seg.stripe.nokkel }, "start", e)} />
            )}
            {onStartDra && egen && seg.slutterHer && (
              <Handtak kant="slutt" onPointerDown={(e) => onStartDra({ type: "tilg", nokkel: seg.stripe.nokkel }, "slutt", e)} />
            )}
          </div>
        );
      })}

      {harHendelser &&
        uke.map((dato, i) => {
          const hendelser = hendelserPerDag.get(dato) ?? [];
          if (hendelser.length === 0) return null;
          return (
            <div
              key={`hendelser-${dato}`}
              style={{ gridColumn: i + 1, gridRow: hendelseRad }}
              className="relative z-10 pointer-events-none flex flex-col gap-0.5 px-1.5 min-w-0"
            >
              {hendelser.slice(0, 2).map((h) => (
                <span key={h.id} className="text-[10px] px-1 py-0.5 rounded bg-[var(--surface)] text-[var(--foreground)] truncate" title={h.tittel}>
                  {h.tittel}
                </span>
              ))}
              {hendelser.length > 2 && <span className="text-[10px] text-[var(--muted)]">+{hendelser.length - 2} mer</span>}
            </div>
          );
        })}

      {oppgaveSegmenter.map((seg) => {
        const o = seg.stripe.data;
        const klikkbar = onVelgOppgave != null;
        const ref: StripeRef = { type: "oppgave", id: o.id };
        const venter = o.venterPa ?? [];
        // Pausen tegnes som et eget skravert felt oppå dagene den dekker.
        const pause = pauseVist({ ...o, fra: seg.stripe.fra, til: seg.stripe.til });
        const pauseRef: StripeRef = { type: "pause", id: o.id };
        const merknader = [
          o.ekstern ? (o.firma ? `Gjøres av ${o.firma}` : "Gjøres av eksternt firma") : null,
          o.paPause ? (o.pauseTil ? `På pause til ${formaterDatoNorsk(o.pauseTil)}` : "På pause") : null,
          !o.paPause && pause ? `Pause ${formaterDatoNorsk(pause.fra)} til ${formaterDatoNorsk(pause.til)}` : null,
          venter.length > 0 ? `Venter på: ${venter.join(", ")}` : null,
          ...(o.starterForTidlig ?? []).map((tittel) => `Starter før «${tittel}» er ferdig`),
        ].filter((m): m is string => m != null);
        return (
          <Fragment key={seg.stripe.nokkel}>
          <div
            data-stripe={seg.stripe.nokkel}
            data-pause={o.paPause ? "" : undefined}
            data-venter={venter.length > 0 ? "" : undefined}
            title={`${o.tittel} – ${o.eiendomTittel}${merknader.length > 0 ? `. ${merknader.join(". ")}.` : ""}`}
            role={klikkbar ? "button" : undefined}
            tabIndex={klikkbar ? 0 : undefined}
            data-flytt={onStartDra ? "oppgave" : undefined}
            onPointerDown={onStartDra ? (e) => onStartDra(ref, "flytt", e) : undefined}
            onClick={
              klikkbar
                ? () => onVelgOppgave(o.id)
                : onStartDra
                  ? (e) => {
                      // Stripen ligger oppå dagene: et vanlig klikk skal fortsatt åpne dagen under.
                      for (const el of document.elementsFromPoint(e.clientX, e.clientY)) {
                        if (el instanceof HTMLButtonElement && el.dataset.dato) {
                          el.click();
                          break;
                        }
                      }
                    }
                  : undefined
            }
            onKeyDown={
              klikkbar
                ? (e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onVelgOppgave(o.id);
                    }
                  }
                : undefined
            }
            style={{
              gridColumn: `${seg.kolStart} / ${seg.kolSlutt + 1}`,
              gridRow: oppgaveRad + seg.linje,
            }}
            className={`relative z-10 flex items-center gap-1 min-w-0 px-2.5 py-0.5 text-[10px] leading-tight ${oppgaveFarge(o)} ${kantKlasser(seg)} ${
              onStartDra ? "cursor-grab pointer-events-auto select-none" : klikkbar ? "cursor-pointer pointer-events-auto" : "pointer-events-none"
            } ${aktivNokkel === seg.stripe.nokkel || valgtOppgaveId === o.id ? "ring-2 ring-[var(--primary)]" : ""}`}
          >
            <span className="truncate">
              {o.paPause ? "⏸ " : venter.length > 0 ? "⏳ " : ""}
              {o.tittel}
            </span>
            {/* Haken står på ferdigdagen, altså i enden av stripen. */}
            {onByttPause && (
              <button
                type="button"
                aria-label={o.pauset ? `Ta «${o.tittel}» av pause` : `Sett «${o.tittel}» på pause`}
                title={o.pauset ? "Ta av pause" : "Sett på pause"}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onByttPause(o.id);
                }}
                className={`${seg.kolStart === seg.kolSlutt ? "hidden sm:inline-block " : ""}relative z-30 ml-auto shrink-0 px-0.5 rounded leading-none pointer-events-auto cursor-pointer opacity-60 hover:opacity-100 hover:bg-black/10 dark:hover:bg-white/15`}
              >
                {o.pauset ? "▶" : "⏸"}
              </button>
            )}
            {seg.slutterHer && o.frist && <span className={`shrink-0 ${onByttPause ? (seg.kolStart === seg.kolSlutt ? "max-sm:ml-auto" : "") : "ml-auto"}`}>✓</span>}
            {onStartDra && seg.starterHer && <Handtak kant="start" onPointerDown={(e) => onStartDra(ref, "start", e)} />}
            {onStartDra && seg.slutterHer && <Handtak kant="slutt" onPointerDown={(e) => onStartDra(ref, "slutt", e)} />}
          </div>
          {pause != null && pause.fra <= uke[6] && pause.til >= uke[0] && (
            <div
              data-pause-stripe={o.id}
              style={{
                gridColumn: `${uke.indexOf(pause.fra < uke[0] ? uke[0] : pause.fra) + 1} / ${uke.indexOf(pause.til > uke[6] ? uke[6] : pause.til) + 2}`,
                gridRow: oppgaveRad + seg.linje,
                backgroundImage: SKRAVERT,
              }}
              className={`relative z-20 pointer-events-none bg-amber-300/40 dark:bg-amber-400/25 ${
                aktivNokkel === `pause-${o.id}` ? "ring-2 ring-amber-500" : ""
              }`}
            >
              {/* Faller pausen sammen med enden av oppgaven, står håndtaket litt innenfor oppgavens eget. */}
              {onStartDra && pause.fra >= uke[0] && (
                <PauseHandtak
                  kant="start"
                  plass={pause.fra === seg.stripe.fra ? "left-3" : "left-0"}
                  onPointerDown={(e) => onStartDra(pauseRef, "start", e)}
                />
              )}
              {onStartDra && pause.til <= uke[6] && (
                <PauseHandtak
                  kant="slutt"
                  plass={pause.til === seg.stripe.til ? "right-9" : "right-0"}
                  onPointerDown={(e) => onStartDra(pauseRef, "slutt", e)}
                />
              )}
            </div>
          )}
          </Fragment>
        );
      })}

      {harSkjulte &&
        skjultPerKolonne.map((antall, i) =>
          antall === 0 ? null : (
            <span
              key={`skjult-${uke[i]}`}
              style={{ gridColumn: i + 1, gridRow: skjultRad }}
              className="relative z-10 pointer-events-none px-1.5 text-[10px] text-[var(--muted)]"
            >
              +{antall} oppgaver
            </span>
          )
        )}
    </div>
  );
}
