import { z } from "zod";
import {
  BUTIKK_FINNES_IKKE, LISTE_FINNES_IKKE, MAKS_NAVN, MAKS_VARER_PER_GANG, MAKS_VARETEKST, VARE_FINNES_IKKE,
  angreSletting, delOppVarer, endreButikk, endreListe, endreVare, erBrukerfeil, flyttTilDato, hentHandleliste, leggTilVarer, nyButikk, nyListe,
  settKjopt, slettButikk, slettListe, slettVare, validerNavn, validerVaretekst,
} from "@/lib/handleliste";
import { Brukerfeil, datoSkjema, idSkjema, medBrukerfeil, osloIDag, tilDato, type Verktoysett } from "./felles";

// Den felles handlelisten per dag. Må ikke forveksles med «Lister», som er tabeller på en bolig.

const valgfriDato = datoSkjema.optional().describe("åååå-mm-dd. Utelat for i dag.");
const navnSkjema = z.string().max(MAKS_NAVN);
const tekstSkjema = z.string().max(MAKS_VARETEKST);

const krev = (feil: string | null) => {
  if (feil) throw new Brukerfeil(feil);
};

export function registrerHandlelisteverktoy({ prisma, bruker, verktoy }: Verktoysett) {
  const utfor = <T>(handling: () => Promise<T>) => medBrukerfeil(erBrukerfeil, handling);
  const dag = (dato?: string) => {
    if (dato) tilDato(dato);
    return dato ?? osloIDag();
  };

  // Alt sjekkes før nyButikk kalles, så en feil ikke etterlater en butikk ingen har bedt om.
  async function krevListePaDag(listeId: number | undefined, dato: string) {
    if (listeId === undefined) return;
    const liste = await prisma.handlelisteListe.findUnique({ where: { id: listeId }, select: { dato: true } });
    if (liste?.dato !== dato) throw new Brukerfeil(LISTE_FINNES_IKKE);
  }

  verktoy(
    "hent_handleliste",
    "Viser den felles handlelisten for en dag: lister (handleturer), varer, butikker og, for i dag, varer som ikke ble kjøpt tidligere dager.",
    { dato: valgfriDato },
    {},
    async ({ dato }) => {
      const h = await hentHandleliste(prisma, dag(dato), osloIDag());
      const vare = (v: (typeof h.varer)[number]) => ({ id: v.id, tekst: v.tekst, kjopt: v.kjopt, butikk: v.butikk, kjoptAv: v.kjoptAv, lagtTilAv: v.lagtTilAv });
      return {
        dato: h.dato,
        lister: h.lister.map((l) => ({ listeId: l.id, navn: l.navn, varer: h.varer.filter((v) => v.listeId === l.id).map(vare) })),
        ikkeKjoptTidligere: h.tidligere.map((v) => ({ ...vare(v), dato: v.dato })),
        butikker: h.butikker.map((b) => ({ butikkId: b.id, navn: b.navn })),
      };
    }
  );

  verktoy(
    "legg_til_varer",
    "Legger varer på den felles handlelisten for en dag. Én tekst per vare, gjerne med antall og lenke.",
    {
      varer: z.array(tekstSkjema).min(1).max(MAKS_VARER_PER_GANG),
      dato: valgfriDato,
      listeId: idSkjema.optional().describe("Fra hent_handleliste. Utelat for dagens første liste."),
      butikk: navnSkjema.optional().describe("Navn på butikken. Opprettes hvis den er ny."),
    },
    { skriver: true },
    async ({ varer, dato, listeId, butikk }) => {
      const dagen = dag(dato);
      const tekst = varer.join("\n");
      const linjer = delOppVarer(tekst);
      if (linjer.length === 0) krev(validerVaretekst(""));
      for (const linje of linjer) krev(validerVaretekst(linje));
      if (linjer.length > MAKS_VARER_PER_GANG) throw new Brukerfeil(`Du kan legge til høyst ${MAKS_VARER_PER_GANG} varer om gangen.`);
      if (butikk !== undefined) krev(validerNavn(butikk));
      await krevListePaDag(listeId, dagen);
      return utfor(async () => {
        const butikkId = butikk === undefined ? null : await nyButikk(prisma, butikk);
        const ider = await leggTilVarer(prisma, bruker.id, dagen, tekst, { listeId, butikkId });
        return { dato: dagen, lagtTil: ider.map((id, i) => ({ id, tekst: linjer[i] })) };
      });
    }
  );

  verktoy(
    "oppdater_vare",
    "Endrer en vare på handlelisten: tekst, liste, butikk, eller om den er kjøpt. Felt som utelates, står urørt.",
    {
      vareId: idSkjema,
      tekst: tekstSkjema.optional(),
      kjopt: z.boolean().optional(),
      listeId: idSkjema.optional().describe("Flytt til en annen liste samme dag"),
      butikk: navnSkjema.nullable().optional().describe("Navn på butikken, opprettes hvis den er ny. Null fjerner butikken."),
    },
    { skriver: true },
    async ({ vareId, tekst, kjopt, listeId, butikk }) => {
      const vare = await prisma.handlelisteVare.findUnique({ where: { id: vareId }, select: { tekst: true, dato: true, slettet: true } });
      if (!vare || vare.slettet) throw new Brukerfeil(VARE_FINNES_IKKE);
      if (tekst !== undefined) krev(validerVaretekst(tekst));
      if (butikk != null) krev(validerNavn(butikk));
      await krevListePaDag(listeId, vare.dato);
      return utfor(async () => {
        if (tekst !== undefined || listeId !== undefined || butikk !== undefined) {
          const butikkId = butikk == null ? null : await nyButikk(prisma, butikk);
          await endreVare(prisma, vareId, tekst ?? vare.tekst, {
            ...(listeId === undefined ? {} : { listeId }),
            ...(butikk === undefined ? {} : { butikkId }),
          });
        }
        if (kjopt !== undefined) await settKjopt(prisma, bruker.id, vareId, kjopt);
        return { ok: true };
      });
    }
  );

  verktoy("slett_vare", "Sletter en vare fra handlelisten. Kan angres med angre_slett_vare.", { vareId: idSkjema }, { sletter: true }, async ({ vareId }) => {
    await utfor(() => slettVare(prisma, vareId));
    return { ok: true };
  });

  verktoy("angre_slett_vare", "Henter tilbake en vare som er slettet fra handlelisten.", { vareId: idSkjema }, { skriver: true }, async ({ vareId }) => {
    await utfor(() => angreSletting(prisma, vareId));
    return { ok: true };
  });

  verktoy(
    "flytt_varer",
    "Flytter varer som ikke er kjøpt til en annen dag på handlelisten. Kjøpte og slettede varer hoppes over.",
    { vareIder: z.array(idSkjema).min(1).max(1000), tilDato: datoSkjema, listeId: idSkjema.optional().describe("Liste på den nye dagen. Utelat for dagens første.") },
    { skriver: true },
    async ({ vareIder, tilDato: til, listeId }) => {
      const dagen = dag(til);
      await krevListePaDag(listeId, dagen);
      return { flyttet: await utfor(() => flyttTilDato(prisma, vareIder, dagen, listeId ?? null)), dato: dagen };
    }
  );

  verktoy(
    "opprett_handleliste",
    "Lager en ekstra liste (handletur) på den felles handlelisten for en dag. Trengs bare når det skal handles flere ganger samme dag. For tabeller på en eiendom, bruk opprett_liste.",
    { dato: valgfriDato, navn: navnSkjema.optional().describe("Utelat for «Handletur 2» osv.") },
    { skriver: true },
    async ({ dato, navn }) => {
      const dagen = dag(dato);
      if (navn !== undefined) krev(validerNavn(navn));
      return utfor(async () => {
        const listeId = await nyListe(prisma, dagen);
        if (navn !== undefined) await endreListe(prisma, listeId, navn);
        return { listeId, dato: dagen };
      });
    }
  );

  verktoy("endre_handleliste", "Endrer navnet på en liste (handletur) på handlelisten.", { listeId: idSkjema, navn: navnSkjema }, { skriver: true }, async ({ listeId, navn }) => {
    await utfor(() => endreListe(prisma, listeId, navn));
    return { ok: true };
  });

  verktoy("slett_handleliste", "Sletter en tom liste (handletur) fra handlelisten. Har den varer, må de slettes eller flyttes først.", { listeId: idSkjema }, { sletter: true }, async ({ listeId }) => {
    await utfor(() => slettListe(prisma, listeId));
    return { ok: true };
  });

  verktoy("oppdater_butikk", "Endrer navnet på en butikk på handlelisten. Gjelder alle varer som har den.", { butikkId: idSkjema, navn: navnSkjema }, { skriver: true }, async ({ butikkId, navn }) => {
    await utfor(() => endreButikk(prisma, butikkId, navn));
    return { ok: true };
  });

  verktoy("slett_butikk", "Sletter en butikk fra handlelisten. Varene blir stående uten butikk.", { butikkId: idSkjema }, { sletter: true }, async ({ butikkId }) => {
    if (!(await prisma.handlelisteButikk.findUnique({ where: { id: butikkId }, select: { id: true } }))) throw new Brukerfeil(BUTIKK_FINNES_IKKE);
    await utfor(() => slettButikk(prisma, butikkId));
    return { ok: true };
  });
}
