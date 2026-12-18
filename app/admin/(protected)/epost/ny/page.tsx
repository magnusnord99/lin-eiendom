import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { epostDomener } from "@/lib/innboks/adresse";
import { hentPostkasser, sikreFelleskasse } from "@/lib/innboks/postkasse";
import Sidemeny from "../Sidemeny";
import { innloggetBrukerId } from "../felles";
import NyEpostSkjema from "./NyEpostSkjema";
import { hentSignaturinfo } from "@/lib/signatur";

export const dynamic = "force-dynamic";

export default async function NyEpostPage({ searchParams }: { searchParams: Promise<{ postkasse?: string }> }) {
  const brukerId = await innloggetBrukerId();
  if (brukerId == null) redirect("/admin/innlogging");

  await sikreFelleskasse(prisma);
  const postkasser = await hentPostkasser(prisma, brukerId);
  const domene = epostDomener()[0];
  const onsket = (await searchParams).postkasse;
  const signatur = await hentSignaturinfo(prisma, brukerId);
  const valgt = postkasser.find((p) => String(p.id) === onsket) ?? postkasser[0];

  return (
    <div>
      <h1 className="text-2xl font-bold text-[var(--foreground)] mb-8">E-post</h1>
      <div className="grid grid-cols-1 md:grid-cols-[220px_minmax(0,1fr)] gap-6 items-start">
        <div className="hidden md:block">
          <Sidemeny postkasser={postkasser} domene={domene} valgtPostkasse={valgt.id} valgtMappe={null} />
        </div>

        <section className="min-w-0">
          <Link href={`/admin/epost?postkasse=${valgt.id}`} className="text-sm text-[var(--primary-text)] hover:underline">
            ← Innboks
          </Link>
          <h2 className="text-xl font-semibold text-[var(--foreground)] mt-2 mb-4">Ny e-post</h2>
          <NyEpostSkjema
            postkasser={postkasser.map((p) => ({ id: p.id, navn: p.navn, adresse: `${p.adresse}@${domene}` }))}
            valgtPostkasse={valgt.id}
            signatur={signatur}
          />
        </section>
      </div>
    </div>
  );
}
