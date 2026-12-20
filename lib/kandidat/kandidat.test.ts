import { describe, it, expect } from "vitest";
import { createTestDb } from "../../tests/helpers/testDb";
import { beregnKalkyle } from "../kalkyle";
import type { KalkyleStandard } from "../innstilling";
import { PAKKE_FEIL } from "../oppussingspakke";
import {
  opprettKandidat, oppdaterKandidat, oppdaterFraUtkast, settKandidatStatus, slettKandidat,
  opprettScenario, oppdaterScenario, slettScenario, settScenarioPost, slettScenarioPost,
  tilKalkyleInput, hentKandidat, hentKandidatliste, manglendeKostnadsfelt,
  KANDIDAT_FEIL, SCENARIO_FEIL, STATUS_FEIL, KJOPT_STATUS_FEIL, SISTE_SCENARIO_FEIL, ADRESSE_FEIL, BELOP_FEIL, PROSENT_FEIL,
  LOPETID_FEIL, LAANTYPE_FEIL, HELTALL_FEIL, SCENARIONAVN_FEIL, BYGGETID_FEIL, MENGDE_FEIL, ENHETSPRIS_FEIL,
  type KandidatRad, type ScenarioRad, type KandidatUtkast,
} from "./kandidat";
import { settEgenPost, leggTilEgenPost, EGEN_NAVN_FEIL, EGEN_FINNES_FEIL } from "./kandidat";
import { byggetidFor, byggetidFraPoster, settPlanlagtKjop, STRATEGI_FEIL, UKER_FEIL, KJOPSMANED_FEIL, OPPUSSINGSVALG_FEIL } from "./kandidat";

const standard: KalkyleStandard = {
  rente: 5.5, belaaningsgrad: 85, lopetidAar: 25, salgskostnadProsent: 2.5,
  skattProsent: 22, ledighetProsent: 5, vedlikeholdProsent: 5, leiePerM2: 200,
};

const manuell = (adresse: string): KandidatUtkast => ({ finnkode: null, fakta: { adresse }, mangler: [] });

async function nyPakke(prisma: Awaited<ReturnType<typeof createTestDb>>, navn = "Kjøkken", enhetspris = 15000) {
  return prisma.oppussingspakke.create({
    data: { navn, enhet: "m2", enhetspris, standardMengde: 10, mengdeFraAreal: false },
  });
}

describe("opprettKandidat", () => {
  it("opprettKandidat lager kandidat med ett scenario og merker FINN-felt", async () => {
    const prisma = await createTestDb();
    const { id, fantes } = await opprettKandidat(prisma, {
      utkast: {
        finnkode: "481806339",
        fakta: { adresse: "Kvernhusåkeren 13", prisantydning: 2_490_000, braI: 74, bilder: ["https://images.finncdn.no/a.jpg"] },
        mangler: ["fellesgjeld"],
      },
      kilde: "finn",
      brukerId: null,
    });
    expect(fantes).toBe(false);

    const hentet = await hentKandidat(prisma, id);
    expect(hentet).not.toBeNull();
    expect(hentet!.kandidat.adresse).toBe("Kvernhusåkeren 13");
    expect(hentet!.kandidat.kilde).toBe("finn");
    expect(hentet!.kandidat.hentet).toBeInstanceOf(Date);
    expect(JSON.parse(hentet!.kandidat.bilder)).toEqual(["https://images.finncdn.no/a.jpg"]);
    expect(hentet!.feltkilder).toEqual({ adresse: "finn", prisantydning: "finn", braI: "finn" });
    expect(hentet!.scenarier).toHaveLength(1);
    expect(hentet!.scenarier[0].navn).toBe("Oppussing");
    expect(hentet!.scenarier[0].poster).toEqual([]);
  });

  it("bruker «Uten adresse» når adressen mangler i utkastet", async () => {
    const prisma = await createTestDb();
    const { id } = await opprettKandidat(prisma, { utkast: { finnkode: null, fakta: {}, mangler: ["adresse"] }, kilde: "manuell", brukerId: null });
    expect((await hentKandidat(prisma, id))!.kandidat.adresse).toBe("Uten adresse");
  });

  it("korter ned for lang tittel og beskrivelse fra en kilde i stedet for å droppe dem", async () => {
    const prisma = await createTestDb();
    const { id } = await opprettKandidat(prisma, {
      utkast: { finnkode: null, fakta: { adresse: "Testveien 1", tittel: "T".repeat(250), beskrivelse: "B".repeat(25_000) }, mangler: [] },
      kilde: "finn",
      brukerId: null,
    });
    const rad = await prisma.kandidat.findUniqueOrThrow({ where: { id } });
    expect(rad.tittel).toBe("T".repeat(200));
    expect(rad.beskrivelse).toBe("B".repeat(20_000));

    await oppdaterFraUtkast(prisma, id, { finnkode: null, fakta: { tittel: "  " + "U".repeat(300) }, mangler: [] });
    expect((await prisma.kandidat.findUniqueOrThrow({ where: { id } })).tittel).toBe("U".repeat(200));
  });

  it("samme finnkode gir samme kandidat", async () => {
    const prisma = await createTestDb();
    const utkast: KandidatUtkast = { finnkode: "123", fakta: { adresse: "A" }, mangler: [] };

    const forste = await opprettKandidat(prisma, { utkast, kilde: "finn", brukerId: null });
    const andre = await opprettKandidat(prisma, { utkast: { ...utkast, fakta: { adresse: "B" } }, kilde: "finn", brukerId: null });
    expect(andre).toEqual({ id: forste.id, fantes: true });
    expect((await hentKandidat(prisma, forste.id))!.kandidat.adresse).toBe("A");

    const samtidig = { finnkode: "456", fakta: { adresse: "C" }, mangler: [] };
    const [a, b] = await Promise.all([
      opprettKandidat(prisma, { utkast: samtidig, kilde: "finn", brukerId: null }),
      opprettKandidat(prisma, { utkast: samtidig, kilde: "finn", brukerId: null }),
    ]);
    expect(a.id).toBe(b.id);
    expect([a.fantes, b.fantes].sort()).toEqual([false, true]);
    expect(await prisma.kandidat.count({ where: { finnkode: "456" } })).toBe(1);
  });
});

