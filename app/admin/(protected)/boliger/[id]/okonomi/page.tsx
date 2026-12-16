import Link from "next/link";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { hentKalkyleStandard } from "@/lib/innstilling";
import { hentOkonomi, nokkeltallFor, beregnLaan, beregnPrognose, forstePlussManed, harKommendePoster } from "@/lib/okonomi";
import { formatHeleKr } from "@/lib/penger";
import EiendomFaner from "@/components/admin/EiendomFaner";
import PrognoseTabell, { manedLabel } from "@/components/admin/PrognoseTabell";
import { hentForutsetninger, beregnSalg, tilPrognoseEiendom } from "@/lib/langtidsprognose";
import { EiendomPrognoseSkjema } from "@/components/admin/PrognoseSkjema";
import OkonomiPanel from "./OkonomiPanel";

export const dynamic = "force-dynamic";

const pst = (verdi: number | null) => (verdi == null ? "–" : `${verdi.toLocaleString("nb-NO", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`);

export default async function OkonomiPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const eiendomId = parseInt(id);
  const [eiendom] = Number.isInteger(eiendomId) ? await hentOkonomi(prisma, eiendomId) : [];
  if (!eiendom) notFound();

  const standard = await hentForutsetninger(prisma);
  const iDag = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Oslo" }).format(new Date());
  const tall = nokkeltallFor(eiendom, iDag);
  const scenarier = [1, 2, 3].map((tillegg) => ({ tillegg, tall: nokkeltallFor(eiendom, iDag, tillegg) }));
  const kr = (verdi: number) => formatHeleKr(Math.round(verdi));

  // «Når alt er i gang»: de samme tallene med løpende poster som ikke har startet ennå.
  const kommende = harKommendePoster(eiendom, iDag) ? nokkeltallFor(eiendom, iDag, 0, true) : null;
  // Planlagt salg: netto etter innfridd lån kommer inn i salgsmåneden, og etter den er boligen ute.
  const prognoseEiendom = tilPrognoseEiendom(eiendom, iDag, (await hentKalkyleStandard(prisma)).salgskostnadProsent);
  const salg = prognoseEiendom ? beregnSalg(prognoseEiendom, standard, iDag) : null;
  const prognose = beregnPrognose({ laan: eiendom.laan, poster: eiendom.poster, iDag, salg });
  const harPrognose = eiendom.laan.length > 0 || eiendom.poster.length > 0;
  const pluss = forstePlussManed(prognose);
  const tjentInnAar = salg == null && (kommende ?? tall).kontantstrom > 0 && tall.egenkapital > 0 ? tall.egenkapital / ((kommende ?? tall).kontantstrom * 12) : null;
  const kommendeKort = kommende
    ? [
        { label: "Kontantstrøm per måned", verdi: kr(kommende.kontantstrom), negativ: kommende.kontantstrom < 0, hjelp: `Inntekter ${kr(kommende.inntekt)} · drift ${kr(kommende.drift)}` },
        { label: "Netto yield", verdi: pst(kommende.nettoYield), hjelp: `Brutto ${pst(kommende.bruttoYield)}` },
        { label: "Avkastning på egenkapital", verdi: pst(kommende.egenkapitalavkastning), hjelp: `Egenkapital ${kr(kommende.egenkapital)}` },
      ]
    : [];

  const kort = [
    { label: "Kontantstrøm per måned", verdi: kr(tall.kontantstrom), negativ: tall.kontantstrom < 0, hjelp: "Etter drift, renter og avdrag" },
    { label: "Lånekostnad per måned", verdi: kr(tall.laanekostnad), hjelp: `Renter ${kr(tall.renter)} · avdrag ${kr(tall.avdrag)}` },
    { label: "Netto yield", verdi: pst(tall.nettoYield), hjelp: `Brutto ${pst(tall.bruttoYield)}` },
    { label: "Avkastning på egenkapital", verdi: pst(tall.egenkapitalavkastning), hjelp: `Egenkapital ${kr(tall.egenkapital)}` },
    { label: "Restgjeld", verdi: kr(tall.restgjeld), hjelp: `Belåningsgrad ${pst(tall.belaaningsgrad)}` },
    { label: "Totalkostnad", verdi: kr(tall.totalkostnad), hjelp: `Kjøpesum ${eiendom.kjopesum != null ? kr(eiendom.kjopesum) : "mangler"} + omkostninger ${eiendom.kjopsomkostninger != null ? kr(eiendom.kjopsomkostninger) : "mangler"} + utgifter ${kr(eiendom.sumUtgifter)}` },
  ];

  const linjer: Array<{ tekst: string; belop: number; sum?: boolean }> = [
    { tekst: "Inntekter", belop: tall.inntekt },
    { tekst: "Driftskostnader", belop: -tall.drift },
    { tekst: "Renter", belop: -tall.renter },
    { tekst: "Termingebyr", belop: -tall.gebyr },
    { tekst: "Resultat før avdrag", belop: tall.resultatForAvdrag, sum: true },
    { tekst: "Avdrag", belop: -tall.avdrag },
    { tekst: "Kontantstrøm", belop: tall.kontantstrom, sum: true },
  ];

  return (
    <div>
      <EiendomFaner eiendomId={eiendomId} tittel={eiendom.tittel} aktiv="okonomi">
        <Link href="/admin/okonomi" className="text-sm text-[var(--primary-text)] hover:underline">
          Økonomi for alle boliger →
        </Link>
      </EiendomFaner>

      <div className="grid grid-cols-2 lg:grid-cols-3 gap-4 mb-8">
        {kort.map((k) => (
          <div key={k.label} className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-5">
            <p className="text-xs text-[var(--muted)] mb-1">{k.label}</p>
            <p className={`text-xl font-bold tabular-nums ${k.negativ ? "text-red-600 dark:text-red-400" : "text-[var(--foreground)]"}`}>{k.verdi}</p>
            <p className="text-xs text-[var(--muted)] mt-1">{k.hjelp}</p>
          </div>
        ))}
      </div>

      {salg && (
        <section className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-6 mb-8">
          <h2 className="font-semibold text-[var(--foreground)]">Planlagt salg {salg.dato.split("-").reverse().join(".")}</h2>
          <p className="text-sm text-[var(--foreground)] mt-2 tabular-nums">
            Salgssum {kr(salg.salgssum)}
            {salg.kostnad > 0 && <> − salgskostnader {kr(salg.kostnad)}</>} − innfridd lån {kr(salg.innfridd)} = <span className="font-semibold">{kr(salg.netto)}</span> netto.
          </p>
          <p className="text-sm text-[var(--muted)] mt-1">
            Tallene over viser boligen slik den løper i dag. Prognosene regner med salget: nettoen kommer inn i salgsmåneden, og etter den er det verken leie, kostnader eller lån.
            Skatt på gevinsten er ikke trukket fra; legg den inn som engangskostnad hvis den skal med. Endre salget nederst på siden.
          </p>
        </section>
      )}

      {kommende && (
        <section className="mb-8">
          <h2 className="font-semibold text-[var(--foreground)]">Når alt er i gang</h2>
          <p className="text-sm text-[var(--muted)] mt-1 mb-4">Tallene over gjelder i dag. Disse regner også med inntekter og kostnader som starter senere, med dagens lånekostnad.</p>
          <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
            {kommendeKort.map((k) => (
              <div key={k.label} className="bg-[var(--card)] rounded-xl border border-dashed border-[var(--border)] p-5">
                <p className="text-xs text-[var(--muted)] mb-1">{k.label}</p>
                <p className={`text-xl font-bold tabular-nums ${k.negativ ? "text-red-600 dark:text-red-400" : "text-[var(--foreground)]"}`}>{k.verdi}</p>
                <p className="text-xs text-[var(--muted)] mt-1">{k.hjelp}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      <div className="grid lg:grid-cols-2 gap-8 mb-8">
        <section className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-6">
          <h2 className="font-semibold text-[var(--foreground)] mb-4">Kontantstrøm per måned i dag</h2>
          <table className="w-full text-sm">
            <tbody>
              {linjer.map((linje) => (
                <tr key={linje.tekst} className={linje.sum ? "border-t border-[var(--border)] font-semibold" : ""}>
                  <td className="py-1.5 text-[var(--foreground)]">{linje.tekst}</td>
                  <td className={`py-1.5 text-right tabular-nums ${linje.belop < 0 && linje.sum ? "text-red-600 dark:text-red-400" : "text-[var(--foreground)]"}`}>{kr(linje.belop)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-xs text-[var(--muted)] mt-4">Per år: kontantstrøm {kr(tall.kontantstrom * 12)}, resultat før avdrag {kr(tall.resultatForAvdrag * 12)}.</p>
        </section>

        <section className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-6">
          <h2 className="font-semibold text-[var(--foreground)] mb-4">Hvis renten øker</h2>
          {eiendom.laan.length === 0 ? (
            <p className="text-sm text-[var(--muted)]">Legg inn et lån for å se hva en renteøkning koster.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-[var(--muted)]">
                  <th className="py-1.5 font-medium">Rente</th>
                  <th className="py-1.5 font-medium text-right">Lånekostnad / mnd</th>
                  <th className="py-1.5 font-medium text-right">Kontantstrøm / mnd</th>
                </tr>
              </thead>
              <tbody>
                {[{ tillegg: 0, tall }, ...scenarier].map((s) => (
                  <tr key={s.tillegg} className="border-t border-[var(--border)]">
                    <td className="py-1.5 text-[var(--foreground)]">{s.tillegg === 0 ? "Som i dag" : `+${s.tillegg} prosentpoeng`}</td>
                    <td className="py-1.5 text-right tabular-nums">{kr(s.tall.laanekostnad)}</td>
                    <td className={`py-1.5 text-right tabular-nums ${s.tall.kontantstrom < 0 ? "text-red-600 dark:text-red-400 font-semibold" : ""}`}>{kr(s.tall.kontantstrom)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>

      <section className="bg-[var(--card)] rounded-xl border border-[var(--border)] mb-8 overflow-hidden">
        <div className="p-6 pb-4">
          <h2 className="font-semibold text-[var(--foreground)]">Prognose 24 måneder</h2>
          {harPrognose ? (
            <p className="text-sm text-[var(--muted)] mt-1">
              {pluss == null
                ? "Ingen måned med positiv kontantstrøm i perioden."
                : pluss === prognose[0].maned
                  ? "Kontantstrømmen er positiv allerede denne måneden."
                  : `Første måned med positiv kontantstrøm: ${manedLabel(pluss)}.`}
              {tjentInnAar != null &&
                ` Egenkapitalen på ${kr(tall.egenkapital)} er tjent inn etter ca. ${tjentInnAar.toLocaleString("nb-NO", { maximumFractionDigits: 1 })} år med kontantstrømmen ${kommende ? "når alt er i gang" : "i dag"}.`}
            </p>
          ) : (
            <p className="text-sm text-[var(--muted)] mt-1">Legg inn lån, inntekter eller kostnader under for å se kontantstrømmen fremover.</p>
          )}
        </div>
        {harPrognose && <PrognoseTabell maneder={prognose} />}
      </section>

      <OkonomiPanel
        eiendomId={eiendomId}
        iDag={iDag}
        laan={eiendom.laan.map((l) => ({ ...l, status: beregnLaan(l, iDag) }))}
        poster={eiendom.poster}
      />

      <section className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-6 space-y-5 mt-8">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <div>
            <h2 className="font-semibold text-[var(--foreground)]">Langtidsprognose</h2>
            <p className="text-sm text-[var(--muted)] mt-1">Egne forutsetninger for denne boligen. Tomme felt bruker selskapets standard. Et planlagt salg innfrir lånene og tar boligen ut av prognosen.</p>
          </div>
          <Link href={`/admin/okonomi/prognose?bare=${eiendomId}`} className="text-sm text-[var(--primary-text)] hover:underline">Se bare denne boligen →</Link>
        </div>
        <EiendomPrognoseSkjema
          eiendomId={eiendomId}
          standard={standard}
          initial={{
            prisvekst: eiendom.prisvekstProsent, leievekst: eiendom.leievekstProsent, kostnadsvekst: eiendom.kostnadsvekstProsent,
            planlagtSalgDato: eiendom.planlagtSalgDato, planlagtSalgssum: eiendom.planlagtSalgssum,
          }}
        />
      </section>

      <p className="text-xs text-[var(--muted)] mt-8 max-w-3xl">
        Tallene er beregnet ut fra lånevilkårene og de inntektene og kostnadene som er lagt inn her, ikke fra faktiske betalinger.
        I prognosen teller en løpende post med hele beløpet fra måneden den starter, årsbeløp fordeles på tolv måneder, og akkumulert er summen fra og med denne måneden.
        Yield regnes av totalkostnaden (kjøpesum pluss registrerte utgifter). Belåningsgrad regnes av estimert verdi nå, eller av totalkostnaden når verdien ikke er satt under Detaljer.
      </p>
    </div>
  );
}
