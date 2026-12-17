import type { PrismaClient } from "@/app/generated/prisma/client";
import { MAKS_BELOP, rundTilOre } from "./penger";

// Økonomi per eiendom: lånekostnader, kontantstrøm, yield og prognose. Tallene er
// en beregning ut fra lånevilkår og de inntektene og kostnadene som er lagt inn
// (løpende eller forventet), ikke et regnskap over faktiske betalinger.

export const LAAN_TYPER = ["annuitet", "serie", "avdragsfri"] as const;
export type LaanType = (typeof LAAN_TYPER)[number];
export const LAAN_TYPE_LABELS: Record<LaanType, string> = {
  annuitet: "Annuitetslån",
  serie: "Serielån",
  avdragsfri: "Avdragsfritt",
};

export const POST_TYPER = ["inntekt", "kostnad"] as const;
export type PostType = (typeof POST_TYPER)[number];
export const POST_PERIODER = ["maned", "aar", "engang"] as const;
export type PostPeriode = (typeof POST_PERIODER)[number];
// Hvor sikker posten er: avtalt (kontrakt finnes), forventet eller usikker.
export const POST_SIKKERHETER = ["avtalt", "forventet", "usikker"] as const;
export type PostSikkerhet = (typeof POST_SIKKERHETER)[number];
export const POST_SIKKERHET_LABELS: Record<PostSikkerhet, string> = {
  avtalt: "Avtalt",
  forventet: "Forventet",
  usikker: "Usikker",
};

export const LAAN_FEIL = "Fant ikke lånet.";
export const POST_FEIL = "Fant ikke posten.";

export type LaanInput = {
  navn: string;
  belop: number;
  rente: number;
  type: LaanType;
  lopetidAar: number;
  // åååå-mm-dd
  startDato: string;
  termingebyr: number;
};

export type PostInput = {
  type: PostType;
  navn: string;
  belop: number;
  per: PostPeriode;
  // åååå-mm-dd. Løpende post: første dag den gjelder (tom = løper allerede).
  // Engangspost: datoen beløpet forfaller (påkrevd).
  fraDato?: string | null;
  // Siste dag en løpende post gjelder. Brukes ikke for engangsposter.
  tilDato?: string | null;
  sikkerhet?: PostSikkerhet;
  notat?: string | null;
};

function tilDato(iso: unknown): Date | null {
  if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
  const dato = new Date(`${iso}T00:00:00.000Z`);
  return !Number.isNaN(dato.getTime()) && dato.toISOString().slice(0, 10) === iso ? dato : null;
}

const erHeltBelop = (verdi: unknown, min: number): verdi is number =>
  typeof verdi === "number" && Number.isInteger(verdi) && verdi >= min && verdi <= MAKS_BELOP;

// Norsk feilmelding, eller null når lånet er gyldig.
export function validerLaan(input: LaanInput): string | null {
  if (typeof input.navn !== "string" || !input.navn.trim()) return "Lånet må ha et navn.";
  if (input.navn.trim().length > 100) return "Navnet er for langt.";
  if (!erHeltBelop(input.belop, 1)) return "Lånebeløpet må være et helt kronebeløp over 0.";
  if (typeof input.rente !== "number" || !Number.isFinite(input.rente) || input.rente < 0 || input.rente > 100) {
    return "Renten må være mellom 0 og 100 prosent.";
  }
  if (!(LAAN_TYPER as readonly string[]).includes(input.type)) return "Ugyldig lånetype.";
  if (!Number.isInteger(input.lopetidAar) || input.lopetidAar < 1 || input.lopetidAar > 50) return "Løpetiden må være mellom 1 og 50 år.";
  if (tilDato(input.startDato) == null) return "Ugyldig dato.";
  if (!erHeltBelop(input.termingebyr, 0)) return "Termingebyret må være et helt kronebeløp på 0 eller mer.";
  return null;
}