describe("oppdaterKandidat", () => {
  it("oppdaterKandidat merker feltet som satt av bruker og avviser ukjente felt", async () => {
    const prisma = await createTestDb();
    const { id } = await opprettKandidat(prisma, { utkast: manuell("Testveien 1"), kilde: "manuell", brukerId: null });
    const for_ = await prisma.kandidat.findUniqueOrThrow({ where: { id } });

    await oppdaterKandidat(prisma, id, { kjopesum: 2_300_000 });
    const hentet = await hentKandidat(prisma, id);
    expect(hentet!.kandidat.kjopesum).toBe(2_300_000);
    expect(hentet!.feltkilder.kjopesum).toBe("bruker");

    await oppdaterKandidat(prisma, id, { id: 99 });
    await oppdaterKandidat(prisma, id, { eiendomId: 5 });
    await oppdaterKandidat(prisma, id, { feltkilder: "{}" });
    await oppdaterKandidat(prisma, id, { toString: 1, constructor: "x", hasOwnProperty: null, __proto__: 2 } as never);
    const etter = await prisma.kandidat.findUniqueOrThrow({ where: { id } });
    expect(etter.id).toBe(id);
    expect(etter.eiendomId).toBeNull();
    expect(JSON.parse(etter.feltkilder)).toEqual({ ...JSON.parse(for_.feltkilder), kjopesum: "bruker" });
    expect(await prisma.kandidat.count()).toBe(1);
  });

  it("tømmer tekstfelt til null og trimmer", async () => {
    const prisma = await createTestDb();
    const { id } = await opprettKandidat(prisma, { utkast: manuell("Testveien 1"), kilde: "manuell", brukerId: null });
    await oppdaterKandidat(prisma, id, { boligtype: "  Enebolig ", notat: "" });
    const rad = await prisma.kandidat.findUniqueOrThrow({ where: { id } });
    expect(rad.boligtype).toBe("Enebolig");
    expect(rad.notat).toBeNull();
  });

  it("avviser ugyldige verdier uten å skrive noe", async () => {
    const prisma = await createTestDb();
    const { id } = await opprettKandidat(prisma, { utkast: manuell("Testveien 1"), kilde: "manuell", brukerId: null });
    const for_ = await prisma.kandidat.findUniqueOrThrow({ where: { id } });

    const tilfeller: Array<[Record<string, string | number | null>, string]> = [
      [{ lopetidAar: 0 }, LOPETID_FEIL],
      [{ lopetidAar: 51 }, LOPETID_FEIL],
      [{ lopetidAar: 2.5 }, LOPETID_FEIL],
      [{ rente: -1 }, PROSENT_FEIL],
      [{ rente: 101 }, PROSENT_FEIL],
      [{ belaaningsgrad: 100.5 }, PROSENT_FEIL],
      [{ belaaningsgrad: Number.NaN }, PROSENT_FEIL],
      [{ laanType: "bolig" }, LAANTYPE_FEIL],
      [{ laanType: null }, LAANTYPE_FEIL],
      [{ kjopesum: -1 }, BELOP_FEIL],
      [{ kjopesum: 1.5 }, BELOP_FEIL],
      [{ omkostninger: 2_147_483_648 }, BELOP_FEIL],
      [{ felleskostMnd: "3000" }, BELOP_FEIL],
      [{ braI: -2 }, HELTALL_FEIL],
      [{ byggeaar: 1957.5 }, HELTALL_FEIL],
      [{ adresse: "  " }, ADRESSE_FEIL],
      [{ adresse: null }, ADRESSE_FEIL],
      // Et gyldig felt sammen med et ugyldig skal heller ikke lagres.
      [{ kjopesum: 2_000_000, rente: 200 }, PROSENT_FEIL],
    ];
    for (const [endring, melding] of tilfeller) {
      await expect(oppdaterKandidat(prisma, id, endring), JSON.stringify(endring)).rejects.toThrow(melding);
    }

    const etter = await prisma.kandidat.findUniqueOrThrow({ where: { id } });
    expect({ ...etter, oppdatert: null }).toEqual({ ...for_, oppdatert: null });
  });

  it("godtar grenseverdier og null", async () => {
    const prisma = await createTestDb();
    const { id } = await opprettKandidat(prisma, { utkast: manuell("Testveien 1"), kilde: "manuell", brukerId: null });
    await oppdaterKandidat(prisma, id, {
      lopetidAar: 50, rente: 0, belaaningsgrad: 100, laanType: "serie", kjopesum: 0, braI: 0, forsikringAar: null,
    });
    const rad = await prisma.kandidat.findUniqueOrThrow({ where: { id } });
    expect(rad).toMatchObject({ lopetidAar: 50, rente: 0, belaaningsgrad: 100, laanType: "serie", kjopesum: 0, braI: 0, forsikringAar: null });
  });

  it("kaster KANDIDAT_FEIL for ukjent kandidat", async () => {
    const prisma = await createTestDb();
    await expect(oppdaterKandidat(prisma, 999, { kjopesum: 1 })).rejects.toThrow(KANDIDAT_FEIL);
  });
});

