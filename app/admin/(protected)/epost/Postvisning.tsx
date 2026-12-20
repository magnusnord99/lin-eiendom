import Rullepane from "./Rullepane";

// Rammen rundt e-posten, som i Mail: postkasser, liste og lesevisning side om side
// på store skjermer. På telefon vises én av dem om gangen, og hvilken bestemmes
// av siden: oversikten over postkasser, listen eller e-posten som er åpen.

export type Rute = "mapper" | "liste" | "les";

export default function Postvisning({
  rute,
  meny,
  liste,
  leser,
}: {
  rute: Rute;
  meny: React.ReactNode;
  liste: React.ReactNode;
  leser: React.ReactNode;
}) {
  // Nettbrett: to kolonner (liste og lesevisning, eller postkasser og lesevisning).
  const menyKlasse = rute === "mapper" ? "block" : "hidden lg:block";
  const listeKlasse = rute === "liste" ? "block" : "hidden md:block";
  const leserKlasse = rute === "les" ? "block" : rute === "mapper" ? "hidden lg:block" : "hidden md:block";

  return (
    <div
      data-epost
      className="-mx-4 sm:-mx-6 -mt-5 sm:-mt-8 md:mx-0 md:mt-0 md:mb-[-4.5rem] md:h-[calc(100dvh-7rem)] md:min-h-[32rem] md:grid md:grid-cols-[minmax(17rem,22rem)_minmax(0,1fr)] lg:grid-cols-[14rem_minmax(18rem,24rem)_minmax(0,1fr)] md:rounded-xl md:border md:border-[var(--border)] md:overflow-hidden md:bg-[var(--card)] md:shadow-sm"
    >
      <div className={`${menyKlasse} md:overflow-y-auto md:border-r md:border-[var(--border)] md:bg-[var(--surface)]`}>{meny}</div>
      <Rullepane className={`${listeKlasse} md:overflow-y-auto md:border-r md:border-[var(--border)] min-w-0`}>{liste}</Rullepane>
      <div className={`${leserKlasse} md:overflow-y-auto min-w-0 bg-[var(--card)]`}>{leser}</div>
    </div>
  );
}

// Lesevisningen når ingen e-post er valgt (bare synlig på store skjermer).
export function IngenValgt({ tekst = "Ingen e-post er valgt" }: { tekst?: string }) {
  return (
    <div className="h-full min-h-[20rem] flex items-center justify-center p-8">
      <p className="text-lg text-[var(--muted)]">{tekst}</p>
    </div>
  );
}
