"use client";

import { uploadPresigned } from "@vercel/blob/client";
import { FILTYPE_FEIL, FIL_FOR_STOR, MAKS_FILSTORRELSE, erSystemfil, filtypeFor, lagringsnavn, lagringsprefiks } from "@/lib/dokument";

// Opplasting rett fra nettleseren til lagringen, så store filer og hele mapper går.
// Tjeneren utsteder en signert adresse per fil og registrerer filen etterpå.

// Filer over denne størrelsen lastes opp i biter, så et brudd ikke betyr forfra.
const DELT_OPPLASTING_FRA = 20_000_000;

export type Opplastingsfil = { fil: File; // Mappen filen lå i på maskinen, f.eks. «Boligmappe/Tegninger». Tom = ingen.
  mappe: string };

async function feilFra(svar: Response): Promise<string> {
  try {
    return (await svar.json()).error ?? "Noe gikk galt. Prøv igjen.";
  } catch {
    return "Noe gikk galt. Prøv igjen.";
  }
}

// Laster innholdet opp under boligens mappe og gir tilbake stien det ble lagret på.
export async function lastOppTilLagring(eiendomId: number, innhold: Blob, navn: string, onFremdrift?: (prosent: number) => void): Promise<string> {
  const type = filtypeFor(navn);
  if (type == null) throw new Error(FILTYPE_FEIL);
  if (innhold.size > MAKS_FILSTORRELSE) throw new Error(FIL_FOR_STOR);
  const tilfeldig = Math.random().toString(36).slice(2, 10);
  const sti = `${lagringsprefiks(eiendomId)}${Date.now()}-${tilfeldig}-${lagringsnavn(navn)}`;
  const resultat = await uploadPresigned(sti, innhold, {
    access: "private",
    handleUploadUrl: "/api/dokumenter/opplasting",
    clientPayload: String(eiendomId),
    contentType: type,
    multipart: innhold.size > DELT_OPPLASTING_FRA,
    onUploadProgress: onFremdrift ? (e) => onFremdrift(Math.round(e.percentage)) : undefined,
  });
  return resultat.pathname;
}

export async function registrerOpplasting(data: Record<string, unknown>): Promise<number> {
  const svar = await fetch("/api/dokumenter/registrer", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(data) });
  if (!svar.ok) throw new Error(await feilFra(svar));
  return (await svar.json()).id;
}

// Kjører oppgavene med noen få om gangen, så en mappe med hundre filer ikke åpner hundre forbindelser.
export async function iKo<T>(elementer: T[], samtidig: number, arbeid: (element: T, indeks: number) => Promise<void>): Promise<void> {
  let neste = 0;
  await Promise.all(
    Array.from({ length: Math.min(samtidig, elementer.length) }, async () => {
      while (neste < elementer.length) {
        const i = neste++;
        await arbeid(elementer[i], i);
      }
    })
  );
}

// ---------- Mapper ----------

// Filene fra «Velg mappe» eller «Velg filer», med mappen de lå i.
export function fraFilvelger(filer: FileList | null): Opplastingsfil[] {
  return [...(filer ?? [])]
    .filter((fil) => !erSystemfil(fil.name))
    .map((fil) => ({ fil, mappe: (fil.webkitRelativePath ?? "").split("/").slice(0, -1).join("/") }));
}

function lesMappe(leser: FileSystemDirectoryReader): Promise<FileSystemEntry[]> {
  return new Promise((ferdig, feil) => {
    const alle: FileSystemEntry[] = [];
    // readEntries gir innholdet i bolker og må kalles til den svarer tomt.
    const les = () => leser.readEntries((bolk) => (bolk.length === 0 ? ferdig(alle) : (alle.push(...bolk), les())), feil);
    les();
  });
}

async function fraOppforing(oppforing: FileSystemEntry, mappe: string, ut: Opplastingsfil[]): Promise<void> {
  if (oppforing.isFile) {
    const fil = await new Promise<File>((ferdig, feil) => (oppforing as FileSystemFileEntry).file(ferdig, feil));
    if (!erSystemfil(fil.name)) ut.push({ fil, mappe });
  } else if (oppforing.isDirectory) {
    const under = mappe === "" ? oppforing.name : `${mappe}/${oppforing.name}`;
    for (const barn of await lesMappe((oppforing as FileSystemDirectoryEntry).createReader())) await fraOppforing(barn, under, ut);
  }
}

// Filene fra noe som er sluppet på siden. Mapper leses med alt de inneholder.
export async function fraSlipp(data: DataTransfer): Promise<Opplastingsfil[]> {
  // Oppføringene må hentes før første «await», ellers er de borte.
  const oppforinger = [...data.items].map((element) => element.webkitGetAsEntry?.() ?? null);
  if (oppforinger.every((o) => o == null)) return fraFilvelger(data.files);
  const ut: Opplastingsfil[] = [];
  for (const oppforing of oppforinger) if (oppforing) await fraOppforing(oppforing, "", ut);
  return ut;
}

// ---------- Bilder ----------

// Skalerer et bilde ned til høyst `maks` piksler på lengste side og lagrer det som JPEG.
// Gir null når nettleseren ikke kan lese bildet (f.eks. HEIC utenfor Safari).
export async function forminskBilde(fil: Blob, maks: number, kvalitet: number): Promise<Blob | null> {
  let bilde: ImageBitmap;
  try {
    bilde = await createImageBitmap(fil, { imageOrientation: "from-image" });
  } catch {
    return null;
  }
  try {
    const skala = Math.min(1, maks / Math.max(bilde.width, bilde.height));
    const lerret = document.createElement("canvas");
    lerret.width = Math.max(1, Math.round(bilde.width * skala));
    lerret.height = Math.max(1, Math.round(bilde.height * skala));
    const tegn = lerret.getContext("2d");
    if (!tegn) return null;
    tegn.drawImage(bilde, 0, 0, lerret.width, lerret.height);
    return await new Promise<Blob | null>((ferdig) => lerret.toBlob(ferdig, "image/jpeg", kvalitet));
  } finally {
    bilde.close();
  }
}

export const jpegNavn = (navn: string) => `${navn.replace(/\.[^.]*$/, "") || "bilde"}.jpg`;