export function validerPost(input: PostInput): string | null {
  if (!(POST_TYPER as readonly string[]).includes(input.type)) return "Ugyldig type.";
  if (typeof input.navn !== "string" || !input.navn.trim()) return "Posten må ha et navn.";
  if (input.navn.trim().length > 100) return "Navnet er for langt.";
  if (!erHeltBelop(input.belop, 1)) return "Beløpet må være et helt kronebeløp over 0.";
  if (!(POST_PERIODER as readonly string[]).includes(input.per)) return "Ugyldig periode.";
  const fra = input.fraDato || null;
  const til = input.tilDato || null;
  if (fra != null && tilDato(fra) == null) return "Ugyldig fra-dato.";
  if (input.per === "engang") {
    if (fra == null) return "En engangspost må ha en dato.";
  } else {
    if (til != null && tilDato(til) == null) return "Ugyldig til-dato.";
    if (fra != null && til != null && til < fra) return "Til-datoen kan ikke være før fra-datoen.";
  }
  if (input.sikkerhet != null && !(POST_SIKKERHETER as readonly string[]).includes(input.sikkerhet)) return "Ugyldig sikkerhet.";
  if (input.notat != null && (typeof input.notat !== "string" || input.notat.length > 500)) return "Notatet er for langt.";
  return null;
}

// ---------- Låneberegning ----------

export type LaanVilkaar = { belop: number; rente: number; type: LaanType; lopetidAar: number; startDato: string; termingebyr: number };

export type LaanStatus = {
  // Antall månedlige terminer som er betalt per `iDag`.
  terminerBetalt: number;
  terminerTotalt: number;
  restgjeld: number;
  // Neste termin: renter, avdrag og gebyr. Alt er 0 når lånet er nedbetalt.
  renter: number;
  avdrag: number;
  gebyr: number;
  terminbelop: number;
};

// Hele måneder fra `fra` til `til` (åååå-mm-dd). Negativt når `til` er før `fra`.
export function helemaneder(fra: string, til: string): number {
  const [fa, fm, fd] = fra.split("-").map(Number);
  const [ta, tm, td] = til.split("-").map(Number);
  return (ta - fa) * 12 + (tm - fm) - (td < fd ? 1 : 0);
}

// Restgjeld etter `k` betalte terminer.
export function restgjeldEtter(laan: LaanVilkaar, k: number): number {
  const n = laan.lopetidAar * 12;
  if (laan.type === "avdragsfri") return laan.belop;
  if (k >= n) return 0;
  if (laan.type === "serie") return laan.belop * (1 - k / n);
  const r = laan.rente / 100 / 12;
  if (r === 0) return laan.belop * (1 - k / n);
  const vekst = Math.pow(1 + r, k);
  const termin = (laan.belop * r) / (1 - Math.pow(1 + r, -n));
  return laan.belop * vekst - (termin * (vekst - 1)) / r;
}

// Status for et lån per `iDag`. Første termin forfaller én måned etter startdatoen.
// `renteTillegg` (prosentpoeng) brukes til å se hva en renteendring koster.
// Et avdragsfritt lån har ingen avdrag i løpetiden, og restgjelden står urørt.
export function beregnLaan(laan: LaanVilkaar, iDag: string, renteTillegg = 0): LaanStatus {
  const n = laan.lopetidAar * 12;
  return terminEtter(laan, Math.min(n, Math.max(0, helemaneder(laan.startDato, iDag))), renteTillegg);
}

