import Link from "next/link";

// Navnet på en bolig som lenke til boligens oversikt. Brukes der navnet står som
// tekst, så man alltid kan klikke seg inn på prosjektet.
export default function BoligLenke({ id, tittel, className = "" }: { id: number | string; tittel: string; className?: string }) {
  return (
    <Link href={`/admin/boliger/${id}/oversikt`} className={`hover:underline hover:text-[var(--primary-text)] ${className}`}>
      {tittel}
    </Link>
  );
}
