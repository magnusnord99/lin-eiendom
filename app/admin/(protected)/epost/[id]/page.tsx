import Link from "next/link";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { TriangleAlert } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { epostDomener } from "@/lib/innboks/adresse";
import { erMappe, hentPostkasser, hentTrad, MAPPENAVN, settUlest } from "@/lib/innboks/postkasse";
import Sidemeny from "../Sidemeny";
import OppdaterMeny from "../OppdaterMeny";
import EpostInnhold from "../EpostInnhold";
import TradHandlinger from "../TradHandlinger";
import VedleggListe from "../VedleggListe";
import { avsenderUbekreftet, fullTid, innloggetBrukerId, lesListe, storrelseTekst } from "../felles";

export const dynamic = "force-dynamic";

export default async function TradPage({ params }: { params: Promise<{ id: string }> }) {
  const brukerId = await innloggetBrukerId();
  if (brukerId == null) redirect("/admin/innlogging");

  const tradId = parseInt((await params).id, 10);
  if (!Number.isInteger(tradId)) notFound();

  const trad = await hentTrad(prisma, brukerId, tradId);
  if (!trad) notFound();

  // Å åpne samtalen regnes som å lese den.
  const varUlest = trad.ulest;
  if (varUlest) await settUlest(prisma, brukerId, trad.id, false);

  const postkasser = await hentPostkasser(prisma, brukerId);
  const mappe = erMappe(trad.mappe) ? trad.mappe : "innboks";
  const tilbake = `/admin/epost?postkasse=${trad.postkasseId}&mappe=${mappe}`;

  const h = await headers();
  const vert = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost";
  const protokoll = h.get("x-forwarded-proto") ?? (vert.startsWith("localhost") ? "http" : "https");
  const vedleggAdresse = `${protokoll}://${vert}/api/epost/vedlegg/`;

  return (
    <div>
      {varUlest && <OppdaterMeny />}
      <h1 className="text-2xl font-bold text-[var(--foreground)] mb-8">E-post</h1>
      <div className="grid grid-cols-1 md:grid-cols-[220px_minmax(0,1fr)] gap-6 items-start">
        <div className="hidden md:block">
          <Sidemeny postkasser={postkasser} domene={epostDomener()[0]} valgtPostkasse={trad.postkasseId} valgtMappe={mappe} />
        </div>

        <section className="min-w-0">
          <Link href={tilbake} className="text-sm text-[var(--primary-text)] hover:underline">
            ← {MAPPENAVN[mappe]}
          </Link>
          <h2 className="text-xl font-semibold text-[var(--foreground)] mt-2 mb-4 break-words">{trad.emne}</h2>
          <TradHandlinger tradId={trad.id} mappe={mappe} tilbake={tilbake} />

          <div className="space-y-4 mt-6">
            {trad.eposter.map((e, i) => {
              const til = lesListe(e.til);
              const kopi = lesListe(e.kopi);
              const vedlegg = e.vedlegg.filter((v) => !v.innebygd || !e.html);
              return (
                <details
                  key={e.id}
                  open={i === trad.eposter.length - 1}
                  className="group bg-[var(--card)] rounded-xl border border-[var(--border)]"
                >
                  <summary className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-5 py-4 cursor-pointer list-none [&::-webkit-details-marker]:hidden">
                    <span className="min-w-0">
                      <span className="font-semibold text-[var(--foreground)]">{e.fraNavn ?? e.fraAdresse}</span>
                      {e.fraNavn && <span className="text-sm text-[var(--muted)]"> &lt;{e.fraAdresse}&gt;</span>}
                    </span>
                    <span className="text-xs text-[var(--muted)] whitespace-nowrap">{fullTid(e.tidspunkt)}</span>
                  </summary>
                  <div className="px-5 pb-5">
                    <p className="text-xs text-[var(--muted)] mb-4 break-words">
                      Til: {til.length > 0 ? til.join(", ") : "(skjult mottaker)"}
                      {kopi.length > 0 && <> · Kopi: {kopi.join(", ")}</>}
                      {e.svarTil && e.svarTil.toLowerCase() !== e.fraAdresse && <> · Svar til: {e.svarTil}</>}
                    </p>
                    {avsenderUbekreftet(e.autentisering) && (
                      <p className="flex items-start gap-2 mb-4 px-3 py-2 rounded-md text-sm bg-amber-50 text-amber-900 border border-amber-200 dark:bg-amber-400/10 dark:text-amber-200 dark:border-amber-400/30">
                        <TriangleAlert className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" />
                        Avsenderen kunne ikke bekreftes. E-posten kan være sendt av noen andre enn den gir seg ut for.
                      </p>
                    )}
                    <EpostInnhold
                      html={e.html}
                      tekst={e.tekst}
                      vedleggAdresse={vedleggAdresse}
                      innebygde={e.vedlegg.filter((v) => v.innebygd && v.blobPathname).map((v) => ({ id: v.id, contentId: v.contentId }))}
                    />
                    {vedlegg.length > 0 && (
                      <VedleggListe
                        vedlegg={vedlegg.map((v) => ({
                          id: v.id,
                          filnavn: v.filnavn,
                          storrelse: storrelseTekst(v.storrelse),
                          lagret: v.blobPathname != null,
                        }))}
                      />
                    )}
                  </div>
                </details>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