// Neste termin og restgjeld når `k` terminer er betalt.
export function terminEtter(laan: LaanVilkaar, k: number, renteTillegg = 0): LaanStatus {
  const n = laan.lopetidAar * 12;
  const medRente = { ...laan, rente: Math.max(0, laan.rente + renteTillegg) };
  // Restgjelden følger de avtalte vilkårene; tillegget gjelder bare neste termin.
  const rest = restgjeldEtter(laan, k);
  const nedbetalt = laan.type !== "avdragsfri" && k >= n;
  if (nedbetalt || rest <= 0) {
    return { terminerBetalt: k, terminerTotalt: n, restgjeld: 0, renter: 0, avdrag: 0, gebyr: 0, terminbelop: 0 };
  }

  const r = medRente.rente / 100 / 12;
  const renter = rest * r;
  let avdrag = 0;
  if (laan.type === "serie") avdrag = laan.belop / n;
  else if (laan.type === "annuitet") {
    const igjen = n - k;
    const termin = r === 0 ? rest / igjen : (rest * r) / (1 - Math.pow(1 + r, -igjen));
    avdrag = termin - renter;
  }
  return {
    terminerBetalt: k,
    terminerTotalt: n,
    restgjeld: rundTilOre(rest),
    renter: rundTilOre(renter),
    avdrag: rundTilOre(avdrag),
    gebyr: laan.termingebyr,
    terminbelop: rundTilOre(renter + avdrag + laan.termingebyr),
  };
}

// Renter og gebyrer på terminene som har forfalt til og med `til` (åååå-mm-dd),
// etter avtalte vilkår. Brukes til å regne hva lånet har kostet i eiertiden.
export function laanekostnadTil(laan: LaanVilkaar, til: string): { renter: number; gebyr: number } {
  const n = laan.lopetidAar * 12;
  const forfalt = Math.max(0, helemaneder(laan.startDato, til));
  // Avdragsfrie lån betaler renter også etter løpetiden; andre lån er ferdige etter n terminer.
  const antall = laan.type === "avdragsfri" ? forfalt : Math.min(forfalt, n);
  let renter = 0;
  for (let k = 0; k < antall; k++) renter += restgjeldEtter(laan, Math.min(k, n)) * (laan.rente / 100 / 12);
  return { renter: rundTilOre(renter), gebyr: antall * laan.termingebyr };
}

// ---------- Nøkkeltall ----------

// Månedsbeløpet for en løpende post. Engangsposter teller ikke per måned.
export const perManed = (post: { belop: number; per: string }) =>
  post.per === "engang" ? 0 : post.per === "aar" ? post.belop / 12 : post.belop;

type PostPeriodefelt = { per: string; fraDato?: string | null; tilDato?: string | null };

// Løper posten på datoen `iDag`? Engangsposter løper aldri.
export function erAktiv(post: PostPeriodefelt, iDag: string): boolean {
  if (post.per === "engang") return false;
  return (post.fraDato == null || post.fraDato <= iDag) && (post.tilDato == null || post.tilDato >= iDag);
}

// Løper posten nå eller starter den senere? Poster som er avsluttet teller ikke.
export const erAktivEllerKommende = (post: PostPeriodefelt, iDag: string): boolean =>
  post.per !== "engang" && (post.tilDato == null || post.tilDato >= iDag);

export type Nokkeltall = {
  // Per måned.
  inntekt: number;
  drift: number;
  renter: number;
  avdrag: number;
  gebyr: number;
  // Renter + avdrag + gebyr.
  laanekostnad: number;
  // Inntekt − drift − renter − gebyr − avdrag: det som blir igjen på konto.
  kontantstrom: number;
  // Som over, men uten avdrag (avdrag er nedbetaling av gjeld, ikke en kostnad).
  resultatForAvdrag: number;
  // Totalt.
  restgjeld: number;
  laanebelop: number;
  // Kjøpesum + kjøpsomkostninger + registrerte utgifter.
  totalkostnad: number;
  // Egne penger bundet: totalkostnad − opprinnelig lånebeløp (aldri under 0).
  egenkapital: number;
  // Estimert verdi nå hvis satt, ellers totalkostnad.
  verdi: number;
  // Prosent, eller null når grunnlaget mangler.
  bruttoYield: number | null;
  nettoYield: number | null;
  egenkapitalavkastning: number | null;
  belaaningsgrad: number | null;
};

