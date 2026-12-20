import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import Link from "next/link";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { hentTimeforingGrunnlag } from "@/lib/timeregistrering";
import { hentAktivStempling } from "@/lib/stempling";
import TimeforingSkjema from "./TimeforingSkjema";

export const dynamic = "force-dynamic";

function forste(verdi: string | string[] | undefined): string | undefined {
  return Array.isArray(verdi) ? verdi[0] : verdi;
}

// Rask timeføring: hus og prosjekt er forhåndsvalgt fra forrige føring. Timene kan
// føres etterpå eller mens man jobber, ved å klokke inn og ut.
export default async function ForTimerPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) redirect("/admin/innlogging");
  const sok = await searchParams;

  // Timer er lagret på UTC-midnatt; "i dag" er Oslo-datoen på samme form.
  const iDagIso = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Oslo" }).format(new Date());
  const brukerId = Number(session.user.id);
  const [grunnlag, aktiv] = await Promise.all([
    hentTimeforingGrunnlag(prisma, brukerId, new Date(`${iDagIso}T00:00:00.000Z`)),
    hentAktivStempling(prisma, brukerId),
  ]);

  return (
    <div className="max-w-xl mx-auto lg:max-w-none">
      <h1 className="text-2xl font-bold text-[var(--foreground)] mb-6">Før timer</h1>
      {grunnlag.eiendommer.length === 0 ? (
        <p className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-6 text-sm text-[var(--muted)]">
          Ingen hus har prosjekter ennå.{" "}
          <Link href="/admin/boliger" className="text-[var(--primary-text)] hover:underline">
            Opprett delprosjekter under Budsjett på et hus
          </Link>{" "}
          for å kunne føre timer.
        </p>
      ) : (
        <TimeforingSkjema grunnlag={grunnlag} iDag={iDagIso} startHus={forste(sok.hus)} aktiv={aktiv} />
      )}
    </div>
  );
}
