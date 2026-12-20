import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { hentBudsjettForEiendom } from "@/lib/budsjett";
import { formatHeleKr, formatKr } from "@/lib/penger";
import EiendomFaner from "@/components/admin/EiendomFaner";
import NyttDelprosjektSkjema from "../delprosjekter/NyttDelprosjektSkjema";
import BudsjettPanel from "./BudsjettPanel";

export const dynamic = "force-dynamic";

export default async function BudsjettPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const eiendomId = parseInt(id);

  const eiendom = await prisma.bolig.findUnique({ where: { id: eiendomId }, select: { tittel: true, budsjettRamme: true } });
  if (!eiendom) notFound();

  const budsjett = await hentBudsjettForEiendom(prisma, eiendomId);
  const ramme = eiendom.budsjettRamme;

  return (
    <div>
      <EiendomFaner eiendomId={eiendomId} tittel={eiendom.tittel} aktiv="budsjett" />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        {[
          { label: "Planlagte kostnader", verdi: formatHeleKr(budsjett.totalBudsjett) },
          { label: "Kostnadsramme", verdi: ramme != null ? formatHeleKr(ramme) : "Ikke satt" },
          {
            label: ramme != null && ramme - budsjett.totalBudsjett < 0 ? "Over rammen" : "Ledig i rammen",
            verdi: ramme != null ? formatHeleKr(Math.abs(ramme - budsjett.totalBudsjett)) : "–",
          },
          { label: "Brukt så langt", verdi: formatKr(budsjett.totalFaktisk) },
        ].map((tall) => (
          <div key={tall.label} className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-5">
            <p className="text-xs text-[var(--muted)] mb-1">{tall.label}</p>
            <p className="text-xl font-bold text-[var(--foreground)] tabular-nums">{tall.verdi}</p>
          </div>
        ))}
      </div>

      <BudsjettPanel eiendomId={eiendomId} delprosjekter={budsjett.delprosjekter} />

      {budsjett.faktiskUtenDelprosjekt > 0 && (
        <p className="text-sm text-[var(--muted)] mt-4">
          I tillegg er {formatKr(budsjett.faktiskUtenDelprosjekt)} ført direkte på eiendommen, uten delprosjekt.
        </p>
      )}

      <div className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-6 mt-8">
        <h2 className="font-semibold text-[var(--foreground)] mb-5">Nytt delprosjekt</h2>
        <NyttDelprosjektSkjema eiendomId={eiendomId} />
      </div>
    </div>
  );
}