const prosent = (teller: number, nevner: number): number | null => (nevner > 0 ? Math.round((teller / nevner) * 1000) / 10 : null);

// Yield regnes av totalkostnaden (kjøpesum, kjøpsomkostninger og det som er brukt på eiendommen):
// brutto = årlig inntekt / totalkostnad, netto = (årlig inntekt − årlig drift) / totalkostnad.
// Egenkapitalavkastning = årlig resultat før avdrag / egenkapital.
export function beregnNokkeltall(input: {
  kjopesum: number | null;
  // Dokumentavgift, tinglysing og andre omkostninger ved kjøpet.
  kjopsomkostninger?: number | null;
  sumUtgifter: number;
  estimertVerdiNa: number | null;
  laan: LaanVilkaar[];
  poster: Array<{ type: string; belop: number; per: string; fraDato?: string | null; tilDato?: string | null }>;
  iDag: string;
  renteTillegg?: number;
  // Regn også med løpende poster som starter senere («når alt er i gang»).
  medKommende?: boolean;
}): Nokkeltall {
  const teller = input.medKommende ? erAktivEllerKommende : erAktiv;
  const poster = input.poster.filter((p) => teller(p, input.iDag));
  const inntekt = poster.filter((p) => p.type === "inntekt").reduce((sum, p) => sum + perManed(p), 0);
  const drift = poster.filter((p) => p.type === "kostnad").reduce((sum, p) => sum + perManed(p), 0);
  const status = input.laan.map((l) => beregnLaan(l, input.iDag, input.renteTillegg ?? 0));
  const sum = (felt: "renter" | "avdrag" | "gebyr" | "restgjeld") => status.reduce((s, l) => s + l[felt], 0);
  const renter = sum("renter");
  const avdrag = sum("avdrag");
  const gebyr = sum("gebyr");
  const restgjeld = sum("restgjeld");
  const laanebelop = input.laan.reduce((s, l) => s + l.belop, 0);
  const totalkostnad = (input.kjopesum ?? 0) + (input.kjopsomkostninger ?? 0) + input.sumUtgifter;
  const egenkapital = Math.max(0, totalkostnad - laanebelop);
  const verdi = input.estimertVerdiNa ?? totalkostnad;
  const resultatForAvdrag = inntekt - drift - renter - gebyr;

  return {
    inntekt: rundTilOre(inntekt),
    drift: rundTilOre(drift),
    renter: rundTilOre(renter),
    avdrag: rundTilOre(avdrag),
    gebyr: rundTilOre(gebyr),
    laanekostnad: rundTilOre(renter + avdrag + gebyr),
    kontantstrom: rundTilOre(resultatForAvdrag - avdrag),
    resultatForAvdrag: rundTilOre(resultatForAvdrag),
    restgjeld: rundTilOre(restgjeld),
    laanebelop,
    totalkostnad: rundTilOre(totalkostnad),
    egenkapital: rundTilOre(egenkapital),
    verdi: rundTilOre(verdi),
    bruttoYield: prosent(inntekt * 12, totalkostnad),
    nettoYield: prosent((inntekt - drift) * 12, totalkostnad),
    egenkapitalavkastning: prosent(resultatForAvdrag * 12, egenkapital),
    belaaningsgrad: prosent(restgjeld, verdi),
  };
}

// ---------- Prognose ----------

export type PrognosePost = {
  type: string; navn: string; belop: number; per: string;
  fraDato?: string | null; tilDato?: string | null; sikkerhet?: string;
};

// Et planlagt salg i prognosen. `kostnadProsent` er megler og andre salgskostnader
// i prosent av salgssummen.
export type PlanlagtSalg = { dato: string; sum: number; kostnadProsent?: number };

