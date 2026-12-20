import { notFound } from "next/navigation";
import Link from "next/link";
import EiendomFaner from "@/components/admin/EiendomFaner";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { hentTimerForEiendom } from "@/lib/timeregistrering";
import { hentUtgifterForEiendom } from "@/lib/utgift";
import { hentKategoriforslag } from "@/lib/budsjett";
import TimeregistreringPanel from "./TimeregistreringPanel";
import UtgiftPanel from "./UtgiftPanel";

export const dynamic = "force-dynamic";

export default async function DelprosjekterPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const eiendomId = parseInt(id);

  const eiendom = await prisma.bolig.findUnique({
    where: { id: eiendomId },
    include: { delprosjekter: { orderBy: { id: "asc" } } },
  });

  if (!eiendom) notFound();

  const session = await getServerSession(authOptions);
  const naavarendeBrukerId = Number(session?.user?.id);
  const timerRader = await hentTimerForEiendom(prisma, eiendomId);
  const timer = timerRader.map((t) => ({
    id: t.id,
    dato: t.dato.toISOString().slice(0, 10),
    antallTimer: t.antallTimer,
    beskrivelse: t.beskrivelse,
    delprosjektId: t.delprosjektId,
    delprosjektNavn: t.delprosjektNavn,
    brukerId: t.brukerId,
    brukerNavn: t.brukerNavn,
  }));

  const eiere = await prisma.adminUser.findMany({
    where: { rolle: "eier" },
    select: { id: true, navn: true },
    orderBy: { navn: "asc" },
  });
  const utgiftRader = await hentUtgifterForEiendom(prisma, eiendomId);
  const utgifter = utgiftRader.map((u) => ({
    id: u.id,
    dato: u.dato.toISOString().slice(0, 10),
    kategori: u.kategori,
    beskrivelse: u.beskrivelse,
    leverandor: u.leverandor,
    belop: u.belop,
    harKvittering: u.harKvittering,
    delprosjektId: u.delprosjektId,
    delprosjektNavn: u.delprosjektNavn,
    betaltAvBrukerId: u.betaltAvBrukerId,
    betaltAvNavn: u.betaltAvNavn,
  }));
  const kategoriforslag = await hentKategoriforslag(prisma, eiendomId);

  return (
    <div>
      <EiendomFaner eiendomId={eiendomId} tittel={eiendom.tittel} aktiv="delprosjekter" />

      {eiendom.delprosjekter.length === 0 && (
        <div className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-6 mb-8">
          <p className="text-sm text-[var(--muted)]">
            Ingen delprosjekter ennå.{" "}
            <Link href={`/admin/boliger/${eiendomId}/budsjett`} className="text-[var(--primary-text)] hover:underline">
              Opprett delprosjekter under Budsjett
            </Link>{" "}
            for å kunne føre timer og fordele utgifter.
          </p>
        </div>
      )}

      <div className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-4 sm:p-6">
        <h2 className="font-semibold text-[var(--foreground)] mb-5">Utgifter</h2>
        <UtgiftPanel
          eiendomId={eiendomId}
          delprosjekter={eiendom.delprosjekter.map((d) => ({ id: d.id, navn: d.navn }))}
          eiere={eiere.map((e) => ({ id: e.id, navn: e.navn }))}
          utgifter={utgifter}
          kategoriforslag={kategoriforslag}
        />
      </div>

      <div className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-4 sm:p-6 mt-8">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <h2 className="font-semibold text-[var(--foreground)]">Timeregistrering</h2>
          <Link href={`/admin/timer?hus=${eiendomId}`} className="text-sm text-[var(--primary-text)] hover:underline">
            Før timer raskt →
          </Link>
        </div>
        <TimeregistreringPanel
          eiendomId={eiendomId}
          delprosjekter={eiendom.delprosjekter.map((d) => ({ id: d.id, navn: d.navn }))}
          timer={timer}
          naavarendeBrukerId={naavarendeBrukerId}
        />
      </div>

    </div>
  );
}
