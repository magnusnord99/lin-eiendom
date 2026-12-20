import { prisma } from "@/lib/prisma";
import { hentInnstilling, hentKalkyleStandard, hentKjopskriterier } from "@/lib/innstilling";
import { hentPakker } from "@/lib/oppussingspakke";
import { hentForutsetninger } from "@/lib/langtidsprognose";
import { ForutsetningerSkjema } from "@/components/admin/PrognoseSkjema";
import { hentLogoOppdatert } from "@/lib/logo";
import LogoForm from "./LogoForm";
import InnstillingerForm from "./InnstillingerForm";
import KalkyleForm from "./KalkyleForm";
import KjopskriterierForm from "./KjopskriterierForm";
import PakkePanel from "./PakkePanel";

export const dynamic = "force-dynamic";

export default async function InnstillingerPage() {
  const innstilling = await hentInnstilling(prisma);
  const kalkyle = await hentKalkyleStandard(prisma);
  const kjopskriterier = await hentKjopskriterier(prisma);
  const pakker = await hentPakker(prisma);
  const forutsetninger = await hentForutsetninger(prisma);
  const logoOppdatert = await hentLogoOppdatert(prisma);

  return (
    <div>
      <div className="flex items-center gap-3 mb-8">
        <h1 className="text-2xl font-bold text-[var(--foreground)]">Innstillinger</h1>
      </div>

      <div className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-6 mb-6">
        <h2 className="font-semibold text-[var(--foreground)] mb-2">Logo</h2>
        <p className="text-sm text-[var(--muted)] mb-5">
          Vises i toppen og bunnen av nettsiden og som ikon i nettleserfanen.
        </p>
        <LogoForm versjon={logoOppdatert ? String(logoOppdatert.getTime()) : "standard"} harEgenLogo={logoOppdatert != null} />
      </div>

      <div className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-6">
        <h2 className="font-semibold text-[var(--foreground)] mb-5">Fordelingsnøkkel for fortjeneste</h2>
        <p className="text-sm text-[var(--muted)] mb-5">
          Resten av fortjenesten fordeles likt mellom eierne.
        </p>
        <InnstillingerForm initial={innstilling} />
      </div>

      <div className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-6 mt-6">
        <h2 className="font-semibold text-[var(--foreground)] mb-5">Kjøpskriterier</h2>
        <p className="text-sm text-[var(--muted)] mb-5">
          Hva som gjør en bolig aktuell for oss. Claude leser dette før den leter etter eller vurderer boliger.
        </p>
        <KjopskriterierForm initial={kjopskriterier} />
      </div>

      <div className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-6 mt-6">
        <h2 className="font-semibold text-[var(--foreground)] mb-5">Standardverdier for kalkyle</h2>
        <p className="text-sm text-[var(--muted)] mb-5">
          Brukes i kandidatkalkylen når en kandidat ikke har egne verdier.
        </p>
        <KalkyleForm initial={kalkyle} />
      </div>

      <div className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-6 mt-6">
        <h2 className="font-semibold text-[var(--foreground)] mb-5">Oppussingspakker</h2>
        <p className="text-sm text-[var(--muted)] mb-5">
          Prisene og tidene er grove anslag. Rett dem etter hvert som dere får faktiske tall. Tiden foreslås når pakken krysses av på en kandidat.
        </p>
        <PakkePanel pakker={pakker} />
      </div>

      <div className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-6 mt-6">
        <h2 className="font-semibold text-[var(--foreground)] mb-2">Forutsetninger for langtidsprognosen</h2>
        <p className="text-sm text-[var(--muted)] mb-5">
          Brukes for alle boliger som ikke har egne tall under Økonomi. Renteendringen legges på dagens lånerenter.
        </p>
        <ForutsetningerSkjema initial={forutsetninger} />
      </div>
    </div>
  );
}