export type PrognoseManed = {
  // åååå-mm
  maned: string;
  // Alle inntekter denne måneden, også engangsinntekter.
  inntekt: number;
  // Den delen av inntekten som er merket avtalt.
  inntektAvtalt: number;
  // Driftskostnader, også engangskostnader.
  drift: number;
  renter: number;
  avdrag: number;
  gebyr: number;
  // Netto fra et planlagt salg denne måneden: salgssum − salgskostnader − innfridd lån.
  salg: number;
  // Inntekt − drift − renter − gebyr − avdrag + salg.
  kontantstrom: number;
  // Summen av kontantstrømmen fra og med første måned i prognosen.
  akkumulert: number;
  // Det som skjer denne måneden: poster som starter eller slutter, og engangsposter.
  hendelser: string[];
};

const sisteDag = (aar: number, maned: number) => new Date(Date.UTC(aar, maned, 0)).getUTCDate();
const to = (tall: number) => String(tall).padStart(2, "0");

// Kontantstrøm måned for måned fra og med måneden `iDag` ligger i.
// En løpende post teller med hele beløpet i hver måned den gjelder minst én dag,
// årsbeløp fordeles likt på tolv måneder, og en engangspost havner i måneden den forfaller.
// Lån betales med terminene som forfaller i måneden; første termin er én måned etter utbetaling.
// Med et planlagt salg innfris lånene i salgsmåneden, nettoen kommer inn som `salg`,
// og etter det har boligen verken inntekter, kostnader eller lån.
export function beregnPrognose(input: {
  laan: LaanVilkaar[];
  poster: PrognosePost[];
  iDag: string;
  maneder?: number;
  salg?: PlanlagtSalg | null;
}): PrognoseManed[] {
  const [startAar, startManed] = input.iDag.split("-").map(Number);
  const resultat: PrognoseManed[] = [];
  let akkumulert = 0;
  let solgt = input.salg != null && input.salg.dato < `${startAar}-${to(startManed)}-01`;

  for (let i = 0; i < (input.maneder ?? 24); i++) {
    const aar = startAar + Math.floor((startManed - 1 + i) / 12);
    const maned = ((startManed - 1 + i) % 12) + 1;
    const nokkel = `${aar}-${to(maned)}`;
    const forste = `${nokkel}-01`;
    const siste = `${nokkel}-${to(sisteDag(aar, maned))}`;
    const forrigeSiste = new Date(Date.UTC(aar, maned - 1, 0)).toISOString().slice(0, 10);

    if (solgt) {
      resultat.push({ maned: nokkel, inntekt: 0, inntektAvtalt: 0, drift: 0, renter: 0, avdrag: 0, gebyr: 0, salg: 0, kontantstrom: 0, akkumulert: rundTilOre(akkumulert), hendelser: [] });
      continue;
    }

    let inntekt = 0, inntektAvtalt = 0, drift = 0;
    const hendelser: string[] = [];
    for (const post of input.poster) {
      let belop = 0;
      if (post.per === "engang") {
        if (post.fraDato?.slice(0, 7) !== nokkel) continue;
        belop = post.belop;
        hendelser.push(post.navn);
      } else {
        if ((post.fraDato != null && post.fraDato > siste) || (post.tilDato != null && post.tilDato < forste)) continue;
        belop = perManed(post);
        if (post.fraDato?.slice(0, 7) === nokkel) hendelser.push(`${post.navn} starter`);
        if (post.tilDato?.slice(0, 7) === nokkel) hendelser.push(`${post.navn} slutter`);
      }
      if (post.type === "inntekt") {
        inntekt += belop;
        if ((post.sikkerhet ?? "avtalt") === "avtalt") inntektAvtalt += belop;
      } else {
        drift += belop;
      }
    }

    let renter = 0, avdrag = 0, gebyr = 0;
    for (const laan of input.laan) {
      const n = laan.lopetidAar * 12;
      const betaltFor = Math.max(0, helemaneder(laan.startDato, forrigeSiste));
      const betaltEtter = Math.max(0, helemaneder(laan.startDato, siste));
      // Avdragsfrie lån betaler renter også etter løpetiden; andre lån er ferdige etter n terminer.
      const tak = laan.type === "avdragsfri" ? Infinity : n;
      for (let k = betaltFor; k < Math.min(betaltEtter, tak); k++) {
        const termin = terminEtter(laan, Math.min(k, n));
        renter += termin.renter;
        avdrag += termin.avdrag;
        gebyr += termin.gebyr;
      }
    }

    let salg = 0;
    if (input.salg != null && input.salg.dato <= siste) {
      // Lån som er utbetalt innfris med det som står igjen etter månedens terminer.
      const restgjeld = input.laan.reduce((sum, laan) => {
        if (laan.startDato > siste) return sum;
        return sum + restgjeldEtter(laan, Math.min(laan.lopetidAar * 12, Math.max(0, helemaneder(laan.startDato, siste))));
      }, 0);
      salg = input.salg.sum * (1 - (input.salg.kostnadProsent ?? 0) / 100) - restgjeld;
      hendelser.push("Salg, lånene innfris");
      solgt = true;
    }

    const kontantstrom = inntekt - drift - renter - gebyr - avdrag + salg;
    akkumulert += kontantstrom;
    resultat.push({
      maned: nokkel,
      inntekt: rundTilOre(inntekt),
      inntektAvtalt: rundTilOre(inntektAvtalt),
      salg: rundTilOre(salg),
      drift: rundTilOre(drift),
      renter: rundTilOre(renter),
      avdrag: rundTilOre(avdrag),
      gebyr: rundTilOre(gebyr),
      kontantstrom: rundTilOre(kontantstrom),
      akkumulert: rundTilOre(akkumulert),
      hendelser,
    });
  }
  return resultat;
}

