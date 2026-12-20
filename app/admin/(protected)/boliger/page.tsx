import { prisma } from "@/lib/prisma";
import { erOffentligSynlig, statusLabel } from "@/lib/eiendom-status";
import Link from "next/link";

export const dynamic = "force-dynamic";

export default async function AdminBoliger() {
  const boliger = await prisma.bolig.findMany({ orderBy: { opprettet: "desc" } });

  return (
    <div>
      <div className="flex items-center justify-between mb-8">
        <h1 className="text-2xl font-bold text-[var(--foreground)]">Alle boliger</h1>
        <Link
          href="/admin/boliger/ny"
          className="bg-[var(--primary)] text-white px-4 py-2 rounded-md text-sm font-medium hover:bg-[var(--primary-light)] transition-colors"
        >
          + Ny bolig
        </Link>
      </div>

      <div className="bg-[var(--card)] rounded-xl border border-[var(--border)] overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-[var(--surface)] border-b border-[var(--border)]">
            <tr>
              <th className="text-left px-4 sm:px-6 py-3 font-medium text-[var(--muted)]">Bolig</th>
              <th className="hidden sm:table-cell text-left px-4 sm:px-6 py-3 font-medium text-[var(--muted)]">Type</th>
              <th className="hidden sm:table-cell text-left px-4 sm:px-6 py-3 font-medium text-[var(--muted)]">Pris</th>
              <th className="text-right sm:text-left px-4 sm:px-6 py-3 font-medium text-[var(--muted)]">Status</th>
              <th className="hidden sm:table-cell text-right px-4 sm:px-6 py-3 font-medium text-[var(--muted)]">Handlinger</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border)]">
            {boliger.map((bolig) => (
              <tr key={bolig.id} className="hover:bg-[var(--surface)] transition-colors">
                <td className="px-4 sm:px-6 py-4">
                  <Link href={`/admin/boliger/${bolig.id}/oversikt`} className="font-medium text-[var(--foreground)] hover:underline">{bolig.tittel}</Link>
                  <p className="text-xs text-[var(--muted)]">{bolig.adresse}, {bolig.by}</p>
                  <p className="sm:hidden mt-1 text-xs text-[var(--muted)]">
                    {bolig.type === "salg" ? "Salg" : "Leie"}
                    {bolig.pris ? ` · ${new Intl.NumberFormat("nb-NO").format(bolig.pris)}${bolig.type === "leie" ? " kr/mnd" : " kr"}` : ""}
                  </p>
                </td>
                <td className="hidden sm:table-cell px-4 sm:px-6 py-4">
                  <span className={`text-xs font-medium px-2 py-1 rounded-full ${
                    bolig.type === "salg" ? "bg-blue-100 dark:bg-blue-400/15 text-blue-700 dark:text-blue-300" : "bg-cyan-100 dark:bg-cyan-400/15 text-cyan-700 dark:text-cyan-300"
                  }`}>
                    {bolig.type === "salg" ? "Salg" : "Leie"}
                  </span>
                </td>
                <td className="hidden sm:table-cell px-4 sm:px-6 py-4 text-[var(--foreground)] whitespace-nowrap">
                  {bolig.pris
                    ? new Intl.NumberFormat("nb-NO").format(bolig.pris) + (bolig.type === "leie" ? " kr/mnd" : " kr")
                    : "–"}
                </td>
                <td className="px-4 sm:px-6 py-4 text-right sm:text-left">
                  <span className={`text-xs font-medium px-2 py-1 rounded-full whitespace-nowrap ${
                    erOffentligSynlig(bolig.status) ? "bg-green-100 dark:bg-green-400/15 text-green-700 dark:text-green-300" : "bg-[var(--surface)] text-[var(--muted)]"
                  }`}>
                    {statusLabel(bolig.status)}
                  </span>
                </td>
                <td className="hidden sm:table-cell px-4 sm:px-6 py-4 text-right whitespace-nowrap">
                  <Link
                    href={`/admin/boliger/${bolig.id}/oversikt`}
                    className="text-[var(--primary-text)] hover:underline text-sm mr-4"
                  >
                    Oversikt
                  </Link>
                  <Link
                    href={`/admin/boliger/${bolig.id}`}
                    className="text-[var(--primary-text)] hover:underline text-sm"
                  >
                    Rediger
                  </Link>
                </td>
              </tr>
            ))}
            {boliger.length === 0 && (
              <tr>
                <td colSpan={5} className="px-4 sm:px-6 py-12 text-center text-[var(--muted)]">
                  Ingen boliger ennå.{" "}
                  <Link href="/admin/boliger/ny" className="text-[var(--primary-text)] hover:underline">
                    Legg til den første!
                  </Link>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