describe("oppdaterFraUtkast", () => {
  const fraFinn = (fakta: KandidatUtkast["fakta"]): KandidatUtkast => ({ finnkode: "481806339", fakta, mangler: [] });

  it("bevarer det eieren har satt", async () => {
    const prisma = await createTestDb();
    const { id } = await opprettKandidat(prisma, {
      utkast: fraFinn({ adresse: "Kvernhusåkeren 13", prisantydning: 2_490_000, kommunaleAvgAar: 20_410 }),
      kilde: "finn",
      brukerId: null,
    });
    await oppdaterKandidat(prisma, id, { kommunaleAvgAar: 25_000 });

    const { endret } = await oppdaterFraUtkast(prisma, id, fraFinn({
      adresse: "Kvernhusåkeren 13", prisantydning: 2_390_000, kommunaleAvgAar: 20_410,
    }));
    expect(endret).toEqual(["prisantydning"]);
    const { kandidat, feltkilder } = (await hentKandidat(prisma, id))!;
    expect(kandidat.prisantydning).toBe(2_390_000);
    expect(kandidat.kommunaleAvgAar).toBe(25_000);
    expect(feltkilder).toMatchObject({ prisantydning: "finn", kommunaleAvgAar: "bruker" });
    expect(kandidat.hentet).toBeInstanceOf(Date);
  });

  it("lar felt som mangler stå, oppdaterer bilder og merker nye felt som FINN", async () => {
    const prisma = await createTestDb();
    const { id } = await opprettKandidat(prisma, {
      utkast: fraFinn({ adresse: "Testveien 1", braI: 74, bilder: ["https://images.finncdn.no/a.jpg"] }),
      kilde: "finn",
      brukerId: null,
    });
    const { endret } = await oppdaterFraUtkast(prisma, id, fraFinn({
      rom: 3, bilder: ["https://images.finncdn.no/b.jpg"],
    }));
    expect(endret.sort()).toEqual(["bilder", "rom"]);
    const { kandidat, feltkilder } = (await hentKandidat(prisma, id))!;
    expect(kandidat.braI).toBe(74);
    expect(kandidat.adresse).toBe("Testveien 1");
    expect(JSON.parse(kandidat.bilder)).toEqual(["https://images.finncdn.no/b.jpg"]);
    expect(feltkilder.rom).toBe("finn");

    expect((await oppdaterFraUtkast(prisma, id, fraFinn({ rom: 3 }))).endret).toEqual([]);
  });

  it("feiler for ukjent kandidat", async () => {
    const prisma = await createTestDb();
    await expect(oppdaterFraUtkast(prisma, 999, fraFinn({}))).rejects.toThrow(KANDIDAT_FEIL);
  });
});

describe("status og sletting", () => {
  it("setter status, avviser ukjent status, og sletter kandidaten med scenarier", async () => {
    const prisma = await createTestDb();
    const { id } = await opprettKandidat(prisma, { utkast: manuell("Testveien 1"), kilde: "manuell", brukerId: null });

    await settKandidatStatus(prisma, id, "vurderes");
    expect((await prisma.kandidat.findUniqueOrThrow({ where: { id } })).status).toBe("vurderes");
    await expect(settKandidatStatus(prisma, id, "solgt" as never)).rejects.toThrow(STATUS_FEIL);
    await expect(settKandidatStatus(prisma, id, "kjopt")).rejects.toThrow(KJOPT_STATUS_FEIL);
    expect((await prisma.kandidat.findUniqueOrThrow({ where: { id } })).status).toBe("vurderes");
    await expect(settKandidatStatus(prisma, 999, "ny")).rejects.toThrow(KANDIDAT_FEIL);

    await slettKandidat(prisma, id);
    expect(await prisma.kandidat.count()).toBe(0);
    expect(await prisma.scenario.count()).toBe(0);
    await expect(slettKandidat(prisma, id)).rejects.toThrow(KANDIDAT_FEIL);
  });
});

function lagKandidat(felt: Partial<KandidatRad>): KandidatRad {
  return {
    id: 1, kilde: "manuell", finnkode: null, hentet: null, status: "ny", notat: null, tittel: null, adresse: "Testveien 1",
    postnummer: null, poststed: null, lat: null, lng: null, boligtype: null, eieform: null, braI: null, bra: null,
    tomteareal: null, rom: null, soverom: null, byggeaar: null, energimerke: null, beskrivelse: null, bilder: "[]",
    prisantydning: null, kjopesum: null, omkostninger: null, fellesgjeld: null, formuesverdi: null, felleskostMnd: null,
    kommunaleAvgAar: null, eiendomsskattAar: null, forsikringAar: null, annetAar: null, belaaningsgrad: null, rente: null,
    laanType: "annuitet", lopetidAar: null, feltkilder: "{}", opprettetAvId: null, eiendomId: null, planlagtKjop: null,
    opprettet: new Date(), oppdatert: new Date(),
    ...felt,
  };
}

