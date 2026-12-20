import { erPaPause, oppgavePeriode, starterForTidlig, venterPa, type OppgaveKort } from "@/lib/oppgave";
import type { PlanOppgave } from "@/lib/kalenderplan";
import type { KalenderOppgave } from "./kalenderTyper";

// Dagene kalenderen viser for måneden `anker` ligger i: hele uker, mandag til søndag.
// Ankerets egen uke er alltid med, så ukevisningen er et utsnitt av de samme dagene.
export function manedsRutenett(anker: string): string[] {
  const [aar, maaned] = anker.split("-").map(Number);
  const start = new Date(Date.UTC(aar, maaned - 1, 1));
  const slutt = new Date(Date.UTC(aar, maaned, 0));
  // getUTCDay() er 0 = søndag; (dag + 6) % 7 gir 0 = mandag.
  start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
  slutt.setUTCDate(slutt.getUTCDate() + (6 - ((slutt.getUTCDay() + 6) % 7)));
  const datoer: string[] = [];
  for (const d = new Date(start); d <= slutt; d.setUTCDate(d.getUTCDate() + 1)) datoer.push(d.toISOString().slice(0, 10));
  return datoer;
}

// Deler uferdige oppgaver i dem som har minst én dag mellom `forsteDag` og `sisteDag`
// (tegnes som striper) og resten (tegnes ikke, men telles i planleggingsmodusen).
export function tilKalenderOppgaver(
  kort: OppgaveKort[],
  iDag: string,
  forsteDag: string,
  sisteDag: string
): { oppgaver: KalenderOppgave[]; andre: PlanOppgave[] } {
  const oppgaver: KalenderOppgave[] = [];
  const andre: PlanOppgave[] = [];
  for (const k of kort) {
    if (k.status === "ferdig") continue;
    const periode = oppgavePeriode(k, iDag);
    if (!periode || periode.til < forsteDag || periode.fra > sisteDag) {
      andre.push({
        id: k.id,
        tittel: k.tittel,
        start: k.start,
        frist: k.frist,
        estimerteTimer: k.estimerteTimer,
      prosentFerdig: k.prosentFerdig,
        ansvarligIder: k.ansvarlige.map((a) => a.id),
        pauset: k.pauset,
        pauseTil: k.pauseTil,
        pauseFra: k.pauseFra,
        ekstern: k.ekstern,
      });
      continue;
    }
    oppgaver.push({
      id: k.id,
      tittel: k.tittel,
      eiendomId: k.eiendomId,
      eiendomTittel: k.eiendomTittel,
      delprosjektNavn: k.delprosjektNavn,
      status: k.status,
      start: k.start,
      frist: k.frist,
      fra: periode.fra,
      til: periode.til,
      forfalt: k.frist != null && k.frist < iDag,
      ansvarlige: k.ansvarlige,
      estimerteTimer: k.estimerteTimer,
      prosentFerdig: k.prosentFerdig,
      paPause: erPaPause(k, iDag),
      pauset: k.pauset,
      pauseTil: k.pauseTil,
        pauseFra: k.pauseFra,
      venterPa: venterPa(k).map((a) => a.tittel),
      starterForTidlig: starterForTidlig(k).map((a) => a.tittel),
      ekstern: k.ekstern,
      firma: k.firma,
    });
  }
  return { oppgaver, andre };
}
