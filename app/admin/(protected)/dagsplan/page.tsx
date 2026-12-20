import { redirect } from "next/navigation";

// Planleggingen ligger under Oppgaver. Den gamle adressen sender videre dit, så
// lagrede lenker fortsatt virker.
export default async function GammelDagsplanPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { dato } = await searchParams;
  redirect(typeof dato === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dato) ? `/admin/oppgaver/planlegg?dato=${dato}` : "/admin/oppgaver/planlegg");
}
