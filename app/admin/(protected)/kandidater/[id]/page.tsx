import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { hentKandidat, lesBilder, manglendeKostnadsfelt, KOSTNADSFELT_NAVN } from "@/lib/kandidat/kandidat";
import { hentDisponibelt, hentKalkyleStandard } from "@/lib/innstilling";
import { beregnPrognose, hentOkonomi, summerPrognoser, planlagtSalgFor } from "@/lib/okonomi";
import { beregnTidslinje, leggPaaSelskapet, leggTilManeder, manederMellom } from "@/lib/kandidat/tidslinje";
import { hentPakker } from "@/lib/oppussingspakke";
import KandidatPanel, { KandidatNotat, SlettKandidat } from "./KandidatPanel";
import ScenarioTabell from "./ScenarioTabell";
import ScenarioResultat from "./ScenarioResultat";
import SelskapPanel from "./SelskapPanel";

// Hvor langt frem økonomien regnes. Panelet lar brukeren velge en kortere periode.
const MANEDER = 120;
// Perioden resultatkortene oppsummerer.
const KORT_MANEDER = 36;

export const dynamic = "force-dynamic";

export default async function KandidatPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const kandidatId = Number(id);
  if (!Number.isInteger(kandidatId)) notFound();

  const [data, pakker, standard, okonomi, disponibelt] = await Promise.all([
    hentKandidat(prisma, kandidatId),
    hentPakker(prisma, { kunAktive: true }),
    hentKalkyleStandard(prisma),
    hentOkonomi(prisma),
    hentDisponibelt(prisma),
  ]);
  if (!data) notFound();
  const { kandidat, feltkilder, grunnlag, scenarier } = data;
  const eiendomFinnes =
    kandidat.eiendomId != null && (await prisma.bolig.findUnique({ where: { id: kandidat.eiendomId }, select: { id: true } })) != null;

  // Kjøpet legges til valgt måned, eller neste måned. En måned som har passert, flyttes til nå.
  const iDag = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Oslo" }).format(new Date());
  const forste = iDag.slice(0, 7);
  const onsket = kandidat.planlagtKjop ? kandidat.planlagtKjop.toISOString().slice(0, 7) : leggTilManeder(forste, 1);
  const kjopsmaned = onsket < forste ? forste : onsket;
  const forskyvning = manederMellom(forste, kjopsmaned);

  const tidslinjer = (maneder: number) =>
    scenarier.map((scenario) => ({
      scenario,
      tidslinje: beregnTidslinje({
        kalkyle: scenario.input, strategi: scenario.strategi, start: kjopsmaned, maneder: Math.max(1, maneder - forskyvning),
      }),
    }));
  const medTidslinje = tidslinjer(MANEDER);
  const kortTidslinje = tidslinjer(KORT_MANEDER);

  // Selskapet uten kjøpet: samme prognose som på Økonomi-siden, bare lenger.
  const selskapPrognose = summerPrognoser(
    okonomi.map((e) => ({ tittel: e.tittel, maneder: beregnPrognose({ laan: e.laan, poster: e.poster, iDag, maneder: MANEDER, salg: planlagtSalgFor(e, standard.salgskostnadProsent) }) })),
  );
  const selskap = Array.from({ length: MANEDER }, (_, i) => ({
    maned: leggTilManeder(forste, i),
    kontantstrom: selskapPrognose[i]?.kontantstrom ?? 0,
  }));
  const selskapScenarier = medTidslinje.map(({ scenario, tidslinje }) => ({
    id: scenario.id,
    navn: scenario.navn,
    strategi: scenario.strategi,
    rader: leggPaaSelskapet({ forste, selskap, scenario: tidslinje.maneder, disponibelt: disponibelt ?? 0 }),
    prosjekt: tidslinje.maneder,
    verdiEtter: scenario.verdiEtter,
    verdiEtterGjettet: scenario.verdiEtterGjettet,
  }));

  return (
    <div className="space-y-6">
      <Link href="/admin/kandidater" className="text-sm text-[var(--primary-text)] hover:underline">
        ← Alle kandidater
      </Link>

      <KandidatPanel kandidat={kandidat} feltkilder={feltkilder} standard={standard} grunnlag={grunnlag} bilder={lesBilder(kandidat)} scenarier={scenarier} eiendomFinnes={eiendomFinnes}
        resultat={<ScenarioResultat scenarier={kortTidslinje} />} />

      <ScenarioTabell kandidatId={kandidat.id} braI={kandidat.braI} harFellesgjeld={(kandidat.fellesgjeld ?? 0) > 0}
        mangler={manglendeKostnadsfelt(kandidat).map((felt) => KOSTNADSFELT_NAVN[felt])} scenarier={scenarier} pakker={pakker} />

      {eiendomFinnes ? (
        <p className="text-sm text-[var(--muted)] bg-[var(--card)] rounded-xl border border-[var(--border)] p-5">
          Kandidaten er gjort om til eiendom og ligger allerede i selskapets økonomi. Se{" "}
          <Link href="/admin/okonomi" className="text-[var(--primary-text)] hover:underline">Økonomi</Link>.
        </p>
      ) : (
        <SelskapPanel kandidatId={kandidat.id} scenarier={selskapScenarier} kjopsmaned={kjopsmaned}
          kjopsmanedValgt={kandidat.planlagtKjop != null} forste={forste} disponibelt={disponibelt} />
      )}

      <KandidatNotat id={kandidat.id} notat={kandidat.notat} />

      <p className="text-xs text-[var(--muted)] max-w-3xl">
        Standardverdiene (rente, belåningsgrad, løpetid, leie per m², salgskostnader, skatt, ledighet og vedlikehold)
        endres under{" "}
        <Link href="/admin/innstillinger" className="text-[var(--primary-text)] hover:underline">Innstillinger</Link>, sammen med
        priskatalogen for oppussingspakkene. Kontantstrøm er etter renter og avdrag; yield regnes av totalinvesteringen.
      </p>

      <SlettKandidat id={kandidat.id} adresse={kandidat.adresse} />
    </div>
  );
}