function lagScenario(felt: Partial<ScenarioRad>): ScenarioRad {
  return {
    id: 1, kandidatId: 1, navn: "Oppussing", rekkefolge: 0, strategi: "leie", utenOppussing: false, byggetidMnd: 0, byggetidAuto: false,
    leieUnderOppussingMnd: null, salgstidMnd: 2, verdiEtter: null, leieMnd: null, poster: [], ...felt,
  };
}

describe("oppussingstid og plan", () => {
  it("regner oppussingstiden fra postene, eller bruker den som er skrevet inn", () => {
    const poster = [{ uker: 4 }, { uker: 3 }, { uker: null }];
    expect(byggetidFraPoster(poster)).toBe(1.6);
    expect(byggetidFraPoster([])).toBe(0);
    expect(byggetidFor({ byggetidAuto: true, byggetidMnd: 9, poster })).toBe(1.6);
    expect(byggetidFor({ byggetidAuto: false, byggetidMnd: 9, poster })).toBe(9);
  });

  it("uten oppussing teller verken pakker, oppussingstid eller leie under oppussingen", () => {
    const kandidat = lagKandidat({ prisantydning: 2_000_000 });
    const post = { id: 1, scenarioId: 1, pakkeId: null, navn: "Bad", enhet: "stk", mengde: 1, enhetspris: 250_000, uker: 6 };
    const scenario = lagScenario({ byggetidMnd: 4, leieUnderOppussingMnd: 7_000, poster: [post] });

    const med = tilKalkyleInput(kandidat, scenario, standard).input;
    expect(med).toMatchObject({ byggetidMnd: 4, leieUnderOppussingMnd: 7_000, verdiEtter: 2_250_000 });
    expect(med.poster).toHaveLength(1);

    const uten = tilKalkyleInput(kandidat, { ...scenario, utenOppussing: true }, standard).input;
    expect(uten).toMatchObject({ byggetidMnd: 0, leieUnderOppussingMnd: 0, verdiEtter: 2_000_000 });
    expect(uten.poster).toEqual([]);
    expect(byggetidFor({ utenOppussing: true, byggetidAuto: true, byggetidMnd: 9, poster: [{ uker: 4 }] })).toBe(0);
  });

  it("valget lagres, følger med i en kopi og beholder kryssene", async () => {
    const prisma = await createTestDb();
    const { id } = await opprettKandidat(prisma, { utkast: { finnkode: null, fakta: { adresse: "Testveien 1" }, mangler: [] }, kilde: "manuell", brukerId: null });
    const pakke = await prisma.oppussingspakke.create({ data: { navn: "Testbad", enhet: "stk", enhetspris: 200_000, standardUker: 4 } });
    const scenarioId = (await hentKandidat(prisma, id))!.scenarier[0].id;
    await settScenarioPost(prisma, scenarioId, pakke.id, { mengde: 1, enhetspris: 200_000 });

    await oppdaterScenario(prisma, scenarioId, { utenOppussing: true });
    let s = (await hentKandidat(prisma, id))!.scenarier[0];
    expect(s).toMatchObject({ utenOppussing: true, byggetidMnd: 0 });
    expect(s.kalkyle.oppussing).toBe(0);
    expect(s.poster).toHaveLength(1);

    const kopi = await opprettScenario(prisma, id, "Kopi", scenarioId);
    expect((await hentKandidat(prisma, id))!.scenarier.find((x) => x.id === kopi.id)!.utenOppussing).toBe(true);

    // Slått på igjen teller de samme kryssene som før.
    await oppdaterScenario(prisma, scenarioId, { utenOppussing: false });
    s = (await hentKandidat(prisma, id))!.scenarier[0];
    expect(s.kalkyle.oppussing).toBe(200_000);
    expect(s.byggetidMnd).toBe(0.9);

    await expect(oppdaterScenario(prisma, scenarioId, { utenOppussing: "ja" as never })).rejects.toThrow(OPPUSSINGSVALG_FEIL);
  });

  it("tar salgstiden med i kalkylen bare når boligen skal selges", () => {
    const kandidat = lagKandidat({ prisantydning: 2_000_000 });
    const scenario = lagScenario({ byggetidMnd: 2, salgstidMnd: 3, leieUnderOppussingMnd: 7_000 });
    const leie = tilKalkyleInput(kandidat, { ...scenario, strategi: "leie" }, standard).input;
    const salg = tilKalkyleInput(kandidat, { ...scenario, strategi: "salg" }, standard).input;
    expect(leie).toMatchObject({ byggetidMnd: 2, ventetidMnd: 0, leieUnderOppussingMnd: 7_000 });
    expect(salg).toMatchObject({ byggetidMnd: 2, ventetidMnd: 3 });
  });

  it("lagrer plan, tider og leie under oppussingen", async () => {
    const prisma = await createTestDb();
    const { id } = await opprettKandidat(prisma, { utkast: { finnkode: null, fakta: { adresse: "Testveien 1" }, mangler: [] }, kilde: "manuell", brukerId: null });
    const pakke = await prisma.oppussingspakke.create({ data: { navn: "Testbad", enhet: "stk", enhetspris: 200_000, standardUker: 4 } });
    const scenarioId = (await hentKandidat(prisma, id))!.scenarier[0].id;

    // En ny post får pakkens standardtid, og oppussingstiden følger summen.
    await settScenarioPost(prisma, scenarioId, pakke.id, { mengde: 1, enhetspris: 200_000 });
    let s = (await hentKandidat(prisma, id))!.scenarier[0];
    expect(s.poster[0].uker).toBe(4);
    expect(s).toMatchObject({ strategi: "leie", byggetidAuto: true, byggetidMnd: 0.9, byggetidFraPakker: 0.9 });

    // Endret pris rører ikke tiden; en egen tid erstatter standarden.
    await settScenarioPost(prisma, scenarioId, pakke.id, { mengde: 1, enhetspris: 250_000 });
    expect((await hentKandidat(prisma, id))!.scenarier[0].poster[0].uker).toBe(4);
    await settScenarioPost(prisma, scenarioId, pakke.id, { mengde: 1, enhetspris: 250_000, uker: 8 });
    expect((await hentKandidat(prisma, id))!.scenarier[0].byggetidMnd).toBe(1.8);
    await expect(settScenarioPost(prisma, scenarioId, pakke.id, { mengde: 1, enhetspris: 1, uker: -1 })).rejects.toThrow(UKER_FEIL);

    await oppdaterScenario(prisma, scenarioId, { strategi: "salg", byggetidMnd: 5, salgstidMnd: 1.5, leieUnderOppussingMnd: 6_000, verdiEtter: 3_000_000 });
    s = (await hentKandidat(prisma, id))!.scenarier[0];
    expect(s).toMatchObject({ strategi: "salg", byggetidAuto: false, byggetidMnd: 5, byggetidFraPakker: 1.8, salgstidMnd: 1.5, leieUnderOppussingMnd: 6_000 });
    expect(s.input.ventetidMnd).toBe(1.5);

    // Tom oppussingstid går tilbake til summen av pakkene.
    await oppdaterScenario(prisma, scenarioId, { byggetidMnd: null });
    expect((await hentKandidat(prisma, id))!.scenarier[0]).toMatchObject({ byggetidAuto: true, byggetidMnd: 1.8 });

    await expect(oppdaterScenario(prisma, scenarioId, { strategi: "bytte" as never })).rejects.toThrow(STRATEGI_FEIL);

    // En kopi tar med hele oppsettet.
    const kopi = await opprettScenario(prisma, id, "Kopi", scenarioId);
    const kopiert = (await hentKandidat(prisma, id))!.scenarier.find((x) => x.id === kopi.id)!;
    expect(kopiert).toMatchObject({ strategi: "salg", salgstidMnd: 1.5, leieUnderOppussingMnd: 6_000 });
    expect(kopiert.poster[0].uker).toBe(8);
  });

  it("lagrer kjøpsmåneden", async () => {
    const prisma = await createTestDb();
    const { id } = await opprettKandidat(prisma, { utkast: { finnkode: null, fakta: { adresse: "Testveien 1" }, mangler: [] }, kilde: "manuell", brukerId: null });
    await settPlanlagtKjop(prisma, id, "2027-03");
    expect((await prisma.kandidat.findUniqueOrThrow({ where: { id } })).planlagtKjop?.toISOString().slice(0, 7)).toBe("2027-03");
    await expect(settPlanlagtKjop(prisma, id, "2027-13")).rejects.toThrow(KJOPSMANED_FEIL);
    await expect(settPlanlagtKjop(prisma, 9999, "2027-03")).rejects.toThrow(KANDIDAT_FEIL);
    await settPlanlagtKjop(prisma, id, null);
    expect((await prisma.kandidat.findUniqueOrThrow({ where: { id } })).planlagtKjop).toBeNull();
  });
});

