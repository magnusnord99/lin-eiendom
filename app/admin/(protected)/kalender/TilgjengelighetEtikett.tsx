import { paletteFarge, SKRAVERT, tilgjengelighetTekst, TILG_FARGE, type TilgjengelighetStatus } from "./kalenderTyper";

// Én persons markering som en lesbar etikett: navn og status i klartekst, med
// personens farge som prikk. Ledig er grønn, ikke ledig er grå og skravert.
export default function TilgjengelighetEtikett({
  rad,
  kort = false,
}: {
  rad: { brukerId: number; brukerNavn: string; status: TilgjengelighetStatus; fraKl: string | null; tilKl: string | null };
  kort?: boolean;
}) {
  const ledig = rad.status === "ledig";
  const tid = rad.fraKl && rad.tilKl ? ` ${rad.fraKl}–${rad.tilKl}` : "";
  return (
    <span
      title={tilgjengelighetTekst(rad)}
      style={ledig ? undefined : { backgroundImage: SKRAVERT }}
      className={`flex items-center gap-1 rounded px-1 py-0.5 leading-tight ${kort ? "text-[10px]" : "text-xs"} ${TILG_FARGE[rad.status]}`}
    >
      <span className="inline-block w-1.5 h-1.5 rounded-full shrink-0" style={{ backgroundColor: paletteFarge(rad.brukerId) }} />
      <span className="truncate">
        <span className="font-semibold">{rad.brukerNavn}</span> {ledig ? "ledig" : "ikke ledig"}
        {tid}
      </span>
    </span>
  );
}
