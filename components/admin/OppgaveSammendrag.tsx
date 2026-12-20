import { summerGjenstaaendePer, type OppgaveVisning } from "@/lib/oppgave";
import { formatHeleKr } from "@/lib/penger";

const timerFormat = new Intl.NumberFormat("nb-NO", { maximumFractionDigits: 1 });

// Nøkkeltall for det som gjenstår. `iDag` er UTC-midnatt for dagens Oslo-dato.
export default function OppgaveSammendrag({ oppgaver, iDag }: { oppgaver: OppgaveVisning[]; iDag: Date }) {
  const sum = summerGjenstaaendePer(oppgaver, iDag);
  const tall = [
    { label: "Gjenstående oppgaver", verdi: String(sum.antall), varsel: false },
    { label: "Forfalt", verdi: String(sum.forfalt), varsel: sum.forfalt > 0 },
    { label: "Estimerte timer igjen", verdi: `${timerFormat.format(sum.timer)} t`, varsel: false },
    { label: "Estimert kostnad igjen", verdi: formatHeleKr(sum.kostnad), varsel: false },
  ];

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
      {tall.map((t) => (
        <div key={t.label} className="bg-[var(--card)] rounded-xl border border-[var(--border)] p-5">
          <p className="text-xs text-[var(--muted)] mb-1">{t.label}</p>
          <p className={`text-xl font-bold tabular-nums ${t.varsel ? "text-red-600 dark:text-red-400" : "text-[var(--foreground)]"}`}>{t.verdi}</p>
        </div>
      ))}
    </div>
  );
}