describe("tilKalkyleInput", () => {
  it("tilKalkyleInput gjetter leie og verdi når de mangler", () => {
    const kandidat = lagKandidat({ braI: 74, prisantydning: 2_490_000 });
    const post = { id: 1, scenarioId: 1, pakkeId: 1, navn: "Kjøkken", enhet: "fast", mengde: 1, enhetspris: 100_000, uker: null };

    const gjettet = tilKalkyleInput(kandidat, lagScenario({ poster: [post] }), standard);
    expect(gjettet.input.leieMnd).toBe(14_800);
    expect(gjettet.input.verdiEtter).toBe(2_590_000);
    expect(gjettet.leieGjettet).toBe(true);
    expect(gjettet.verdiEtterGjettet).toBe(true);
    expect(gjettet.input.kjopesum).toBe(2_490_000);
    expect(gjettet.input.laan).toEqual({ belop: Math.round(2_490_000 * 0.85), rente: 5.5, type: "annuitet", lopetidAar: 25 });

    const satt = tilKalkyleInput(kandidat, lagScenario({ poster: [post], leieMnd: 16_000 }), standard);
    expect(satt.input.leieMnd).toBe(16_000);
    expect(satt.leieGjettet).toBe(false);
  });

  it("bruker kandidatens egne tall foran standard og summerer løpende kostnader", () => {
    const kandidat = lagKandidat({
      prisantydning: 2_490_000, kjopesum: 2_000_000, belaaningsgrad: 60, rente: 4, lopetidAar: 20, laanType: "serie",
      felleskostMnd: 1000, kommunaleAvgAar: 20_000, eiendomsskattAar: 4000, forsikringAar: 6000, annetAar: null, omkostninger: 50_000,
    });
    const { input, verdiEtterGjettet } = tilKalkyleInput(kandidat, lagScenario({ verdiEtter: 3_000_000, byggetidMnd: 3 }), standard);
    expect(input.kjopesum).toBe(2_000_000);
    expect(input.laan).toEqual({ belop: 1_200_000, rente: 4, type: "serie", lopetidAar: 20 });
    expect(input.lopendePerAar).toBe(12_000 + 20_000 + 4000 + 6000);
    expect(input.omkostninger).toBe(50_000);
    expect(input.verdiEtter).toBe(3_000_000);
    expect(input.byggetidMnd).toBe(3);
    expect(verdiEtterGjettet).toBe(false);
  });

  it("tilKalkyleInput tåler en kandidat uten noen tall", () => {
    const { input } = tilKalkyleInput(lagKandidat({}), lagScenario({}), standard);
    expect(input.kjopesum).toBe(0);
    expect(input.leieMnd).toBe(0);
    expect(() => beregnKalkyle(input)).not.toThrow();
  });
});

