import Link from "next/link";
import { redirect } from "next/navigation";
import { Paperclip } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { epostDomener } from "@/lib/innboks/adresse";
import { erMappe, hentPostkasser, hentTrader, MAPPENAVN, TRADER_PER_SIDE } from "@/lib/innboks/postkasse";
import Sidemeny from "./Sidemeny";
import { innloggetBrukerId, kortTid } from "./felles";

export const dynamic = "force-dynamic";

export default async function EpostPage({
  searchParams,
}: {
  searchParams: Promise<{ postkasse?: string; mappe?: string; side?: string }>;
}) {
  const brukerId = await innloggetBrukerId();
  if (brukerId == null) redirect("/admin/innlogging");

  const sok = await searchParams;
  const postkasser = await hentPostkasser(prisma, brukerId);
  const domene = epostDomener()[0];

  if (postkasser.length === 0) {
    return (
      <div>
        <h1 className="text-2xl font-bold text-[var(--foreground)] mb-8">E-post</h1>
        <div className="bg-[var(--card)] rounded-xl border border-[var(--border)] px-6 py-16 text-center">
          <p className="text-[var(--foreground)] font-semibold mb-2">Ingen postkasser ennå</p>
          <p className="text-sm text-[var(--muted)] mb-5">Opprett en postkasse for hver adresse som skal ta imot e-post.</p>
          <Link
            href="/admin/epost/postkasser"
            className="inline-block px-4 py-2 bg-[var(--primary)] text-white rounded-md text-sm font-semibold hover:bg-[var(--primary-light)] transition-colors"
          >
            Opprett postkasser
          </Link>
        </div>
      </div>
    );
  }

  const valgt = postkasser.find((p) => String(p.id) === sok.postkasse) ?? postkasser[0];
  const mappe = erMappe(sok.mappe) ? sok.mappe : "innboks";
  const side = Math.max(1, parseInt(sok.side ?? "1", 10) || 1);
  const { trader, totalt } = await hentTrader(prisma, brukerId, valgt.id, mappe, side);
  const sider = Math.max(1, Math.ceil(totalt / TRADER_PER_SIDE));
  const lenke = (s: number) => `/admin/epost?postkasse=${valgt.id}&mappe=${mappe}&side=${s}`;
  const naa = new Date();

  return (
    <div>
      <h1 className="text-2xl font-bold text-[var(--foreground)] mb-8">E-post</h1>
      <div className="grid grid-cols-1 md:grid-cols-[220px_minmax(0,1fr)] gap-6 items-start">
        <Sidemeny postkasser={postkasser} domene={domene} valgtPostkasse={valgt.id} valgtMappe={mappe} />

        <section className="bg-[var(--card)] rounded-xl border border-[var(--border)] overflow-hidden">
          <div className="flex items-center justify-between gap-4 px-5 py-3 border-b border-[var(--border)]">
            <h2 className="font-semibold text-[var(--foreground)]">
              {MAPPENAVN[mappe]} <span className="font-normal text-[var(--muted)]">· {valgt.navn}</span>
            </h2>
            <span className="text-sm text-[var(--muted)]">
              {totalt} {totalt === 1 ? "samtale" : "samtaler"}
            </span>
          </div>

          {trader.length === 0 ? (
            <p className="px-6 py-16 text-center text-sm text-[var(--muted)]">
              {mappe === "innboks" ? "Innboksen er tom." : `Ingenting i ${MAPPENAVN[mappe].toLowerCase()}.`}
            </p>
          ) : (
            <ul className="divide-y divide-[var(--border)]">
              {trader.map((t) => (
                <li key={t.id}>
                  <Link
                    href={`/admin/epost/${t.id}`}
                    className="grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[180px_minmax(0,1fr)_auto] gap-x-4 gap-y-0.5 px-5 py-3 hover:bg-[var(--surface)] transition-colors"
                  >
                    <span className={`truncate text-sm ${t.ulest ? "font-bold text-[var(--foreground)]" : "text-[var(--foreground)]"}`}>
                      {t.ulest && <span className="inline-block w-2 h-2 rounded-full bg-[var(--secondary)] mr-2 align-middle" aria-label="Ulest" />}
                      {t.sisteFra}
                      {t.antall > 1 && <span className="font-normal text-[var(--muted)]"> {t.antall}</span>}
                    </span>
                    <span className="order-3 sm:order-none col-span-2 sm:col-span-1 truncate text-sm">
                      <span className={t.ulest ? "font-semibold text-[var(--foreground)]" : "text-[var(--foreground)]"}>{t.emne}</span>
                      {t.utdrag && <span className="text-[var(--muted)]"> · {t.utdrag}</span>}
                    </span>
                    <span className="flex items-center gap-2 text-xs text-[var(--muted)] whitespace-nowrap justify-self-end">
                      {t.harVedlegg && <Paperclip className="w-3.5 h-3.5" aria-label="Har vedlegg" />}
                      {kortTid(t.sistAktivitet, naa)}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}

          {sider > 1 && (
            <div className="flex items-center justify-between px-5 py-3 border-t border-[var(--border)] text-sm">
              {side > 1 ? <Link href={lenke(side - 1)} className="text-[var(--primary-text)] hover:underline">← Nyere</Link> : <span />}
              <span className="text-[var(--muted)]">Side {side} av {sider}</span>
              {side < sider ? <Link href={lenke(side + 1)} className="text-[var(--primary-text)] hover:underline">Eldre →</Link> : <span />}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
