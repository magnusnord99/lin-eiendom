import type { Prisma, PrismaClient } from "@/app/generated/prisma/client";
import { BILDE_KATEGORI, DOKUMENT_FEIL, MAPPE_FEIL, erGyldigDokumentKategori, normaliserMappe } from "./dokument";

// Mappene i en boligs dokumenter. Hvor en fil ligger, står på `Dokument.mappe`. Tabellen
// `Dokumentmappe` gjør at en mappe finnes også når den er tom.

export const MAPPE_FINNES = "Det finnes allerede en mappe med det navnet her.";
export const MAPPE_IKKE_FUNNET = "Fant ikke mappen.";
export const MAPPE_I_SEG_SELV = "En mappe kan ikke flyttes inn i seg selv.";
export const MAPPE_IKKE_TOM = "Mappen inneholder fortsatt filer.";
export const UGYLDIG_KATEGORI = "Ugyldig kategori.";
export const UGYLDIG_DELPROSJEKT = "Delprosjektet tilhører ikke denne eiendommen.";
export const KJENTE_MAPPEFEIL = [DOKUMENT_FEIL, MAPPE_FEIL, MAPPE_FINNES, MAPPE_IKKE_FUNNET, MAPPE_I_SEG_SELV, MAPPE_IKKE_TOM, UGYLDIG_KATEGORI, UGYLDIG_DELPROSJEKT];

type Db = Pick<PrismaClient, "dokument" | "dokumentmappe">;

// «A/B/C» gir A, A/B og A/B/C.
export function medOvermapper(sti: string): string[] {
  const deler = sti.split("/");
  return deler.map((_, i) => deler.slice(0, i + 1).join("/"));
}

export const mappenavn = (sti: string) => sti.slice(sti.lastIndexOf("/") + 1);
export const overmappe = (sti: string) => (sti.includes("/") ? sti.slice(0, sti.lastIndexOf("/")) : "");
export const erIEllerUnder = (sti: string, mappe: string) => sti === mappe || sti.startsWith(`${mappe}/`);

// Sørger for at mappen og overmappene finnes i tabellen. Tåler at flere opplastinger gjør det samtidig.
export async function sikreMapper(db: Pick<PrismaClient, "dokumentmappe">, eiendomId: number, sti: string | null): Promise<void> {
  if (!sti) return;
  for (const s of medOvermapper(sti)) {
    await db.dokumentmappe.upsert({ where: { eiendomId_sti: { eiendomId, sti: s } }, create: { eiendomId, sti: s }, update: {} });
  }
}

// Alle mapper per bolig: de i tabellen og de som bare finnes fordi en fil ligger der.
export async function hentMapperPerBolig(db: Db, eiendomId?: number): Promise<Map<number, string[]>> {
  const [rader, dokumenter] = await Promise.all([
    db.dokumentmappe.findMany({ where: { eiendomId }, select: { eiendomId: true, sti: true } }),
    db.dokument.findMany({
      where: { eiendomId, mappe: { not: null }, kategori: { not: BILDE_KATEGORI } },
      select: { eiendomId: true, mappe: true },
      distinct: ["eiendomId", "mappe"],
    }),
  ]);
  const perBolig = new Map<number, Set<string>>();
  for (const { eiendomId: id, sti } of [...rader, ...dokumenter.map((d) => ({ eiendomId: d.eiendomId, sti: d.mappe }))]) {
    if (!sti) continue;
    const sett = perBolig.get(id) ?? new Set<string>();
    medOvermapper(sti).forEach((s) => sett.add(s));
    perBolig.set(id, sett);
  }
  return new Map([...perBolig].map(([id, sett]) => [id, [...sett].sort((a, b) => a.localeCompare(b, "nb"))]));
}

export async function hentMapper(db: Db, eiendomId: number): Promise<string[]> {
  return (await hentMapperPerBolig(db, eiendomId)).get(eiendomId) ?? [];
}

export async function opprettMappe(prisma: PrismaClient, eiendomId: number, mappe: unknown): Promise<string> {
  const sti = normaliserMappe(mappe);
  if (sti == null) throw new Error(MAPPE_FEIL);
  if ((await hentMapper(prisma, eiendomId)).includes(sti)) throw new Error(MAPPE_FINNES);
  await sikreMapper(prisma, eiendomId, sti);
  return sti;
}