describe("grunnlag fra hentKandidat", () => {
  it("gir kjøpesum, løpende kostnader og lån slik kalkylen bruker dem", async () => {
    const prisma = await createTestDb();
    const { id } = await opprettKandidat(prisma, { utkast: manuell("Testveien 1"), kilde: "manuell", brukerId: null });
    await oppdaterKandidat(prisma, id, {
      prisantydning: 2_490_000, belaaningsgrad: 60, felleskostMnd: 1000, kommunaleAvgAar: 20_000,
      eiendomsskattAar: 4000, forsikringAar: 6000,
    });
    const hentet = (await hentKandidat(prisma, id))!;
    expect(hentet.grunnlag).toEqual({ kjopesum: 2_490_000, lopendePerAar: 42_000, laan: 1_494_000 });
    expect(hentet.scenarier[0].kalkyle.laan).toBe(hentet.grunnlag.laan);

    const kandidat = await prisma.kandidat.findUniqueOrThrow({ where: { id } });
    const { input } = tilKalkyleInput(kandidat, lagScenario({}), standard);
    expect(input.lopendePerAar).toBe(42_000);
  });
});

describe("manglendeKostnadsfelt", () => {
  it("selveier og ukjent eieform: omkostninger og kommunale avgifter må være satt", () => {
    expect(manglendeKostnadsfelt(lagKandidat({}))).toEqual(["omkostninger", "kommunaleAvgAar"]);
    expect(manglendeKostnadsfelt(lagKandidat({ eieform: "Selveier", omkostninger: 63_340 }))).toEqual(["kommunaleAvgAar"]);
    // Fellesgjeld, felleskostnader og eiendomsskatt finnes ikke for alle selveierboliger.
    expect(manglendeKostnadsfelt(lagKandidat({ eieform: "Selveier", omkostninger: 63_340, kommunaleAvgAar: 20_410 }))).toEqual([]);
  });

  it("andel og aksje: omkostninger, fellesgjeld og felleskostnader må være satt", () => {
    expect(manglendeKostnadsfelt(lagKandidat({ eieform: "Andel" }))).toEqual(["omkostninger", "fellesgjeld", "felleskostMnd"]);
    expect(manglendeKostnadsfelt(lagKandidat({ eieform: "Aksje", omkostninger: 1_090, fellesgjeld: 100_931 }))).toEqual(["felleskostMnd"]);
    // Kommunale avgifter ligger i felleskostnadene og kreves ikke.
    expect(manglendeKostnadsfelt(lagKandidat({ eieform: "Andel", omkostninger: 1_090, fellesgjeld: 100_931, felleskostMnd: 6_418 }))).toEqual([]);
  });

  it("0 er en verdi, og forsikring og annet er valgfrie", () => {
    const kandidat = lagKandidat({ omkostninger: 0, kommunaleAvgAar: 0, forsikringAar: null, annetAar: null });
    expect(manglendeKostnadsfelt(kandidat)).toEqual([]);
  });
});

