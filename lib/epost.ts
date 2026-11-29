import { Resend } from "resend";

function escapeHtml(tekst: string): string {
  return tekst.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// Sender invitasjonslenken på e-post. Returnerer false hvis e-post ikke er satt opp
// (RESEND_API_KEY mangler) eller sendingen feilet; lenken vises uansett til den som
// inviterer, så den kan sendes på annen måte.
export async function sendInvitasjonsEpost(input: {
  til: string;
  navn: string;
  lenke: string;
  utloper: Date;
  erNyBruker: boolean;
}): Promise<boolean> {
  if (!process.env.RESEND_API_KEY) return false;

  const frist = new Intl.DateTimeFormat("nb-NO", { dateStyle: "long", timeZone: "Europe/Oslo" }).format(input.utloper);
  const lenke = escapeHtml(input.lenke);

  try {
    const resend = new Resend(process.env.RESEND_API_KEY);
    const { error } = await resend.emails.send({
      from: "Yappuccino AS <noreply@yappucci.no>",
      to: input.til,
      subject: input.erNyBruker ? "Du er invitert til Yappuccino Admin" : "Velg nytt passord til Yappuccino Admin",
      html: `
        <p>Hei ${escapeHtml(input.navn)},</p>
        <p>${input.erNyBruker ? "Du er invitert til adminsystemet til Yappuccino AS." : "Det er bedt om et nytt passord for brukeren din i Yappuccino Admin."}
        Trykk på lenken for å velge passord:</p>
        <p><a href="${lenke}">${lenke}</a></p>
        <p>Lenken kan brukes én gang og er gyldig til ${escapeHtml(frist)}.</p>
      `,
    });
    if (error) {
      console.error("Feil ved sending av invitasjon:", error);
      return false;
    }
    return true;
  } catch (err) {
    console.error("Feil ved sending av invitasjon:", err);
    return false;
  }
}