// Legger sammen prognoser for flere eiendommer, måned for måned.
export function summerPrognoser(prognoser: Array<{ tittel: string; maneder: PrognoseManed[] }>): PrognoseManed[] {
  const lengde = Math.max(0, ...prognoser.map((p) => p.maneder.length));
  const felt = ["inntekt", "inntektAvtalt", "drift", "renter", "avdrag", "gebyr", "salg", "kontantstrom", "akkumulert"] as const;
  return Array.from({ length: lengde }, (_, i) => {
    const rad: PrognoseManed = { maned: "", inntekt: 0, inntektAvtalt: 0, drift: 0, renter: 0, avdrag: 0, gebyr: 0, salg: 0, kontantstrom: 0, akkumulert: 0, hendelser: [] };
    for (const { tittel, maneder } of prognoser) {
      const m = maneder[i];
      if (!m) continue;
      rad.maned = m.maned;
      for (const f of felt) rad[f] = rundTilOre(rad[f] + m[f]);
      rad.hendelser.push(...m.hendelser.map((h) => `${tittel}: ${h}`));
    }
    return rad;
  });
}

// Første måned (åååå-mm) i prognosen med positiv løpende kontantstrøm, eller null.
// Et salg teller ikke: det er en engangssum, ikke at driften går i pluss.
export const forstePlussManed = (prognose: PrognoseManed[]): string | null => prognose.find((m) => m.kontantstrom - m.salg > 0)?.maned ?? null;

// ---------- Database ----------

export type LaanRad = LaanVilkaar & { id: number; navn: string };
export type PostRad = {
  id: number; type: PostType; navn: string; belop: number; per: PostPeriode;
  fraDato: string | null; tilDato: string | null; sikkerhet: PostSikkerhet; notat: string | null;
};

