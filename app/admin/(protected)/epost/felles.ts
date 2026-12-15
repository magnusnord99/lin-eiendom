import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";

// Innlogget brukers id, eller null. Sidene under /admin er alt beskyttet av
// layouten; denne brukes der vi trenger id-en til tilgangskontroll.
export async function innloggetBrukerId(): Promise<number | null> {
  const session = await getServerSession(authOptions);
  const id = session?.user?.id ? parseInt(session.user.id, 10) : NaN;
  return Number.isInteger(id) ? id : null;
}

const OSLO = "Europe/Oslo";
const dag = new Intl.DateTimeFormat("nb-NO", { timeZone: OSLO, year: "numeric", month: "2-digit", day: "2-digit" });
const klokke = new Intl.DateTimeFormat("nb-NO", { timeZone: OSLO, hour: "2-digit", minute: "2-digit" });
const kortDato = new Intl.DateTimeFormat("nb-NO", { timeZone: OSLO, day: "numeric", month: "short" });
const langDato = new Intl.DateTimeFormat("nb-NO", { timeZone: OSLO, day: "numeric", month: "short", year: "numeric" });
const aar = new Intl.DateTimeFormat("nb-NO", { timeZone: OSLO, year: "numeric" });
const fullt = new Intl.DateTimeFormat("nb-NO", { timeZone: OSLO, dateStyle: "long", timeStyle: "short" });

// Klokkeslett for i dag, ellers dato; årstall bare når det ikke er i år.
export function kortTid(tid: Date, naa: Date = new Date()): string {
  if (dag.format(tid) === dag.format(naa)) return klokke.format(tid);
  return aar.format(tid) === aar.format(naa) ? kortDato.format(tid) : langDato.format(tid);
}

export function fullTid(tid: Date): string {
  return fullt.format(tid);
}

export function lesListe(json: string): string[] {
  try {
    const verdi: unknown = JSON.parse(json);
    return Array.isArray(verdi) ? verdi.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

export function storrelseTekst(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${Math.round(bytes / 1000)} kB`;
  return `${(bytes / 1_000_000).toFixed(1).replace(".", ",")} MB`;
}

// Sant når e-posttjenesten har meldt at avsenderen ikke kunne bekreftes.
export function avsenderUbekreftet(autentisering: string | null): boolean {
  if (!autentisering) return false;
  try {
    const a = JSON.parse(autentisering) as Record<string, unknown>;
    const verdi = (felt: string) => {
      const v = a[felt];
      const tekst = typeof v === "string" ? v : typeof v === "object" && v != null ? (v as { result?: unknown }).result : null;
      return typeof tekst === "string" ? tekst.toLowerCase() : null;
    };
    if (verdi("dmarc") === "fail") return true;
    return verdi("spf") === "fail" && verdi("dkim") === "fail";
  } catch {
    return false;
  }
}