describe("scenarier", () => {
  it("settScenarioPost legger til, endrer og fjerner et kryss", async () => {
    const prisma = await createTestDb();
    const pakke = await nyPakke(prisma);
    const { id } = await opprettKandidat(prisma, { utkast: manuell("Testveien 1"), kilde: "manuell", brukerId: null });
    const scenarioId = (await hentKandidat(prisma, id))!.scenarier[0].id;

    await settScenarioPost(prisma, scenarioId, pakke.id, { mengde: 10, enhetspris: 12_000 });
    let poster = (await hentKandidat(prisma, id))!.scenarier[0].poster;
    expect(poster).toEqual([expect.objectContaining({ pakkeId: pakke.id, navn: "Kjøkken", enhet: "m2", mengde: 10, enhetspris: 12_000 })]);
    expect((await hentKandidat(prisma, id))!.scenarier[0].kalkyle.oppussing).toBe(120_000);

    await settScenarioPost(prisma, scenarioId, pakke.id, { mengde: 12, enhetspris: 12_000 });
    poster = (await hentKandidat(prisma, id))!.scenarier[0].poster;
    expect(poster).toHaveLength(1);
    expect(poster[0].mengde).toBe(12);

    await settScenarioPost(prisma, scenarioId, pakke.id, null);
    expect((await hentKandidat(prisma, id))!.scenarier[0].poster).toEqual([]);
  });

  it("settScenarioPost avviser ugyldig mengde og pris, ukjent pakke og ukjent scenario", async () => {
    const prisma = await createTestDb();
    const pakke = await nyPakke(prisma);
    const { id } = await opprettKandidat(prisma, { utkast: manuell("Testveien 1"), kilde: "manuell", brukerId: null });
    const scenarioId = (await hentKandidat(prisma, id))!.scenarier[0].id;

    await expect(settScenarioPost(prisma, scenarioId, pakke.id, { mengde: 0, enhetspris: 1 })).rejects.toThrow(MENGDE_FEIL);
    await expect(settScenarioPost(prisma, scenarioId, pakke.id, { mengde: Infinity, enhetspris: 1 })).rejects.toThrow(MENGDE_FEIL);
    await expect(settScenarioPost(prisma, scenarioId, pakke.id, { mengde: 1, enhetspris: -1 })).rejects.toThrow(ENHETSPRIS_FEIL);
    await expect(settScenarioPost(prisma, scenarioId, pakke.id, { mengde: 1, enhetspris: 0.5 })).rejects.toThrow(ENHETSPRIS_FEIL);
    await expect(settScenarioPost(prisma, scenarioId, 999, { mengde: 1, enhetspris: 1 })).rejects.toThrow(PAKKE_FEIL);
    await expect(settScenarioPost(prisma, 999, pakke.id, { mengde: 1, enhetspris: 1 })).rejects.toThrow(SCENARIO_FEIL);
    expect(await prisma.scenarioPost.count()).toBe(0);
  });

  it("slettScenarioPost fjerner en post hvis pakke er slettet", async () => {
    const prisma = await createTestDb();
    const pakke = await nyPakke(prisma);
    const { id } = await opprettKandidat(prisma, { utkast: manuell("Testveien 1"), kilde: "manuell", brukerId: null });
    const scenarioId = (await hentKandidat(prisma, id))!.scenarier[0].id;
    await settScenarioPost(prisma, scenarioId, pakke.id, { mengde: 1, enhetspris: 1000 });
    await prisma.oppussingspakke.delete({ where: { id: pakke.id } });

    const [post] = (await hentKandidat(prisma, id))!.scenarier[0].poster;
    expect(post).toMatchObject({ pakkeId: null, navn: "Kjøkken" });
    await slettScenarioPost(prisma, post.id);
    expect(await prisma.scenarioPost.count()).toBe(0);
    await expect(slettScenarioPost(prisma, post.id)).rejects.toThrow(SCENARIO_FEIL);
  });

  it("opprettScenario kopierer poster, byggetid, verdi og leie, og oppdaterScenario validerer", async () => {
    const prisma = await createTestDb();
    const pakke = await nyPakke(prisma);
    const { id } = await opprettKandidat(prisma, { utkast: manuell("Testveien 1"), kilde: "manuell", brukerId: null });
    const forsteId = (await hentKandidat(prisma, id))!.scenarier[0].id;
    await settScenarioPost(prisma, forsteId, pakke.id, { mengde: 10, enhetspris: 12_000 });
    await oppdaterScenario(prisma, forsteId, { byggetidMnd: 2, verdiEtter: 2_900_000, leieMnd: 14_000 });

    const kopi = await opprettScenario(prisma, id, "Kopi", forsteId);
    const tomt = await opprettScenario(prisma, id, "  Tomt  ");
    const scenarier = (await hentKandidat(prisma, id))!.scenarier;
    expect(scenarier.map((s) => s.navn)).toEqual(["Oppussing", "Kopi", "Tomt"]);
    const kopiert = scenarier.find((s) => s.id === kopi.id)!;
    expect(kopiert).toMatchObject({ byggetidMnd: 2, verdiEtter: 2_900_000, verdiEtterGjettet: false, leieMnd: 14_000, leieGjettet: false });
    expect(kopiert.poster).toEqual([expect.objectContaining({ pakkeId: pakke.id, mengde: 10, enhetspris: 12_000 })]);
    expect(scenarier.find((s) => s.id === tomt.id)!.poster).toEqual([]);

    await expect(opprettScenario(prisma, id, "")).rejects.toThrow(SCENARIONAVN_FEIL);
    await expect(opprettScenario(prisma, 999, "X")).rejects.toThrow(KANDIDAT_FEIL);
    const annen = await opprettKandidat(prisma, { utkast: manuell("Annen vei 2"), kilde: "manuell", brukerId: null });
    await expect(opprettScenario(prisma, annen.id, "X", forsteId)).rejects.toThrow(SCENARIO_FEIL);

    await expect(oppdaterScenario(prisma, forsteId, { byggetidMnd: 121 })).rejects.toThrow(BYGGETID_FEIL);
    await expect(oppdaterScenario(prisma, forsteId, { byggetidMnd: -1 })).rejects.toThrow(BYGGETID_FEIL);
    await expect(oppdaterScenario(prisma, forsteId, { verdiEtter: -5 })).rejects.toThrow(BELOP_FEIL);
    await expect(oppdaterScenario(prisma, forsteId, { leieMnd: 10.5 })).rejects.toThrow(BELOP_FEIL);
    await expect(oppdaterScenario(prisma, forsteId, { navn: "x".repeat(101) })).rejects.toThrow(SCENARIONAVN_FEIL);
    await expect(oppdaterScenario(prisma, 999, { navn: "X" })).rejects.toThrow(SCENARIO_FEIL);

    await oppdaterScenario(prisma, forsteId, { verdiEtter: null, leieMnd: null, navn: "Kun kjøkken" });
    const oppdatert = (await hentKandidat(prisma, id))!.scenarier[0];
    expect(oppdatert).toMatchObject({ navn: "Kun kjøkken", byggetidMnd: 2, verdiEtterGjettet: true, leieGjettet: true });
  });

  it("slettScenario nekter å fjerne det siste scenariet", async () => {
    const prisma = await createTestDb();
    const { id } = await opprettKandidat(prisma, { utkast: manuell("Testveien 1"), kilde: "manuell", brukerId: null });
    const forsteId = (await hentKandidat(prisma, id))!.scenarier[0].id;
    const andre = await opprettScenario(prisma, id, "Total");

    await slettScenario(prisma, forsteId);
    expect((await hentKandidat(prisma, id))!.scenarier.map((s) => s.id)).toEqual([andre.id]);
    await expect(slettScenario(prisma, andre.id)).rejects.toThrow(SISTE_SCENARIO_FEIL);
    await expect(slettScenario(prisma, forsteId)).rejects.toThrow(SCENARIO_FEIL);
    expect(await prisma.scenario.count()).toBe(1);
  });
});

