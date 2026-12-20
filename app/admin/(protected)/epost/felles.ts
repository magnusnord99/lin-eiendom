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
const fullt = new Intl.DateTimeFormat("nb-NO", { timeZone: OSLO, dateStyle: "long", timeStyle: "short" });

const ukedag = new Intl.DateTimeFormat("nb-NO", { timeZone: OSLO, weekday: "long" });
const tallDato = new Intl.DateTimeFormat("nb-NO", { timeZone: OSLO, day: "2-digit", month: "2-digit", year: "numeric" });

// Som i Mail: klokkeslett i dag, «I går», ukedag den siste uken, ellers dato.
export function kortTid(tid: Date, naa: Date = new Date()): string {
  if (dag.format(tid) === dag.format(naa)) return klokke.format(tid);
  const igaar = new Date(naa.getTime() - 24 * 60 * 60 * 1000);
  if (dag.format(tid) === dag.format(igaar)) return "I går";
  const dager = (naa.getTime() - tid.getTime()) / (24 * 60 * 60 * 1000);
  if (dager > 0 && dager < 6.5) {
    const navn = ukedag.format(tid);
    return navn.charAt(0).toUpperCase() + navn.slice(1);
  }
  return tallDato.format(tid);
}

// «Kari Megler» gir «KM», «kari@example.com» gir «K».
export function initialer(navn: string): string {
  const ord = navn.replace(/<.*>/, "").replace(/["']/g, "").trim().split(/[\s@._-]+/).filter(Boolean);
  if (ord.length === 0) return "?";
  if (navn.includes("@") && ord.length > 0 && !navn.includes(" ")) return ord[0].charAt(0).toUpperCase();
  return (ord[0].charAt(0) + (ord.length > 1 ? ord[ord.length - 1].charAt(0) : "")).toUpperCase();
}

// Fast farge per avsender, så samme person alltid får samme sirkel.
const FARGER = ["#5E8EC8", "#C46B5B", "#5BA37A", "#9B6BC4", "#C49A3F", "#4FA3A8", "#C45B8E", "#7A8794"];
export function avatarfarge(nokkel: string): string {
  let h = 0;
  for (const tegn of nokkel.toLowerCase()) h = (h * 31 + tegn.charCodeAt(0)) >>> 0;
  return FARGER[h % FARGER.length];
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