export type EiendomOkonomi = {
  eiendomId: number;
  tittel: string;
  type: string;
  status: string;
  kjopesum: number | null;
  kjopsomkostninger: number | null;
  estimertVerdiNa: number | null;
  estimertVerdiEtterOppussing: number | null;
  // åååå-mm-dd
  kjopsdato: string | null;
  planlagtFerdig: string | null;
  // Egne forutsetninger for langtidsprognosen (null = selskapets standard).
  prisvekstProsent: number | null;
  leievekstProsent: number | null;
  kostnadsvekstProsent: number | null;
  planlagtSalgDato: string | null;
  planlagtSalgssum: number | null;
  sumUtgifter: number;
  laan: LaanRad[];
  poster: PostRad[];
};

const iso = (dato: Date) => dato.toISOString().slice(0, 10);

// Grunnlaget for økonomien på alle eiendommer, eller bare én.
export async function hentOkonomi(prisma: PrismaClient, eiendomId?: number): Promise<EiendomOkonomi[]> {
  const [eiendommer, utgifter] = await Promise.all([
    prisma.bolig.findMany({
      where: eiendomId != null ? { id: eiendomId } : undefined,
      select: {
        id: true, tittel: true, type: true, status: true, kjopesum: true, kjopsomkostninger: true, estimertVerdiNa: true,
        estimertVerdiEtterOppussing: true, kjopsdato: true, planlagtFerdig: true,
        prisvekstProsent: true, leievekstProsent: true, kostnadsvekstProsent: true, planlagtSalgDato: true, planlagtSalgssum: true,
        laan: { orderBy: { id: "asc" } },
        okonomiposter: { orderBy: { id: "asc" } },
      },
      orderBy: { tittel: "asc" },
    }),
    prisma.utgift.groupBy({ by: ["eiendomId"], where: eiendomId != null ? { eiendomId } : undefined, _sum: { belop: true } }),
  ]);
  const sumUtgifter = new Map(utgifter.map((u) => [u.eiendomId, u._sum.belop ?? 0]));

  return eiendommer.map((e) => ({
    eiendomId: e.id,
    tittel: e.tittel,
    type: e.type,
    status: e.status,
    kjopesum: e.kjopesum,
    kjopsomkostninger: e.kjopsomkostninger,
    estimertVerdiNa: e.estimertVerdiNa,
    estimertVerdiEtterOppussing: e.estimertVerdiEtterOppussing,
    kjopsdato: e.kjopsdato ? iso(e.kjopsdato) : null,
    planlagtFerdig: e.planlagtFerdig ? iso(e.planlagtFerdig) : null,
    prisvekstProsent: e.prisvekstProsent,
    leievekstProsent: e.leievekstProsent,
    kostnadsvekstProsent: e.kostnadsvekstProsent,
    planlagtSalgDato: e.planlagtSalgDato ? iso(e.planlagtSalgDato) : null,
    planlagtSalgssum: e.planlagtSalgssum,
    sumUtgifter: rundTilOre(sumUtgifter.get(e.id) ?? 0),
    laan: e.laan.map((l) => ({
      id: l.id, navn: l.navn, belop: l.belop, rente: l.rente,
      type: ((LAAN_TYPER as readonly string[]).includes(l.type) ? l.type : "annuitet") as LaanType,
      lopetidAar: l.lopetidAar, startDato: iso(l.startDato), termingebyr: l.termingebyr,
    })),
    poster: e.okonomiposter.map((p) => ({
      id: p.id, navn: p.navn, belop: p.belop,
      type: (p.type === "inntekt" ? "inntekt" : "kostnad") as PostType,
      per: ((POST_PERIODER as readonly string[]).includes(p.per) ? p.per : "maned") as PostPeriode,
      fraDato: p.fraDato ? iso(p.fraDato) : null,
      tilDato: p.tilDato ? iso(p.tilDato) : null,
      sikkerhet: ((POST_SIKKERHETER as readonly string[]).includes(p.sikkerhet) ? p.sikkerhet : "avtalt") as PostSikkerhet,
      notat: p.notat,
    })),
  }));
}

