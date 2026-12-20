import { z } from "zod";
import type { Bolig, Delprosjekt, PrismaClient } from "@/app/generated/prisma/client";
import type { McpBruker } from "./tilgang";

// Det verktøymodulene under lib/mcp deler.

// En feil brukeren (eller Claude) kan rette opp; meldingen sendes tilbake som den er.
export class Brukerfeil extends Error {}

type Innholdsdel = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };

// Returneres fra et verktøy som skal svare med noe annet enn JSON, f.eks. et bilde.
export class Innhold {
  constructor(readonly deler: Innholdsdel[]) {}
}

export const idSkjema = z.number().int().positive();
export const datoSkjema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).describe("Dato på formen åååå-mm-dd");

export function tilDato(iso: string): Date {
  const dato = new Date(`${iso}T00:00:00.000Z`);
  if (Number.isNaN(dato.getTime()) || dato.toISOString().slice(0, 10) !== iso) throw new Brukerfeil(`Ugyldig dato: ${iso}`);
  return dato;
}

export const iso = (dato: Date | null | undefined) => (dato ? dato.toISOString().slice(0, 10) : null);

export const osloIDag = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Oslo" }).format(new Date());

export type Merknader = { skriver?: boolean; sletter?: boolean };

export type Verktoysett = {
  prisma: PrismaClient;
  bruker: McpBruker;
  verktoy: <Skjema extends z.ZodRawShape>(
    navn: string,
    beskrivelse: string,
    skjema: Skjema,
    merknader: Merknader,
    utfor: (args: z.infer<z.ZodObject<Skjema>>) => Promise<unknown>
  ) => void;
  krevEiendom: (eiendomId: number) => Promise<Bolig>;
  krevDelprosjekt: (delprosjektId: number, eiendomId: number) => Promise<Delprosjekt>;
  finnBruker: (navn: string, opts?: { kunEier?: boolean }) => Promise<{ id: number; navn: string; rolle: string }>;
};

// Gjør kjente feilmeldinger fra lib/ om til brukerfeil, så de når frem til Claude.
export async function medBrukerfeil<T>(erKjent: (melding: string) => boolean, handling: () => Promise<T>): Promise<T> {
  try {
    return await handling();
  } catch (err) {
    if (err instanceof Error && !(err instanceof Brukerfeil) && erKjent(err.message)) throw new Brukerfeil(err.message);
    throw err;
  }
}
