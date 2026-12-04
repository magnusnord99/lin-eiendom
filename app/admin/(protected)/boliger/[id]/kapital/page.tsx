import { notFound } from "next/navigation";
import EiendomFaner from "@/components/admin/EiendomFaner";
import { prisma } from "@/lib/prisma";
import { hentInnskuddForEiendom, beregnEierandeler, beregnDriftskonto } from "@/lib/kapitalinnskudd";
import { formatKr } from "@/lib/penger";
import KapitalPanel from "./KapitalPanel";

export const dynamic = "force-dynamic";

export default async function KapitalPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const eiendomId = parseInt(id);

  const eiendom = await prisma.bolig.findUnique({ where: { id: eiendomId } });

  if (!eiendom) notFound();

  const eiere = await prisma.adminUser.findMany({ where: { rolle: "eier" }, orderBy: { navn: "asc" } });
  const innskuddRader = await hentInnskuddForEiendom(prisma, eiendomId);
  const innskudd = innskuddRader.map((rad) => ({
    id: rad.id,
    dato: rad.dato.toISOString().slice(0, 10),
    belop: rad.belop,
    beskrivelse: rad.beskrivelse,
    brukerId: rad.brukerId,
    brukerNavn: rad.brukerNavn,
  }));
  const eierandeler = await beregnEierandeler(prisma, eiendomId);
  const driftskonto = await beregnDriftskonto(prisma, eiendomId);

  return (
    <div>
      <EiendomFaner eiendomId={eiendomId} tittel={eiendom.tittel} aktiv="kapital" />

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8">
        {[
          { label: "Saldo driftskonto", verdi: formatKr(driftskonto.saldo) },
          { label: "Innbetalt til driftskonto", verdi: formatKr(driftskonto.innbetalt) },
          { label: "Betalt fra driftskonto", verdi: formatKr(driftskonto.betaltFraDriftskonto) },
        ].map((tall) => (
          <div key={tall.label} className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-5">
            <p className="text-xs text-[var(--muted)] mb-1">{tall.label}</p>
            <p className="text-xl font-bold text-[var(--foreground)] tabular-nums">{tall.verdi}</p>
          </div>
        ))}
      </div>

      <div className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-6 mb-8">
        <h2 className="font-semibold text-[var(--foreground)] mb-1">Eierandeler</h2>
        <p className="text-xs text-[var(--muted)] mb-5">
          Investert = innskudd på driftskontoen + utgifter eieren har betalt selv. Lån og andre innskudd uten eier gir ingen andel.
        </p>
        {eierandeler.length === 0 ? (
          <p className="text-sm text-[var(--muted)]">Ingen eiere registrert.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-[var(--muted)] border-b border-[var(--border)]">
                  <th className="py-2 pr-4 font-medium">Eier</th>
                  <th className="py-2 pr-4 font-medium text-right">Innskudd</th>
                  <th className="py-2 pr-4 font-medium text-right">Egne utlegg</th>
                  <th className="py-2 pr-4 font-medium text-right">Investert</th>
                  <th className="py-2 font-medium text-right">Andel</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {eierandeler.map((rad) => (
                  <tr key={rad.brukerId}>
                    <td className="py-3 pr-4 font-medium text-[var(--foreground)]">{rad.brukerNavn}</td>
                    <td className="py-3 pr-4 text-right tabular-nums">{formatKr(rad.innskudd)}</td>
                    <td className="py-3 pr-4 text-right tabular-nums">{formatKr(rad.utlegg)}</td>
                    <td className="py-3 pr-4 text-right tabular-nums font-medium">{formatKr(rad.belop)}</td>
                    <td className="py-3 text-right tabular-nums">{rad.andelProsent.toFixed(1)} %</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-6">
        <h2 className="font-semibold text-[var(--foreground)] mb-5">Innbetalinger til driftskonto</h2>
        <KapitalPanel
          eiendomId={eiendomId}
          eiere={eiere.map((e) => ({ id: e.id, navn: e.navn }))}
          innskudd={innskudd}
        />
      </div>
    </div>
  );
}
