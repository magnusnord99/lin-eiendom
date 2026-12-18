import Link from "next/link";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { krevInnloggetSesjon } from "@/lib/auth";
import { hentProfil } from "@/lib/profil";
import { ROLLE_LABELS, PASSORD_MIN_LENGDE, type Rolle } from "@/lib/invitasjon";
import { hentSignaturinfo } from "@/lib/signatur";
import { NavnSkjema, EpostSkjema, PassordSkjema, SignaturSkjema, Utseende } from "./ProfilSkjema";

export const dynamic = "force-dynamic";

const kort = "bg-[var(--card)] rounded-xl border border-[var(--border)] p-6";

export default async function ProfilPage() {
  const sesjon = await krevInnloggetSesjon();
  const profil = sesjon ? await hentProfil(prisma, Number(sesjon.id)) : null;
  if (!profil) redirect("/admin/innlogging");

  const domene = (process.env.EPOST_DOMENER ?? "yappucci.no").split(",")[0].trim();
  const rolle = ROLLE_LABELS[profil.rolle as Rolle] ?? profil.rolle;
  const signatur = await hentSignaturinfo(prisma, profil.id);

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-[var(--foreground)] mb-2">Min profil</h1>
        <p className="text-sm text-[var(--muted)]">Det du endrer her, gjelder bare din egen konto.</p>
      </div>

      <section className={kort}>
        <h2 className="font-semibold text-[var(--foreground)] mb-1">Navn</h2>
        <p className="text-sm text-[var(--muted)] mb-5">Vises i menyen, på timer, utlegg og oppgaver.</p>
        <NavnSkjema navn={profil.navn} />
      </section>

      <section className={kort}>
        <h2 className="font-semibold text-[var(--foreground)] mb-1">E-post</h2>
        <p className="text-sm text-[var(--muted)] mb-5">
          Adressen du logger inn med. Lenker for nytt passord sendes også hit.
        </p>
        <EpostSkjema epost={profil.epost} />
      </section>

      <section className={kort}>
        <h2 className="font-semibold text-[var(--foreground)] mb-1">E-postsignatur</h2>
        <p className="text-sm text-[var(--muted)] mb-5">Legges nederst i e-poster du sender fra appen. Alle bruker samme mal.</p>
        <SignaturSkjema
          navn={profil.navn}
          tittel={signatur?.tittel ?? null}
          telefon={signatur?.telefon ?? null}
          avsenderadresse={`${profil.postkasse ?? "post"}@${domene}`}
        />
      </section>

      <section className={kort}>
        <h2 className="font-semibold text-[var(--foreground)] mb-1">Passord</h2>
        <p className="text-sm text-[var(--muted)] mb-5">Minst {PASSORD_MIN_LENGDE} tegn.</p>
        <PassordSkjema epost={profil.epost} minLengde={PASSORD_MIN_LENGDE} />
      </section>

      <section className={kort}>
        <h2 className="font-semibold text-[var(--foreground)] mb-4">Utseende</h2>
        <Utseende />
      </section>

      <section className={kort}>
        <h2 className="font-semibold text-[var(--foreground)] mb-4">Om kontoen</h2>
        <dl className="grid grid-cols-1 sm:grid-cols-[10rem_1fr] gap-x-4 gap-y-3 text-sm">
          <dt className="text-[var(--muted)]">Rolle</dt>
          <dd className="text-[var(--foreground)]">{rolle}</dd>
          <dt className="text-[var(--muted)]">Bruker siden</dt>
          <dd className="text-[var(--foreground)]">
            {profil.opprettet.toLocaleDateString("nb-NO", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Oslo" })}
          </dd>
          <dt className="text-[var(--muted)]">Postkasse i appen</dt>
          <dd className="text-[var(--foreground)]">
            {profil.postkasse ? (
              <>{profil.postkasse}@{domene}</>
            ) : (
              <>
                Ingen ennå.{" "}
                <Link href="/admin/epost" className="text-[var(--primary-text)] hover:underline">Opprett under E-post</Link>
              </>
            )}
          </dd>
          <dt className="text-[var(--muted)]">Claude</dt>
          <dd>
            <Link href="/admin/claude" className="text-[var(--primary-text)] hover:underline">Administrer tilkoblinger</Link>
          </dd>
        </dl>
        <p className="text-xs text-[var(--muted)] mt-5">Rollen endres av en eier. Kontoen kan ikke slettes herfra.</p>
      </section>
    </div>
  );
}
