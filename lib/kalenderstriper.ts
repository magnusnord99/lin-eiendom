// Ren regning for kalenderens striper: datoer (åååå-mm-dd, alltid UTC), plassering
// av striper i linjer per uke, sammenslåing av ledig-dager, og hva en dratt kant gir.

const DAG_MS = 86_400_000;

function tilTid(iso: string): number {
  const [aar, maaned, dag] = iso.split("-").map(Number);
  return Date.UTC(aar, maaned - 1, dag);
}

export function leggTilDager(iso: string, dager: number): string {
  return new Date(tilTid(iso) + dager * DAG_MS).toISOString().slice(0, 10);
}

// Alle datoene fra og med `fra` til og med `til`. Tom liste når `til` er før `fra`.
export function dagerMellom(fra: string, til: string): string[] {
  const dager: string[] = [];
  const slutt = tilTid(til);
  for (let tid = tilTid(fra); tid <= slutt; tid += DAG_MS) dager.push(new Date(tid).toISOString().slice(0, 10));
  return dager;
}

export type Periode = { fra: string; til: string };
export type Kant = "start" | "slutt";
// Hvor en stripe er tatt tak i: en av kantene, eller midt på for å flytte hele.
export type Grep = Kant | "flytt";
export type Stripe<T> = Periode & { nokkel: string; data: T };

export type StripeSegment<T> = {
  stripe: Stripe<T>;
  kolStart: number;
  kolSlutt: number;
  linje: number;
  // Stripens første/siste dag ligger i denne uka (ellers er den klippet).
  starterHer: boolean;
  slutterHer: boolean;
};

// Delen av hver stripe som faller i `uke` (sju datoer, mandag først), lagt på den
// laveste linja som er ledig. Tidligst start først, deretter lengst, deretter nøkkel.
export function plasserStriper<T>(striper: Stripe<T>[], uke: string[]): StripeSegment<T>[] {
  const forste = uke[0];
  const siste = uke[uke.length - 1];
  const sortert = striper
    .filter((s) => s.fra <= siste && s.til >= forste && s.fra <= s.til)
    .sort((a, b) => a.fra.localeCompare(b.fra) || b.til.localeCompare(a.til) || a.nokkel.localeCompare(b.nokkel));

  // opptatt[linje][kolonne-1]
  const opptatt: boolean[][] = [];
  return sortert.map((stripe) => {
    const starterHer = stripe.fra >= forste;
    const slutterHer = stripe.til <= siste;
    const kolStart = starterHer ? uke.indexOf(stripe.fra) + 1 : 1;
    const kolSlutt = slutterHer ? uke.indexOf(stripe.til) + 1 : uke.length;

    let linje = 0;
    for (; ; linje += 1) {
      const rad = (opptatt[linje] ??= new Array<boolean>(uke.length).fill(false));
      let ledig = true;
      for (let k = kolStart; k <= kolSlutt; k += 1) if (rad[k - 1]) ledig = false;
      if (ledig) {
        for (let k = kolStart; k <= kolSlutt; k += 1) rad[k - 1] = true;
        break;
      }
    }
    return { stripe, kolStart, kolSlutt, linje, starterHer, slutterHer };
  });
}

export type TilgRad = {
  id: number;
  brukerId: number;
  brukerNavn: string;
  dato: string;
  status: "ledig" | "ikke_ledig";
  fraKl: string | null;
  tilKl: string | null;
};
export type TilgStripeData = Omit<TilgRad, "id" | "dato">;

// Like nabodager for samme person (samme status og klokkeslett) blir én stripe.
export function slaaSammenTilgjengelighet(rader: TilgRad[]): Stripe<TilgStripeData>[] {
  const sortert = [...rader].sort((a, b) => a.brukerId - b.brukerId || a.dato.localeCompare(b.dato));
  const striper: Stripe<TilgStripeData>[] = [];
  for (const rad of sortert) {
    const forrige = striper[striper.length - 1];
    if (
      forrige &&
      forrige.data.brukerId === rad.brukerId &&
      forrige.data.status === rad.status &&
      forrige.data.fraKl === rad.fraKl &&
      forrige.data.tilKl === rad.tilKl &&
      leggTilDager(forrige.til, 1) === rad.dato
    ) {
      forrige.til = rad.dato;
      continue;
    }
    striper.push({
      nokkel: `tilg-${rad.brukerId}-${rad.dato}`,
      fra: rad.dato,
      til: rad.dato,
      data: { brukerId: rad.brukerId, brukerNavn: rad.brukerNavn, status: rad.status, fraKl: rad.fraKl, tilKl: rad.tilKl },
    });
  }
  return striper;
}

function dagerFra(fra: string, til: string): number {
  return Math.round((Date.parse(`${til}T00:00:00Z`) - Date.parse(`${fra}T00:00:00Z`)) / 86_400_000);
}

// Perioden etter at én kant er dratt til `dato`. Kanten stopper på den motsatte,
// så perioden er alltid minst én dag. Ved flytting følger hele perioden pekeren:
// like mange dager som `dato` ligger fra `grepDato`, dagen pekeren tok tak i.
export function nyPeriodeVedDrag(periode: Periode, kant: Grep, dato: string, grepDato?: string): Periode {
  if (kant === "flytt") {
    const dager = dagerFra(grepDato ?? periode.fra, dato);
    return dager === 0 ? periode : { fra: leggTilDager(periode.fra, dager), til: leggTilDager(periode.til, dager) };
  }
  if (kant === "slutt") return { fra: periode.fra, til: dato < periode.fra ? periode.fra : dato };
  return { fra: dato > periode.til ? periode.til : dato, til: periode.til };
}

// Start og ferdig som skal lagres på oppgaven. Slutt-kanten setter ferdig, og fyller
// inn start fra der stripen begynte når oppgaven manglet start (ellers ville stripen
// krympet til ferdigdagen). Start-kanten setter bare start. Flytting lagrer perioden
// slik den vises, bortsett fra at en oppgave med bare ferdigdato fortsatt bare har det.
export function oppgaveDatoerEtterDrag(
  oppgave: { start: string | null; frist: string | null },
  vist: Periode,
  kant: Grep,
  ny: Periode
): { start: string | null; frist: string | null } {
  if (kant === "flytt") return { start: oppgave.start == null && oppgave.frist != null ? null : ny.fra, frist: ny.til };
  if (kant === "slutt") return { start: oppgave.start ?? vist.fra, frist: ny.til };
  return { start: ny.fra, frist: oppgave.frist };
}