describe("hentKandidatliste", () => {
  it("hentKandidatliste skjuler forkastede og velger scenariet med høyest netto yield", async () => {
    const prisma = await createTestDb();
    const a = await opprettKandidat(prisma, { utkast: { finnkode: null, fakta: { adresse: "A", prisantydning: 2_000_000, braI: 70 }, mangler: [] }, kilde: "manuell", brukerId: null });
    const b = await opprettKandidat(prisma, { utkast: manuell("B"), kilde: "manuell", brukerId: null });
    await settKandidatStatus(prisma, b.id, "forkastet");

    const forsteId = (await hentKandidat(prisma, a.id))!.scenarier[0].id;
    await oppdaterScenario(prisma, forsteId, { leieMnd: 10_000 });
    const bedre = await opprettScenario(prisma, a.id, "Høy leie");
    await oppdaterScenario(prisma, bedre.id, { leieMnd: 20_000 });
    await opprettScenario(prisma, a.id, "Lav leie").then((s) => oppdaterScenario(prisma, s.id, { leieMnd: 5000 }));

    const liste = await hentKandidatliste(prisma);
    expect(liste.map((r) => r.kandidat.adresse)).toEqual(["A"]);
    expect(liste[0].beste?.id).toBe(bedre.id);

    expect((await hentKandidatliste(prisma, { status: "alle" })).map((r) => r.kandidat.adresse).sort()).toEqual(["A", "B"]);
    const forkastede = await hentKandidatliste(prisma, { status: "forkastet" });
    expect(forkastede.map((r) => r.kandidat.adresse)).toEqual(["B"]);
    // Uten tall har B ingen netto yield; da velges første scenario.
    expect(forkastede[0].beste?.navn).toBe("Oppussing");
  });
});

describe("egne kostnader", () => {
  it("legges i alle scenarier, teller i kalkylen og tiden, og kan endres og fjernes per scenario", async () => {
    const prisma = await createTestDb();
    const { id } = await opprettKandidat(prisma, { utkast: { finnkode: null, fakta: { adresse: "Testveien 1", prisantydning: 2_000_000 }, mangler: [] }, kilde: "manuell", brukerId: null });
    const forste = (await hentKandidat(prisma, id))!.scenarier[0].id;
    const andre = (await opprettScenario(prisma, id, "Annet")).id;

    await leggTilEgenPost(prisma, id, "  Container ", { belop: 25_000, uker: 1 });
    let scenarier = (await hentKandidat(prisma, id))!.scenarier;
    for (const s of scenarier) {
      expect(s.poster).toMatchObject([{ pakkeId: null, navn: "Container", enhet: "egen", mengde: 1, enhetspris: 25_000, uker: 1 }]);
      expect(s.kalkyle.oppussing).toBe(25_000);
      expect(s.byggetidFraPakker).toBe(0.2);
    }
    await expect(leggTilEgenPost(prisma, id, "Container", { belop: 1 })).rejects.toThrow(EGEN_FINNES_FEIL);
    await expect(leggTilEgenPost(prisma, id, " ", { belop: 1 })).rejects.toThrow(EGEN_NAVN_FEIL);
    await expect(leggTilEgenPost(prisma, id, "Rigg", { belop: 1.5 })).rejects.toThrow(ENHETSPRIS_FEIL);

    // Endret beløp i ett scenario rører ikke tiden eller det andre scenariet.
    await settEgenPost(prisma, forste, "Container", { belop: 40_000 });
    await settEgenPost(prisma, andre, "Container", null);
    scenarier = (await hentKandidat(prisma, id))!.scenarier;
    expect(scenarier.find((s) => s.id === forste)!.poster).toMatchObject([{ enhetspris: 40_000, uker: 1 }]);
    expect(scenarier.find((s) => s.id === andre)!.poster).toEqual([]);

    // Krysset på igjen, og en ny kostnad legges bare der den mangler.
    await settEgenPost(prisma, andre, "Container", { belop: 40_000, uker: 1 });
    await settEgenPost(prisma, forste, "Rigg", { belop: 5_000 });
    await leggTilEgenPost(prisma, id, "Rigg", { belop: 9_000 });
    scenarier = (await hentKandidat(prisma, id))!.scenarier;
    expect(scenarier.find((s) => s.id === forste)!.kalkyle.oppussing).toBe(45_000);
    expect(scenarier.find((s) => s.id === andre)!.kalkyle.oppussing).toBe(49_000);
    await expect(settEgenPost(prisma, 9999, "Rigg", { belop: 1 })).rejects.toThrow(SCENARIO_FEIL);
  }, 60_000);
});
