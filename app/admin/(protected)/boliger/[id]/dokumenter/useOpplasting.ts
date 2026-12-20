"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { FILTYPE_FEIL, MAPPE_FEIL, filtypeFor, gjettKategori, normaliserMappe } from "@/lib/dokument";
import { forminskBilde, iKo, jpegNavn, lastOppTilLagring, registrerOpplasting, type Opplastingsfil } from "@/components/admin/opplasting";

export type Fremdrift = { totalt: number; ferdig: number; naa: string; feil: Array<{ navn: string; grunn: string }> };

const MINIATYR_STORRELSE = 480;

// Laster opp filer til en mappe, med undermappene de lå i. Kategorien gjettes fra filnavnet.
export function useOpplasting(eiendomId: number) {
  const router = useRouter();
  const [fremdrift, setFremdrift] = useState<Fremdrift | null>(null);
  const [laster, setLaster] = useState(false);
  const iGang = useRef(false);

  async function lastOpp(valgte: Opplastingsfil[], tilMappe: string): Promise<void> {
    if (valgte.length === 0 || iGang.current) return;
    iGang.current = true;
    setLaster(true);
    const status: Fremdrift = { totalt: valgte.length, ferdig: 0, naa: "", feil: [] };
    await iKo(valgte, 3, async ({ fil, mappe }) => {
      status.naa = fil.name;
      setFremdrift({ ...status, feil: [...status.feil] });
      try {
        const mimeType = filtypeFor(fil.name);
        if (mimeType == null) throw new Error(FILTYPE_FEIL);
        const malmappe = normaliserMappe([tilMappe, mappe].filter(Boolean).join("/"));
        const pathname = await lastOppTilLagring(eiendomId, fil, fil.name);
        // Forhåndsbildet er pynt: går det galt, lagres filen likevel.
        const mini = mimeType.startsWith("image/") ? await forminskBilde(fil, MINIATYR_STORRELSE, 0.75).catch(() => null) : null;
        const miniatyrPathname = mini ? await lastOppTilLagring(eiendomId, mini, `mini-${jpegNavn(fil.name)}`).catch(() => null) : null;
        await registrerOpplasting({ eiendomId, pathname, miniatyrPathname, navn: fil.name, kategori: gjettKategori(fil.name, mimeType), mappe: malmappe, delprosjektId: null });
      } catch (err) {
        const grunn = err instanceof Error && err.message ? err.message : "Noe gikk galt.";
        status.feil.push({ navn: mappe ? `${mappe}/${fil.name}` : fil.name, grunn: grunn === MAPPE_FEIL ? "Mappenavnet er for langt eller ugyldig." : grunn });
      }
      status.ferdig++;
      setFremdrift({ ...status, feil: [...status.feil] });
    });
    iGang.current = false;
    setLaster(false);
    router.refresh();
  }

  return { lastOpp, laster, fremdrift, lukk: () => setFremdrift(null) };
}
