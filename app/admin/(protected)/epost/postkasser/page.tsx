import Link from "next/link";
import { headers } from "next/headers";
import { prisma } from "@/lib/prisma";
import { epostDomener } from "@/lib/innboks/adresse";
import { hentAllePostkasser } from "@/lib/innboks/postkasse";
import PostkasseSkjema from "./PostkasseSkjema";

export const dynamic = "force-dynamic";

export default async function PostkasserPage() {
  const domener = epostDomener();
  const postkasser = await hentAllePostkasser(prisma);
  const opptatt = new Set(postkasser.map((p) => p.brukerId));
  const brukere = (await prisma.adminUser.findMany({ select: { id: true, navn: true }, orderBy: { navn: "asc" } })).filter(
    (b) => !opptatt.has(b.id)
  );

  const h = await headers();
  const vert = h.get("x-forwarded-host") ?? h.get("host") ?? "yappucci.no";
  const webhook = `https://${vert}/api/epost/webhook`;
  const oppsett = [
    { navn: "RESEND_API_KEY", satt: Boolean(process.env.RESEND_API_KEY), hjelp: "API-nøkkelen fra Resend." },
    { navn: "RESEND_WEBHOOK_SECRET", satt: Boolean(process.env.RESEND_WEBHOOK_SECRET), hjelp: "Signeringshemmeligheten til webhooken i Resend." },
  ];

  return (
    <div>
      <Link href="/admin/epost" className="text-sm text-[var(--primary-text)] hover:underline">← E-post</Link>
      <h1 className="text-2xl font-bold text-[var(--foreground)] mt-2 mb-8">Postkasser og oppsett</h1>

      <div className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-6">
        <h2 className="font-semibold text-[var(--foreground)] mb-2">Postkasser</h2>
        <p className="text-sm text-[var(--muted)] mb-5">
          En personlig postkasse vises bare for eieren. Felles postkasser vises for alle. E-post til adresser uten egen
          postkasse havner i felleskassen post@{domener[0]}.
        </p>

        {postkasser.length > 0 && (
          <ul className="divide-y divide-[var(--border)] border border-[var(--border)] rounded-md mb-6">
            {postkasser.map((p) => (
              <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-2.5 text-sm">
                <span className="text-[var(--foreground)]">
                  <span className="font-semibold">{p.adresse}@{domener[0]}</span> · {p.navn}
                </span>
                <span className="text-[var(--muted)]">
                  {p.bruker ? `Bare ${p.bruker.navn}` : "Felles"} · {p._count.trader} {p._count.trader === 1 ? "samtale" : "samtaler"}
                </span>
              </li>
            ))}
          </ul>
        )}

        <PostkasseSkjema domene={domener[0]} brukere={brukere} />
      </div>

      <div className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-6 mt-6">
        <h2 className="font-semibold text-[var(--foreground)] mb-2">Oppsett av mottak og sending</h2>
        <p className="text-sm text-[var(--muted)] mb-5">
          Appen tar imot e-post for {domener.join(", ")} gjennom Resend. Webhooken i Resend skal peke hit og lytte på
          hendelsen <code>email.received</code>:
        </p>
        <p className="text-sm text-[var(--muted)] mb-5">
          E-post sendes fra {domener[0]}. Domenet må være bekreftet for sending i Resend, ellers avvises e-posten.
        </p>
        <p className="text-sm font-mono break-all px-3 py-2 rounded-md bg-[var(--surface)] border border-[var(--border)] text-[var(--foreground)] mb-5">
          {webhook}
        </p>
        <ul className="space-y-2 text-sm">
          {oppsett.map((o) => (
            <li key={o.navn} className="flex flex-wrap items-baseline gap-x-3">
              <span className={o.satt ? "text-green-700 dark:text-green-400 font-semibold" : "text-red-600 dark:text-red-400 font-semibold"}>
                {o.satt ? "Satt" : "Mangler"}
              </span>
              <code className="text-[var(--foreground)]">{o.navn}</code>
              <span className="text-[var(--muted)]">{o.hjelp}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