async function krevDokument(prisma: PrismaClient, id: number) {
  const dokument = Number.isInteger(id) ? await prisma.dokument.findFirst({ where: { id, kategori: { not: BILDE_KATEGORI } } }) : null;
  if (!dokument) throw new Error(DOKUMENT_FEIL);
  return dokument;
}

// Flytter én fil. Tomt mål er øverste nivå. Mappen den lå i, blir værende.
export async function flyttDokument(prisma: PrismaClient, id: number, tilMappe: unknown): Promise<void> {
  const mal = normaliserMappe(tilMappe);
  const dokument = await krevDokument(prisma, id);
  if (mal != null && !(await hentMapper(prisma, dokument.eiendomId)).includes(mal)) throw new Error(MAPPE_IKKE_FUNNET);
  await sikreMapper(prisma, dokument.eiendomId, dokument.mappe);
  await prisma.dokument.update({ where: { id }, data: { mappe: mal } });
}

// Flytter en mappe med alt innholdet inn i en annen mappe. Tomt mål er øverste nivå.
export async function flyttMappe(prisma: PrismaClient, eiendomId: number, fraMappe: unknown, tilMappe: unknown): Promise<string> {
  const fra = normaliserMappe(fraMappe);
  const mal = normaliserMappe(tilMappe);
  const mapper = await hentMapper(prisma, eiendomId);
  if (fra == null || !mapper.includes(fra) || (mal != null && !mapper.includes(mal))) throw new Error(MAPPE_IKKE_FUNNET);
  if (mal != null && erIEllerUnder(mal, fra)) throw new Error(MAPPE_I_SEG_SELV);
  const ny = [mal, mappenavn(fra)].filter(Boolean).join("/");
  if (ny === fra) return fra;
  if (mapper.includes(ny)) throw new Error(MAPPE_FINNES);

  const berort = mapper.filter((m) => erIEllerUnder(m, fra)).map((m) => ({ gammel: m, ny: ny + m.slice(fra.length) }));
  // Undermapper kan bli for lange på det nye stedet, så alle sjekkes før noe endres.
  berort.forEach((b) => normaliserMappe(b.ny));
  const handlinger: Prisma.PrismaPromise<unknown>[] = berort.flatMap((b) => [
    prisma.dokumentmappe.deleteMany({ where: { eiendomId, sti: b.gammel } }),
    prisma.dokumentmappe.create({ data: { eiendomId, sti: b.ny } }),
    prisma.dokument.updateMany({ where: { eiendomId, mappe: b.gammel, kategori: { not: BILDE_KATEGORI } }, data: { mappe: b.ny } }),
  ]);
  await sikreMapper(prisma, eiendomId, overmappe(fra) || null);
  await prisma.$transaction(handlinger);
  return ny;
}

// Fjerner en mappe og undermappene. Filene må være slettet først, siden de også ligger i lagringen.
export async function slettTomMappe(prisma: PrismaClient, eiendomId: number, mappe: unknown): Promise<void> {
  const sti = normaliserMappe(mappe);
  if (sti == null) throw new Error(MAPPE_IKKE_FUNNET);
  const iBruk = await prisma.dokument.findMany({ where: { eiendomId, mappe: { not: null } }, select: { mappe: true }, distinct: ["mappe"] });
  if (iBruk.some((d) => erIEllerUnder(d.mappe!, sti))) throw new Error(MAPPE_IKKE_TOM);
  const rader = await prisma.dokumentmappe.findMany({ where: { eiendomId }, select: { id: true, sti: true } });
  await prisma.dokumentmappe.deleteMany({ where: { id: { in: rader.filter((r) => erIEllerUnder(r.sti, sti)).map((r) => r.id) } } });
}

export async function endreDokument(prisma: PrismaClient, id: number, input: { kategori: unknown; delprosjektId: unknown }): Promise<void> {
  const dokument = await krevDokument(prisma, id);
  if (!erGyldigDokumentKategori(input.kategori)) throw new Error(UGYLDIG_KATEGORI);
  let delprosjektId: number | null = null;
  if (input.delprosjektId != null) {
    const delprosjekt = Number.isInteger(input.delprosjektId)
      ? await prisma.delprosjekt.findFirst({ where: { id: input.delprosjektId as number, eiendomId: dokument.eiendomId }, select: { id: true } })
      : null;
    if (!delprosjekt) throw new Error(UGYLDIG_DELPROSJEKT);
    delprosjektId = delprosjekt.id;
  }
  await prisma.dokument.update({ where: { id }, data: { kategori: input.kategori, delprosjektId } });
}
