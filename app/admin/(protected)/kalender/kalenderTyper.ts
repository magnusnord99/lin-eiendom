import type { TilgRad } from "@/lib/kalenderstriper";

// Typer og små hjelpere som deles av kalenderens klientkomponenter.

export type TilgjengelighetStatus = "ledig" | "ikke_ledig";
export type TilgjengelighetRad = TilgRad;

export interface ArbeidshendelseRad {
  id: number;
  eiendomId: number;
  eiendomTittel: string;
  tittel: string;
  beskrivelse: string | null;
  dato: string;
  fraKl: string | null;
  tilKl: string | null;
}

// En uferdig oppgave og dagene (fra–til, begge med) den vises på.
export interface KalenderOppgave {
  id: number;
  tittel: string;
  eiendomId: number;
  eiendomTittel: string;
  delprosjektNavn: string | null;
  status: "apen" | "pagar" | "ferdig";
  start: string | null;
  frist: string | null;
  fra: string;
  til: string;
  forfalt: boolean;
  ansvarlige: Array<{ id: number; navn: string }>;
  estimerteTimer: number | null;
  // Hvor mange prosent som er gjort, 0-100.
  prosentFerdig: number;
  // På pause akkurat nå (regnet ut fra `pauset`, `pauseTil` og dagens dato).
  paPause?: boolean;
  pauset?: boolean;
  pauseTil?: string | null;
  pauseFra?: string | null;
  // Titlene på uferdige oppgaver denne venter på, og de av dem som er planlagt
  // ferdige etter at denne skal starte.
  venterPa?: string[];
  starterForTidlig?: string[];
  // Gjøres av et eksternt firma (teller ikke i timene), og navnet på firmaet.
  ekstern?: boolean;
  firma?: string | null;
}

// Hvilken stripe som dras eller er valgt.
export type StripeRef = { type: "oppgave"; id: number } | { type: "pause"; id: number } | { type: "tilg"; nokkel: string };

export function refNokkel(ref: StripeRef): string {
  return ref.type === "tilg" ? ref.nokkel : `${ref.type}-${ref.id}`;
}

export function oppgaveFarge(oppgave: Pick<KalenderOppgave, "forfalt" | "status">): string {
  if (oppgave.forfalt) return "bg-red-100 dark:bg-red-400/15 text-red-800 dark:text-red-300";
  return oppgave.status === "pagar"
    ? "bg-blue-100 dark:bg-blue-400/15 text-blue-800 dark:text-blue-300"
    : "bg-slate-200 dark:bg-slate-600/40 text-slate-800 dark:text-slate-200";
}

// Fast, deterministisk palett: fargen er `brukerId % PALETT.length`.
const PALETT = ["#2563eb", "#16a34a", "#d97706", "#dc2626", "#7c3aed", "#0891b2"];

export function paletteFarge(brukerId: number): string {
  return PALETT[((brukerId % PALETT.length) + PALETT.length) % PALETT.length];
}

export const SKRAVERT = "repeating-linear-gradient(135deg, transparent 0 5px, rgba(100,116,139,0.18) 5px 7px)";

export function formaterDatoNorsk(iso: string): string {
  const [aar, maaned, dag] = iso.split("-");
  return `${dag}.${maaned}.${aar}`;
}

// «15.12»: dag og måned, til etiketten som følger en dratt kant.
export function formaterDagManed(iso: string): string {
  const [, maaned, dag] = iso.split("-");
  return `${dag}.${maaned}`;
}

export function tilgjengelighetTekst(rad: { brukerNavn: string; status: TilgjengelighetStatus; fraKl: string | null; tilKl: string | null }): string {
  const tid = rad.fraKl && rad.tilKl ? ` ${rad.fraKl}–${rad.tilKl}` : "";
  return `${rad.brukerNavn} ${rad.status === "ledig" ? "ledig" : "ikke ledig"}${tid}`;
}

export const TILG_FARGE: Record<TilgjengelighetStatus, string> = {
  ledig: "bg-emerald-100 dark:bg-emerald-400/15 text-emerald-900 dark:text-emerald-200",
  ikke_ledig: "bg-slate-100 dark:bg-slate-700/40 text-slate-600 dark:text-slate-300",
};
