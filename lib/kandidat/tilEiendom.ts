import type { Prisma, PrismaClient } from "@/app/generated/prisma/client";
import { beregnKalkyle } from "../kalkyle";
import { hentKalkyleStandard } from "../innstilling";
import { synkroniserDelprosjektBudsjett, UKATEGORISERT } from "../budsjett";
import { gjeldendePoster, KANDIDAT_FEIL, SCENARIO_FEIL, tilKalkyleInput } from "./kandidat";

export const ALLEREDE_EIENDOM_FEIL = "Kandidaten er allerede gjort om til eiendom.";
export const MANGLER_KJOPESUM_FEIL = "Kandidaten må ha en kjøpesum før den kan gjøres om.";
export const UGYLDIG_VALG_FEIL = "Ugyldig valg.";

export type OmgjoringValg = { scenarioId: number; type: "leie" | "salg" };

const TYPER = ["leie", "salg"];

// Gjør en vurdert kandidat om til en eid eiendom med lån, faste poster, delprosjekter og budsjett.
// Alt skjer i én transaksjon, og kandidaten «tas» først med en betinget oppdatering. Gjettede tall
// (leie og verdi etter oppussing som scenariet ikke har satt) føres ikke over som fakta.
export async function gjorOmTilEiendom(
  prisma: PrismaClient,
  kandidatId: number,
  valg: OmgjoringValg,
  iDag: string
): Promise<{ eiendomId: number }> {
  if (!TYPER.includes(valg?.type)) throw new Error(UGYLDIG_VALG_FEIL);
  const standard = await hentKalkyleStandard(prisma);

  return prisma.$transaction(
    async (tx: Prisma.TransactionClient) => {
      const kandidat = await tx.kandidat.findUnique({
        where: { id: kandidatId },
        include: { scenarier: { include: { poster: { orderBy: { id: "asc" } } } } },
      });
      if (!kandidat) throw new Error(KANDIDAT_FEIL);
      if (kandidat.eiendomId != null) throw new Error(ALLEREDE_EIENDOM_FEIL);

      const scenario = kandidat.scenarier.find((s) => s.id === valg.scenarioId);
      if (!scenario) throw new Error(SCENARIO_FEIL);
      if (kandidat.kjopesum == null && kandidat.prisantydning == null) throw new Error(MANGLER_KJOPESUM_FEIL);

      // Betinget «ta» av kandidaten. Innenfor én prosess kjører adapteren transaksjonene etter hverandre,
      // så en samtidig omgjøring finner kandidaten allerede tatt. Mellom prosesser er det den unike
      // indeksen på eiendomId og SQLites ene skriver som hindrer en ekstra eiendom; den som taper kan
      // da få en generell feil i stedet for ALLEREDE_EIENDOM_FEIL.
      const tatt = await tx.kandidat.updateMany({
        where: { id: kandidatId, eiendomId: null },
        data: { status: "kjopt" },
      });
      if (tatt.count !== 1) throw new Error(ALLEREDE_EIENDOM_FEIL);

      const { input, leieGjettet, verdiEtterGjettet } = tilKalkyleInput(kandidat, scenario, standard);
      const kalkyle = beregnKalkyle(input);

      // Nye eiendommer opprettes uten eksplisitt «aktiv» i app/api/boliger/route.ts, så databasens standard (true) gjelder.
      const bolig = await tx.bolig.create({
        data: {
          tittel: kandidat.adresse,
          adresse: kandidat.adresse,
          by: kandidat.poststed ?? "",
          type: valg.type,
          status: "kjopt",
          beskrivelse: "Kjøpt etter vurdering i Kandidater.",
          storrelse: kandidat.braI,
          rom: kandidat.rom,
          lat: kandidat.lat,
          lng: kandidat.lng,
          kjopesum: input.kjopesum,
          kjopsomkostninger: kandidat.omkostninger,
          estimertVerdiNa: input.kjopesum,
          estimertVerdiEtterOppussing: verdiEtterGjettet ? null : input.verdiEtter,
          budsjettRamme: Math.round(kalkyle.oppussing),
          bilder: "[]",
        },
      });

      if (input.laan.belop > 0) {
        await tx.laan.create({
          data: {
            eiendomId: bolig.id,
            navn: "Boliglån",
            belop: input.laan.belop,
            rente: input.laan.rente,
            type: input.laan.type,
            lopetidAar: input.laan.lopetidAar,
            startDato: new Date(`${iDag}T00:00:00.000Z`),
          },
        });
      }

      const poster: Array<{ type: string; navn: string; belop: number; per: string; sikkerhet?: string }> = [
        { type: "kostnad", navn: "Felleskostnader", belop: kandidat.felleskostMnd ?? 0, per: "maned" },
        { type: "kostnad", navn: "Kommunale avgifter", belop: kandidat.kommunaleAvgAar ?? 0, per: "aar" },
        { type: "kostnad", navn: "Eiendomsskatt", belop: kandidat.eiendomsskattAar ?? 0, per: "aar" },
        { type: "kostnad", navn: "Forsikring", belop: kandidat.forsikringAar ?? 0, per: "aar" },
        { type: "kostnad", navn: "Annet", belop: kandidat.annetAar ?? 0, per: "aar" },
      ];
      if (valg.type === "leie" && !leieGjettet) {
        poster.push({ type: "inntekt", navn: "Leie", belop: input.leieMnd, per: "maned" });
        // Samme avsetning som kalkylen regnet med, så yielden ikke hopper når kandidaten blir eiendom.
        poster.push({
          type: "kostnad", navn: "Vedlikehold (avsetning)", per: "maned", sikkerhet: "forventet",
          belop: Math.round((input.leieMnd * input.vedlikeholdProsent) / 100),
        });
      }
      for (const post of poster.filter((p) => p.belop > 0)) {
        await tx.okonomipost.create({ data: { eiendomId: bolig.id, ...post } });
      }

      for (const post of gjeldendePoster(scenario)) {
        const delprosjekt = await tx.delprosjekt.create({
          data: { eiendomId: bolig.id, navn: post.navn, status: "planlagt" },
        });
        await tx.budsjettpost.create({
          data: {
            delprosjektId: delprosjekt.id,
            kategori: UKATEGORISERT,
            beskrivelse: post.navn,
            pris: post.enhetspris,
            antall: post.mengde,
          },
        });
        await synkroniserDelprosjektBudsjett(tx, delprosjekt.id);
      }

      await tx.kandidat.update({ where: { id: kandidatId }, data: { eiendomId: bolig.id } });
      return { eiendomId: bolig.id };
    },
    { timeout: 30_000, maxWait: 15_000 }
  );
}
