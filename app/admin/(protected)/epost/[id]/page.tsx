import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { erMappe, hentNaboer, hentTrad, settUlest } from "@/lib/innboks/postkasse";
import { lagUtdrag } from "@/lib/innboks/tekst";
import { foreslaaBolig, hentBoligvalg, hentLagringer, type Lagring } from "@/lib/innboks/tilDokumenter";
import type { Boligvalg } from "../TilDokumenter";
import OppdaterMeny from "../OppdaterMeny";
import Lesehandlinger from "../Lesehandlinger";
import Eldre from "../Eldre";
import Melding, { type VistMelding } from "../Melding";
import Meldingsliste from "../Meldingsliste";
import Oppfrisk from "../Oppfrisk";
import Postkassemeny from "../Postkassemeny";
import Postvisning from "../Postvisning";
import { hentPostvisning } from "../data";
import { avatarfarge, avsenderUbekreftet, fullTid, initialer, innloggetBrukerId, kortTid, lesListe, storrelseTekst } from "../felles";

export const dynamic = "force-dynamic";

export default async function TradPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ sok?: string; antall?: string }>;
}) {
  const brukerId = await innloggetBrukerId();
  if (brukerId == null) redirect("/admin/innlogging");

  const tradId = parseInt((await params).id, 10);
  if (!Number.isInteger(tradId)) notFound();

  const trad = await hentTrad(prisma, brukerId, tradId);
  if (!trad) notFound();

  // Å åpne samtalen regnes som å lese den. Gjøres før listen hentes, så prikken forsvinner.
  const varUlest = trad.ulest;
  if (varUlest) await settUlest(prisma, brukerId, trad.id, false);

  const mappe = erMappe(trad.mappe) ? trad.mappe : "innboks";
  const valg = await searchParams;
  const [v, naboer] = await Promise.all([
    hentPostvisning(brukerId, { postkasse: trad.postkasseId, mappe, sok: valg.sok, antall: valg.antall }),
    hentNaboer(prisma, brukerId, trad),
  ]);

  const tilbake = `/admin/epost?postkasse=${trad.postkasseId}&mappe=${mappe}${valg.sok ? `&sok=${encodeURIComponent(valg.sok)}` : ""}`;
  const lenke = (id: number | null) => (id == null ? null : `/admin/epost/${id}${v.tillegg}`);

  const h = await headers();
  const vert = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost";
  const protokoll = h.get("x-forwarded-proto") ?? (vert.startsWith("localhost") ? "http" : "https");
  const vedleggAdresse = `${protokoll}://${vert}/api/epost/vedlegg/`;

  // Vedlegg kan legges i en boligs dokumenter. Boligen som er nevnt i e-posten foreslås.
  const arkiverbare = trad.eposter.flatMap((e) => e.vedlegg.filter((x) => !x.innebygd).map((x) => x.id));
  const [boliger, lagringer]: [Boligvalg[], Record<number, Lagring[]>] =
    arkiverbare.length > 0 ? await Promise.all([hentBoligvalg(prisma), hentLagringer(prisma, arkiverbare)]) : [[], {}];
  const sistLagret = Object.values(lagringer).flat().at(-1)?.eiendomId ?? null;
  const tekstForForslag = [trad.emne, ...trad.eposter.map((e) => `${e.emne} ${(e.tekst ?? "").slice(0, 5000)}`)].join("\n");
  const arkiv = arkiverbare.length > 0 ? { boliger, foreslatt: sistLagret ?? foreslaaBolig(boliger, tekstForForslag) } : null;

  const naa = new Date();
  const meldinger: VistMelding[] = trad.eposter.map((e) => {
    const navn = e.fraNavn ?? e.fraAdresse;
    return {
      id: e.id,
      fraNavn: e.fraNavn,
      fraAdresse: e.fraAdresse,
      initialer: initialer(navn),
      farge: avatarfarge(e.fraAdresse),
      til: lesListe(e.til),
      kopi: lesListe(e.kopi),
      svarTil: e.svarTil,
      tid: fullTid(e.tidspunkt),
      kortTid: kortTid(e.tidspunkt, naa),
      utdrag: lagUtdrag(e.tekst, e.html, 160),
      html: e.html,
      tekst: e.tekst,
      ubekreftet: avsenderUbekreftet(e.autentisering),
      innebygde: e.vedlegg.filter((x) => x.innebygd && x.blobPathname).map((x) => ({ id: x.id, contentId: x.contentId })),
      vedlegg: e.vedlegg
        .filter((x) => !x.innebygd || !e.html)
        .map((x) => ({
          id: x.id, filnavn: x.filnavn, mimeType: x.mimeType, storrelse: storrelseTekst(x.storrelse), lagret: x.blobPathname != null,
          kanArkiveres: !x.innebygd, lagringer: lagringer[x.id] ?? [],
        })),
    };
  });

  // Svarknappene gjelder den siste e-posten fra noen andre, eller den siste om vi skrev alle.
  const siste = [...trad.eposter].reverse().find((e) => e.retning === "inn") ?? trad.eposter[trad.eposter.length - 1];
  const sisteMottakere = siste ? lesListe(siste.til).length + lesListe(siste.kopi).length : 0;

  return (
    <>
      {varUlest && <OppdaterMeny />}
      <Oppfrisk />
      <Postvisning
        rute="les"
        meny={<Postkassemeny postkasser={v.postkasser} domene={v.domene} valgtPostkasse={v.postkasse.id} valgtMappe={valg.sok ? null : mappe} />}
        liste={
          <Meldingsliste
            postkasse={v.postkasse}
            mappe={v.mappe}
            sok={v.sok}
            trader={v.liste}
            totalt={v.totalt}
            flere={v.flere}
            valgtTradId={trad.id}
            ulest={v.ulest}
            tillegg={v.tillegg}
          />
        }
        leser={
          <div className="pb-20 md:pb-16">
            <Lesehandlinger
              tradId={trad.id}
              mappe={mappe}
              postkasseId={trad.postkasseId}
              svarPaa={siste?.id ?? 0}
              svarAlle={sisteMottakere > 1}
              tilbake={tilbake}
              nyere={lenke(naboer.nyere)}
              eldre={lenke(naboer.eldre)}
            />
            <h1 className="px-4 md:px-6 pt-4 pb-3 text-[1.375rem] md:text-2xl leading-snug font-bold text-[var(--foreground)] break-words">
              {trad.emne}
              {trad.eposter.length > 1 && <span className="ml-2 text-base font-normal text-[var(--muted)]">{trad.eposter.length}</span>}
            </h1>
            <div className="border-t border-[var(--border)]">
              {(() => {
                // Den siste er åpen. I lange samtaler samles de midterste i én rad.
                const vis = (m: VistMelding, i: number) => (
                  <Melding key={m.id} m={m} apenFraStart={i === meldinger.length - 1 || (varUlest && i >= meldinger.length - 2)} vedleggAdresse={vedleggAdresse} arkiv={arkiv} />
                );
                if (meldinger.length <= 4) return meldinger.map(vis);
                const midt = meldinger.slice(1, -2);
                return (
                  <>
                    {vis(meldinger[0], 0)}
                    <Eldre antall={midt.length}>{midt.map((m, i) => vis(m, i + 1))}</Eldre>
                    {meldinger.slice(-2).map((m, i) => vis(m, meldinger.length - 2 + i))}
                  </>
                );
              })()}
            </div>
          </div>
        }
      />
    </>
  );
}