export const nokkeltallFor = (e: EiendomOkonomi, iDag: string, renteTillegg = 0, medKommende = false) =>
  beregnNokkeltall({ kjopesum: e.kjopesum, kjopsomkostninger: e.kjopsomkostninger, sumUtgifter: e.sumUtgifter, estimertVerdiNa: e.estimertVerdiNa, laan: e.laan, poster: e.poster, iDag, renteTillegg, medKommende });

// Finnes det løpende poster som ikke har startet ennå?
export const harKommendePoster = (e: EiendomOkonomi, iDag: string) => e.poster.some((p) => !erAktiv(p, iDag) && erAktivEllerKommende(p, iDag));

function laanFelt(input: LaanInput) {
  return {
    navn: input.navn.trim(), belop: input.belop, rente: input.rente, type: input.type,
    lopetidAar: input.lopetidAar, startDato: tilDato(input.startDato)!, termingebyr: input.termingebyr,
  };
}

export async function opprettLaan(prisma: PrismaClient, eiendomId: number, input: LaanInput): Promise<{ id: number }> {
  return prisma.laan.create({ data: { eiendomId, ...laanFelt(input) }, select: { id: true } });
}

export async function oppdaterLaan(prisma: PrismaClient, eiendomId: number, id: number, input: LaanInput): Promise<void> {
  if (!Number.isInteger(id)) throw new Error(LAAN_FEIL);
  const resultat = await prisma.laan.updateMany({ where: { id, eiendomId }, data: laanFelt(input) });
  if (resultat.count === 0) throw new Error(LAAN_FEIL);
}

export async function slettLaan(prisma: PrismaClient, eiendomId: number, id: number): Promise<void> {
  if (!Number.isInteger(id)) throw new Error(LAAN_FEIL);
  const resultat = await prisma.laan.deleteMany({ where: { id, eiendomId } });
  if (resultat.count === 0) throw new Error(LAAN_FEIL);
}

const postFelt = (input: PostInput) => ({
  type: input.type, navn: input.navn.trim(), belop: input.belop, per: input.per,
  fraDato: input.fraDato ? tilDato(input.fraDato) : null,
  tilDato: input.per !== "engang" && input.tilDato ? tilDato(input.tilDato) : null,
  sikkerhet: input.sikkerhet ?? "avtalt",
  notat: input.notat?.trim() || null,
});

export async function opprettPost(prisma: PrismaClient, eiendomId: number, input: PostInput): Promise<{ id: number }> {
  return prisma.okonomipost.create({ data: { eiendomId, ...postFelt(input) }, select: { id: true } });
}

export async function oppdaterPost(prisma: PrismaClient, eiendomId: number, id: number, input: PostInput): Promise<void> {
  if (!Number.isInteger(id)) throw new Error(POST_FEIL);
  const resultat = await prisma.okonomipost.updateMany({ where: { id, eiendomId }, data: postFelt(input) });
  if (resultat.count === 0) throw new Error(POST_FEIL);
}

export async function slettPost(prisma: PrismaClient, eiendomId: number, id: number): Promise<void> {
  if (!Number.isInteger(id)) throw new Error(POST_FEIL);
  const resultat = await prisma.okonomipost.deleteMany({ where: { id, eiendomId } });
  if (resultat.count === 0) throw new Error(POST_FEIL);
}

// Det planlagte salget av en bolig, slik månedsprognosen trenger det, eller null når
// det ikke er planlagt noe salg. Uten salgssum brukes anslått verdi: etter oppussing
// hvis den er satt, ellers dagens verdi, ellers det boligen har kostet.
export function planlagtSalgFor(e: EiendomOkonomi, kostnadProsent = 0): PlanlagtSalg | null {
  if (e.status === "solgt" || e.planlagtSalgDato == null) return null;
  const sum = e.planlagtSalgssum ?? e.estimertVerdiEtterOppussing ?? e.estimertVerdiNa ?? (e.kjopesum ?? 0) + e.sumUtgifter;
  return { dato: e.planlagtSalgDato, sum, kostnadProsent };
}
