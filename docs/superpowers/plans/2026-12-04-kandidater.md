# Kandidater Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** En modul i `/admin/kandidater` der eierne limer inn en FINN-lenke, får en bolig ferdig utfylt, og sammenligner oppussingsscenarier med nøkkeltall for utleie og salg.

**Architecture:** Egne tabeller (Kandidat, Scenario, ScenarioPost, Oppussingspakke) ved siden av `Bolig`. En ren regnemotor (`lib/kalkyle.ts`) som gjenbruker `beregnLaan` fra `lib/okonomi.ts`. Datakilder er rene tolkefunksjoner som alle gir samme `KandidatUtkast`, så nye kilder kan legges til uten å røre kalkyle eller skjermbilder.

**Tech Stack:** Next.js 16.2 (App Router, server actions), Prisma 7 + libsql, NextAuth v4, Tailwind v4, vitest.

**Spec:** `docs/superpowers/specs/2026-12-04-kandidater-design.md`

## Global Constraints

- Les relevant side i `node_modules/next/dist/docs/` før du skriver Next.js-kode (`AGENTS.md`).
- Arbeid i worktree `.claude/worktrees/kandidater` (branch `kandidater`). Første gang: kopier `.env` fra `.claude/worktrees/darkmode`, kjør `npm ci` og `npx prisma generate`.
- Migrasjoner skrives for hånd som SQL i `prisma/migrations/<tidsstempel>_<navn>/migration.sql`, i samme stil som `20261129122811_oppgaver`. Aldri `prisma migrate reset`. Testdatabasen (`tests/helpers/testDb.ts`) kjører `prisma migrate deploy`, så migrasjonen må stemme med `schema.prisma`.
- Ingenting kjøres mot produksjon i denne planen.
- Pengebeløp er hele kroner som `Int`, som i `Laan` og `Okonomipost`. Prosenter er `Float`.
- Alle server actions starter med `krevInnlogget()` og returnerer `HandlingResultat`, som i `app/admin/(protected)/boliger/[id]/okonomi/actions.ts`.
- All tekst brukeren ser er norsk bokmål. Ingen tankestreker (—) i tekst.
- Skjermbilder bruker CSS-variablene `var(--card)`, `var(--border)`, `var(--foreground)`, `var(--muted)` slik at mørk modus virker.
- Et tall som er gjettet skal vises annerledes enn et tall som er hentet eller satt av en eier (etikett «gjettet», «FINN», «standard»).
- FINN hentes bare når en innlogget eier ber om det, én annonse per forespørsel. Ingen køer, sløyfer eller planlagte jobber mot FINN.
- Annonsebilder lagres bare som adresser og vises bare i admin. De kopieres aldri til `Bolig.bilder`.
- Kjør `npx vitest run`, `npx tsc --noEmit` og `npm run lint` før hver commit.

## Review Focus

1. **Annonser som mangler felt** (ingen felleskostnader, ingen energimerke, borettslag med fellesgjeld): tolkeren gir et delvis utkast og en `mangler`-liste, og kaster aldri. Test i Task 5.
2. **Norske tallformater** (`2 490 000 kr` med hardt mellomrom, `20 410 kr per år`, `74 m² (BRA-i)`, `1 574,-`): tolkes til riktige heltall. Test i Task 5.
3. **Tomme eller null-grunnlag i kalkylen** (kjøpesum 0, leie 0, 100 % belåning, ingen pakker): nøkkeltall blir `null`, aldri `NaN` eller `Infinity`. Test i Task 2.
4. **Samme finnkode lagt inn to ganger**, også samtidig av to eiere: det blir én kandidat, og den andre får den eksisterende tilbake. Test i Task 4.
5. **Lenker som ikke er FINN** (`https://finn.no.evil.com/?finnkode=1`, `http://localhost/?finnkode=1`, `javascript:`): avvises uten at noe hentes. Test i Task 6.

---

### Task 1: Datamodell og migrasjon

**Files:**
- Modify: `prisma/schema.prisma`
- Create: `prisma/migrations/20261204190000_kandidater/migration.sql`
- Test: `lib/kandidat/modell.test.ts`

**Interfaces:**
- Produces: Prisma-modellene under, med akkurat disse feltnavnene.

```prisma
model Kandidat {
  id               Int       @id @default(autoincrement())
  kilde            String    @default("manuell")   // finn | manuell
  finnkode         String?   @unique
  hentet           DateTime?
  status           String    @default("ny")        // ny | vurderes | bud_lagt | forkastet | kjopt
  notat            String?
  tittel           String?
  adresse          String
  postnummer       String?
  poststed         String?
  lat              Float?
  lng              Float?
  boligtype        String?
  eieform          String?
  braI             Int?
  bra              Int?
  tomteareal       Int?
  rom              Int?
  soverom          Int?
  byggeaar         Int?
  energimerke      String?
  beskrivelse      String?
  bilder           String    @default("[]")        // JSON string[]
  prisantydning    Int?
  kjopesum         Int?                             // null = bruk prisantydning
  omkostninger     Int?
  fellesgjeld      Int?
  formuesverdi     Int?
  felleskostMnd    Int?
  kommunaleAvgAar  Int?
  eiendomsskattAar Int?
  forsikringAar    Int?
  annetAar         Int?
  belaaningsgrad   Float?                           // null = standard
  rente            Float?                           // null = standard
  laanType         String    @default("annuitet")
  lopetidAar       Int?                             // null = standard
  feltkilder       String    @default("{}")        // JSON { [felt]: "finn" | "bruker" }
  opprettetAvId    Int?
  eiendomId        Int?      @unique
  opprettet        DateTime  @default(now())
  oppdatert        DateTime  @updatedAt
  scenarier        Scenario[]
}

model Scenario {
  id          Int      @id @default(autoincrement())
  kandidatId  Int
  kandidat    Kandidat @relation(fields: [kandidatId], references: [id], onDelete: Cascade)
  navn        String
  rekkefolge  Int      @default(0)
  byggetidMnd Float    @default(0)
  verdiEtter  Int?     // null = gjettet
  leieMnd     Int?     // null = gjettet
  poster      ScenarioPost[]
}

model ScenarioPost {
  id         Int      @id @default(autoincrement())
  scenarioId Int
  scenario   Scenario @relation(fields: [scenarioId], references: [id], onDelete: Cascade)
  pakkeId    Int?
  pakke      Oppussingspakke? @relation(fields: [pakkeId], references: [id], onDelete: SetNull)
  navn       String
  enhet      String
  mengde     Float
  enhetspris Int
  @@unique([scenarioId, pakkeId])
}

model Oppussingspakke {
  id             Int     @id @default(autoincrement())
  navn           String
  enhet          String  // m2 | stk | lm | fast
  enhetspris     Int
  standardMengde Float?  // brukes når mengdeFraAreal er false
  mengdeFraAreal Boolean @default(false)  // true = boligens BRA-i
  rekkefolge     Int     @default(0)
  aktiv          Boolean @default(true)
  poster         ScenarioPost[]
}
```

`Innstilling` får nye kolonner med disse standardverdiene: `kalkyleRente Float @default(5.5)`, `kalkyleBelaaningsgrad Float @default(85)`, `kalkyleLopetidAar Int @default(25)`, `kalkyleSalgskostnadProsent Float @default(2.5)`, `kalkyleSkattProsent Float @default(22)`, `kalkyleLedighetProsent Float @default(5)`, `kalkyleVedlikeholdProsent Float @default(5)`, `kalkyleLeiePerM2 Int @default(200)`.

`Kandidat.eiendomId` og `opprettetAvId` er rene tallfelt uten relasjon, slik at sletting av eiendom eller bruker ikke blokkeres av kandidater.

- [ ] **Step 1: Skriv testen som feiler**

`lib/kandidat/modell.test.ts`, med `createTestDb()`:
- `oppretter kandidat med scenario og post, og sletting av kandidaten fjerner begge`: opprett `Kandidat { adresse: "Testveien 1" }` med ett scenario og én post; `prisma.kandidat.delete` etterlater 0 rader i `scenario` og `scenarioPost`.
- `to kandidater kan ikke ha samme finnkode`: andre `create` med `finnkode: "123"` avvises med Prisma-kode `P2002`.
- `Innstilling får kalkylestandarder`: `prisma.innstilling.create({ data: { id: 1 } })` gir `kalkyleRente: 5.5`, `kalkyleBelaaningsgrad: 85`, `kalkyleSkattProsent: 22`, `kalkyleLeiePerM2: 200`.

- [ ] **Step 2: Kjør** `npx vitest run lib/kandidat/modell.test.ts`. Forventet: FAIL (modellene finnes ikke).
- [ ] **Step 3: Oppdater `schema.prisma`, skriv `migration.sql`** (CREATE TABLE for de fire tabellene, unike indekser, `ALTER TABLE "Innstilling" ADD COLUMN` for de åtte kolonnene), og kjør `npx prisma generate`.
- [ ] **Step 4: Kjør** `npx vitest run lib/kandidat/modell.test.ts` og `npx prisma migrate diff --from-migrations prisma/migrations --to-schema prisma/schema.prisma --exit-code`. Forventet: PASS og ingen forskjell. (Sjekk `npx prisma migrate diff --help` for riktige flagg i Prisma 7.)
- [ ] **Step 5: Commit** `Kandidater: datamodell og migrasjon`.

---

### Task 2: Regnemotoren

**Files:**
- Create: `lib/kalkyle.ts`
- Test: `lib/kalkyle.test.ts`

**Interfaces:**
- Consumes: `beregnLaan`, `type LaanType` fra `lib/okonomi.ts`; `rundTilOre` fra `lib/penger.ts`.
- Produces:

```ts
export type KalkyleInput = {
  kjopesum: number; omkostninger: number; fellesgjeld: number;
  lopendePerAar: number;            // felleskost × 12 + kommunale avg. + eiendomsskatt + forsikring + annet
  laan: { belop: number; rente: number; type: LaanType; lopetidAar: number };
  poster: Array<{ mengde: number; enhetspris: number }>;
  byggetidMnd: number; verdiEtter: number; leieMnd: number;
  salgskostnadProsent: number; skattProsent: number; ledighetProsent: number; vedlikeholdProsent: number;
};
export type Kalkyle = {
  oppussing: number; baerekostnad: number; totalinvestering: number; laan: number; egenkapital: number;
  leie: { bruttoYield: number | null; nettoYield: number | null; kontantstromMnd: number; egenkapitalavkastning: number | null };
  salg: { fortjenesteForSkatt: number; skatt: number; fortjeneste: number; egenkapitalavkastning: number | null; verdiPerOppussingskrone: number | null };
};
export function beregnKalkyle(input: KalkyleInput): Kalkyle;
export type Stresstest = { rente: Kalkyle; oppussing: Kalkyle; leie: Kalkyle };
export function beregnStresstest(input: KalkyleInput): Stresstest;  // rente +2 prosentpoeng, oppussing +20 %, leie −10 %
```

Regler:
- `oppussing` = sum av `mengde × enhetspris`.
- Renter og avdrag per måned er første termin: `beregnLaan({...laan, startDato: "2000-01-01", termingebyr: 0}, "2000-01-01")`.
- `baerekostnad` = (renter per måned + `lopendePerAar / 12`) × `byggetidMnd`.
- `totalinvestering` = kjøpesum + omkostninger + fellesgjeld + oppussing + bærekostnad.
- `egenkapital` = totalinvestering − lån − fellesgjeld (aldri under 0).
- Årsleie = `leieMnd × 12`. Vedlikehold = `vedlikeholdProsent` av årsleie. Årlig netto = årsleie × (1 − ledighet) − `lopendePerAar` − vedlikehold.
- `bruttoYield` = årsleie / totalinvestering. `nettoYield` = årlig netto / totalinvestering.
- `kontantstromMnd` = årlig netto / 12 − renter − avdrag.
- `leie.egenkapitalavkastning` = (årlig netto − renter × 12) / egenkapital.
- `fortjenesteForSkatt` = verdiEtter − verdiEtter × salgskostnad − (totalinvestering − fellesgjeld). Fellesgjelden er med i `totalinvestering` for yield, men kjøper overtar den ved salg og verdiEtter er pris uten fellesgjeld, så fortjenesten regnes mot eierens egen utlegg. `skatt` = `skattProsent` av fortjenesten når den er positiv, ellers 0.
- `salg.egenkapitalavkastning` = fortjeneste etter skatt / egenkapital.
- `verdiPerOppussingskrone` = (verdiEtter − kjøpesum) / oppussing, to desimaler.
- Prosenter avrundes til én desimal. Nevner ≤ 0 gir `null`. Kronebeløp avrundes med `rundTilOre`.

- [ ] **Step 1: Skriv testene som feiler**

```ts
const grunn: KalkyleInput = {
  kjopesum: 2_000_000, omkostninger: 50_000, fellesgjeld: 0, lopendePerAar: 24_000,
  laan: { belop: 1_700_000, rente: 6, type: "avdragsfri", lopetidAar: 25 },
  poster: [{ mengde: 10, enhetspris: 12_000 }, { mengde: 70, enhetspris: 1_000 }],
  byggetidMnd: 2, verdiEtter: 2_600_000, leieMnd: 15_000,
  salgskostnadProsent: 2.5, skattProsent: 22, ledighetProsent: 5, vedlikeholdProsent: 5,
};

it("regner investering, utleie og salg for et kjent eksempel", () => {
  expect(beregnKalkyle(grunn)).toEqual({
    oppussing: 190_000, baerekostnad: 21_000, totalinvestering: 2_261_000, laan: 1_700_000, egenkapital: 561_000,
    leie: { bruttoYield: 8.0, nettoYield: 6.1, kontantstromMnd: 3_000, egenkapitalavkastning: 6.4 },
    salg: { fortjenesteForSkatt: 274_000, skatt: 60_280, fortjeneste: 213_720, egenkapitalavkastning: 38.1, verdiPerOppussingskrone: 3.16 },
  });
});
```

Flere tester:
- `annuitetslån trekker avdrag fra kontantstrømmen`: samme input med `type: "annuitet"` gir lavere `kontantstromMnd` enn 3 000 og uendret `nettoYield`.
- `fellesgjeld øker investeringen men ikke egenkapitalbehovet, og regnes ikke som kostnad ved salg`: `fellesgjeld: 300_000` gir `totalinvestering: 2_561_000` og `egenkapital: 561_000`; `salg.fortjenesteForSkatt: 274_000`, `salg.skatt: 60_280`, `salg.fortjeneste: 213_720` og `salg.egenkapitalavkastning: 38.1` (som uten fellesgjeld), mens `leie.bruttoYield` og `leie.nettoYield` blir lavere enn uten.
- `tap gir ingen skatt`: `verdiEtter: 2_000_000` gir `skatt: 0` og negativ `fortjeneste`.
- `tomt grunnlag gir null og aldri NaN` (Review Focus 3): kjøpesum 0, omkostninger 0, ingen poster, leie 0, lån 0, byggetid 0 gir `bruttoYield`, `nettoYield`, begge `egenkapitalavkastning` og `verdiPerOppussingskrone` lik `null`, og ingen tallverdi i resultatet er `NaN` eller uendelig. Samme sjekk med lån lik kjøpesum + alt annet (egenkapital 0).
- `stresstest`: `beregnStresstest(grunn).rente.baerekostnad` er `26_666.66` og `.rente.leie.kontantstromMnd` er `166.67`; `.oppussing.oppussing` er `228_000`; `.leie.leie.bruttoYield` er `7.2`.

- [ ] **Step 2: Kjør** `npx vitest run lib/kalkyle.test.ts`. Forventet: FAIL.
- [ ] **Step 3: Implementer `beregnKalkyle` og `beregnStresstest`** etter reglene over.
- [ ] **Step 4: Kjør testene.** Forventet: PASS.
- [ ] **Step 5: Commit** `Kandidater: regnemotor for utleie og salg`.

---

### Task 3: Priskatalog og kalkylestandarder

**Files:**
- Create: `lib/oppussingspakke.ts`, `lib/oppussingspakke.test.ts`
- Modify: `lib/innstilling.ts`, `lib/innstilling.test.ts`
- Create: `app/admin/(protected)/innstillinger/KalkyleForm.tsx`, `app/admin/(protected)/innstillinger/PakkePanel.tsx`
- Modify: `app/admin/(protected)/innstillinger/page.tsx`, `app/admin/(protected)/innstillinger/actions.ts`, `app/admin/(protected)/innstillinger/actions.test.ts`
- Create: `scripts/kjv12-prisgrunnlag.ts`

**Interfaces:**
- Produces:

```ts
// lib/oppussingspakke.ts
export const PAKKE_ENHETER = ["m2", "stk", "lm", "fast"] as const;
export type PakkeEnhet = (typeof PAKKE_ENHETER)[number];
export const PAKKE_ENHET_LABELS: Record<PakkeEnhet, string>;  // "m²", "stk", "løpemeter", "fast pris"
export const PAKKE_FEIL = "Fant ikke pakken.";
export type PakkeInput = { navn: string; enhet: PakkeEnhet; enhetspris: number; standardMengde: number | null; mengdeFraAreal: boolean; aktiv: boolean };
export function validerPakke(input: PakkeInput): string | null;
export async function hentPakker(prisma, opts?: { kunAktive?: boolean }): Promise<PakkeRad[]>;  // sortert på rekkefolge, id; startsettet legges inn av migrasjonen
export async function lagrePakke(prisma, id: number | null, input: PakkeInput): Promise<{ id: number }>;
export async function slettPakke(prisma, id: number): Promise<void>;
export function forslagMengde(pakke: { enhet: string; standardMengde: number | null; mengdeFraAreal: boolean }, braI: number | null): number;  // fast → 1; mengdeFraAreal → braI ?? 0; ellers standardMengde ?? 1

// lib/innstilling.ts
export type KalkyleStandard = { rente: number; belaaningsgrad: number; lopetidAar: number; salgskostnadProsent: number; skattProsent: number; ledighetProsent: number; vedlikeholdProsent: number; leiePerM2: number };
export const KALKYLE_FEIL = "Ugyldige standardverdier.";
export async function hentKalkyleStandard(prisma): Promise<KalkyleStandard>;
export async function oppdaterKalkyleStandard(prisma, input: KalkyleStandard): Promise<void>;
```

Startsettet (Claudes grove anslag, eierne retter dem under Innstillinger):

| Navn | Enhet | Enhetspris | Mengde |
|---|---|---|---|
| Kjøkken | m2 | 15 000 | 10 |
| Bad | stk | 250 000 | 1 |
| Gulv | m2 | 900 | fra areal |
| Maling | m2 | 350 | fra areal |
| Elektrisk | m2 | 1 200 | fra areal |
| Vinduer | stk | 15 000 | 6 |
| Rør | fast | 80 000 | |
| Diverse | fast | 50 000 | |

Validering: navn 1 til 100 tegn; enhetspris heltall 0 til `MAKS_BELOP`; `standardMengde` null eller > 0. Kalkylestandard: prosentene 0 til 100, `lopetidAar` heltall 1 til 50, `leiePerM2` heltall ≥ 0.

`hentInnstilling` og `oppdaterInnstilling` skal oppføre seg som før; de nye funksjonene leser og skriver bare `kalkyle*`-kolonnene på samme rad (id 1).

- [ ] **Step 1: Skriv testene som feiler**
  - `en ny database har startsettet fra migrasjonen`: ny database gir 8 pakker med «Kjøkken» først; sletter man alle, gir `hentPakker` 0.
  - `en slettet pakke kommer ikke tilbake`: etter `slettPakke` på én pakke gir `hentPakker` 7. (Startsettet legges inn av migrasjonen, ikke av `hentPakker`.)
  - `slettPakke på pakke som er brukt i et scenario beholder scenarioposten` med `pakkeId: null`.
  - `validerPakke` avviser tomt navn, negativ pris og enhet `"kg"`.
  - `forslagMengde`: fast → 1; fra areal med `braI: 74` → 74; fra areal uten areal → 0; `standardMengde: 10` → 10.
  - `kalkylestandard`: standardverdiene fra Task 1 leses; oppdatering lagres; `rente: 101` og `lopetidAar: 0` kaster `KALKYLE_FEIL`; `hentInnstilling` gir fortsatt `{ arbeidstimerAndelProsent: 10, kapitalAndelProsent: 10 }` etterpå.
  - Actions: `lagreKalkyleStandardAction`, `lagrePakkeAction`, `slettPakkeAction` krever innlogging (følg mønsteret i eksisterende `actions.test.ts`).
- [ ] **Step 2: Kjør testene.** Forventet: FAIL.
- [ ] **Step 3: Implementer `lib/oppussingspakke.ts` og utvid `lib/innstilling.ts` og actions.**
- [ ] **Step 4: Bygg skjermbildet.** To nye kort på Innstillinger-siden under det som finnes: «Standardverdier for kalkyle» (åtte felt, lagreknapp) og «Oppussingspakker» (tabell med navn, enhet, enhetspris, mengde eller «fra boligens areal», aktiv; legg til, endre, slett). Samme stil som `InnstillingerForm.tsx`.
- [ ] **Step 5: Skriv `scripts/kjv12-prisgrunnlag.ts`.** Leser `Budsjettpost` og `Utgift` for en eiendom (`--eiendom-id`, standard 1) fra databasen i `DATABASE_URL`, og skriver ut sum per kategori og per delprosjekt. Kun lesing. Eierne bruker utskriften til å rette enhetsprisene.
- [ ] **Step 6: Kjør** `npx vitest run`, `npx tsc --noEmit`, `npm run lint`. Forventet: alt grønt.
- [ ] **Step 7: Commit** `Kandidater: priskatalog og standardverdier`.

---

### Task 4: Kandidater med manuell utfylling

**Files:**
- Create: `lib/kandidat/kandidat.ts`, `lib/kandidat/kandidat.test.ts`
- Create: `app/admin/(protected)/kandidater/page.tsx`, `actions.ts`, `actions.test.ts`, `NyKandidat.tsx`, `KandidatListe.tsx`
- Create: `app/admin/(protected)/kandidater/[id]/page.tsx`, `KandidatPanel.tsx`, `ScenarioTabell.tsx`
- Modify: `app/admin/(protected)/AdminNavbar.tsx` (lenke «Kandidater» etter «Eiendommer»)

**Interfaces:**
- Consumes: `beregnKalkyle`, `beregnStresstest`, `KalkyleInput`, `Kalkyle` (Task 2); `hentKalkyleStandard`, `KalkyleStandard`, `hentPakker`, `forslagMengde` (Task 3).
- Produces:

```ts
// lib/kandidat/kandidat.ts
export const KANDIDAT_STATUSER = ["ny", "vurderes", "bud_lagt", "forkastet", "kjopt"] as const;
export type KandidatStatus = (typeof KANDIDAT_STATUSER)[number];
export const KANDIDAT_STATUS_LABELS: Record<KandidatStatus, string>;  // Ny, Vurderes, Bud lagt, Forkastet, Kjøpt
export const KANDIDAT_FEIL = "Fant ikke kandidaten.";
export const SCENARIO_FEIL = "Fant ikke scenariet.";

export type KandidatFakta = {
  tittel: string; adresse: string; postnummer: string; poststed: string; lat: number; lng: number;
  boligtype: string; eieform: string; braI: number; bra: number; tomteareal: number; rom: number; soverom: number;
  byggeaar: number; energimerke: string; beskrivelse: string; bilder: string[];
  prisantydning: number; omkostninger: number; fellesgjeld: number; formuesverdi: number;
  felleskostMnd: number; kommunaleAvgAar: number; eiendomsskattAar: number;
};
export type KandidatUtkast = { finnkode: string | null; fakta: Partial<KandidatFakta>; mangler: Array<keyof KandidatFakta> };
// Felt en eier kan endre: alle i KandidatFakta unntatt bilder, pluss kjopesum, forsikringAar, annetAar,
// belaaningsgrad, rente, laanType, lopetidAar, notat.
export type KandidatEndring = Partial<Record<string, string | number | null>>;

export async function opprettKandidat(prisma, input: { utkast: KandidatUtkast; kilde: "finn" | "manuell"; brukerId: number | null }): Promise<{ id: number; fantes: boolean }>;
export async function oppdaterKandidat(prisma, id: number, endring: KandidatEndring): Promise<void>;       // merker hvert felt "bruker" i feltkilder
export async function settKandidatStatus(prisma, id: number, status: KandidatStatus): Promise<void>;
export async function slettKandidat(prisma, id: number): Promise<void>;
export async function opprettScenario(prisma, kandidatId: number, navn: string, kopierFraId?: number): Promise<{ id: number }>;
export async function oppdaterScenario(prisma, id: number, endring: { navn?: string; byggetidMnd?: number; verdiEtter?: number | null; leieMnd?: number | null }): Promise<void>;
export async function slettScenario(prisma, id: number): Promise<void>;                                     // nekter å slette det siste scenariet
export async function settScenarioPost(prisma, scenarioId: number, pakkeId: number, verdi: { mengde: number; enhetspris: number } | null): Promise<void>;  // null fjerner krysset

export type ScenarioVisning = {
  id: number; navn: string; byggetidMnd: number;
  verdiEtter: number; verdiEtterGjettet: boolean; leieMnd: number; leieGjettet: boolean;
  poster: Array<{ pakkeId: number | null; navn: string; enhet: string; mengde: number; enhetspris: number }>;
  kalkyle: Kalkyle; stresstest: Stresstest;
};
export function tilKalkyleInput(kandidat: KandidatRad, scenario: ScenarioRad, standard: KalkyleStandard): { input: KalkyleInput; verdiEtterGjettet: boolean; leieGjettet: boolean };
export async function hentKandidat(prisma, id: number): Promise<{ kandidat: KandidatRad; feltkilder: Record<string, "finn" | "bruker">; scenarier: ScenarioVisning[] } | null>;
export async function hentKandidatliste(prisma, opts?: { status?: KandidatStatus | "alle" }): Promise<Array<{ kandidat: KandidatRad; beste: ScenarioVisning | null }>>;
```

Regler for `tilKalkyleInput`:
- Kjøpesum = `kjopesum ?? prisantydning ?? 0`.
- Lån = avrundet kjøpesum × (`belaaningsgrad ?? standard.belaaningsgrad`) / 100; rente og løpetid faller tilbake på standard.
- `lopendePerAar` = `felleskostMnd × 12 + kommunaleAvgAar + eiendomsskattAar + forsikringAar + annetAar` (null teller som 0).
- `leieMnd` null → `(braI ?? 0) × standard.leiePerM2`, merket gjettet.
- `verdiEtter` null → kjøpesum + oppussingskostnad, merket gjettet.

Øvrige regler:
- `opprettKandidat` lager alltid ett scenario «Oppussing» uten poster. Felt som kommer fra et FINN-utkast merkes `"finn"` i `feltkilder`. `adresse` er påkrevd; mangler den i utkastet brukes `"Uten adresse"`.
- Finnes finnkoden fra før returneres den eksisterende kandidaten med `fantes: true`, uten endringer. Dette gjelder også når den unike indeksen slår til under samtidig innlegging (fang `P2002`).
- `hentKandidatliste` skjuler `forkastet` som standard. `beste` er scenariet med høyest `nettoYield` (null sist, deretter `rekkefolge`).
- `opprettScenario` med `kopierFraId` kopierer poster, byggetid, verdi og leie.

Actions (`kandidater/actions.ts`), alle med `krevInnlogget()` og `HandlingResultat`: `opprettManuellKandidatAction(adresse: string)` → `{ ok: true; id }`, `oppdaterKandidatAction`, `settStatusAction`, `slettKandidatAction`, `opprettScenarioAction`, `oppdaterScenarioAction`, `slettScenarioAction`, `settScenarioPostAction`. Hver kaller `revalidatePath` for liste og detaljside.

- [ ] **Step 1: Skriv testene som feiler** (`lib/kandidat/kandidat.test.ts`, med `createTestDb()`):
  - `opprettKandidat lager kandidat med ett scenario og merker FINN-felt`.
  - `samme finnkode gir samme kandidat` (Review Focus 4): to kall etter hverandre gir samme `id` og `fantes: true` på det andre; `Promise.all` med to samtidige kall gir også samme `id`, og tabellen har én rad.
  - `oppdaterKandidat merker feltet som satt av bruker og avviser ukjente felt`: `{ kjopesum: 2_300_000 }` lagres og `feltkilder.kjopesum === "bruker"`; `{ id: 99 }`, `{ eiendomId: 5 }` og `{ feltkilder: "{}" }` endrer ingenting.
  - `tilKalkyleInput gjetter leie og verdi når de mangler`: `braI: 74`, `prisantydning: 2_490_000`, standard `leiePerM2: 200` og én post på 100 000 gir `leieMnd: 14_800`, `verdiEtter: 2_590_000`, begge merket gjettet; med `scenario.leieMnd: 16_000` er `leieGjettet` false.
  - `tilKalkyleInput tåler en kandidat uten noen tall`: bare adresse gir en input der `beregnKalkyle` ikke kaster.
  - `settScenarioPost legger til, endrer og fjerner et kryss`.
  - `slettScenario nekter å fjerne det siste scenariet`.
  - `hentKandidatliste skjuler forkastede og velger scenariet med høyest netto yield`.
  - `actions.test.ts`: hver action avviser uinnlogget kall (samme mønster som `timer/actions.test.ts`).
- [ ] **Step 2: Kjør testene.** Forventet: FAIL.
- [ ] **Step 3: Implementer `lib/kandidat/kandidat.ts` og `actions.ts`.**
- [ ] **Step 4: Bygg listesiden** `/admin/kandidater`: «Legg inn manuelt» (adressefelt som oppretter og går til detaljsiden), statusfilter, og tabell med første bilde, adresse, pris, BRA-i, status, og fra `beste`: scenarionavn, netto yield, kontantstrøm per måned, fortjeneste ved salg, egenkapitalbehov. Kolonnene kan sorteres. Tom liste viser en kort forklaring.
- [ ] **Step 5: Bygg detaljsiden** `/admin/kandidater/[id]` etter skissen i spec-en: hode med adresse, nøkkelfakta, statusvelger og lenke til annonsen når finnkode finnes; kort for kjøp og finansiering og for løpende kostnader, der hvert felt viser etikett «FINN», «standard» eller ingenting; scenariotabell med pakkene som rader og scenariene som kolonner (kryss, mengde, enhetspris, byggetid, verdi etter, leie), deretter nøkkeltall for «Leie ut» og «Selge» og stresstesten. Gjettet verdi og leie vises i kursiv med etiketten «gjettet». Et nytt kryss foreslår mengde med `forslagMengde` og pakkens enhetspris. Felt lagres når de forlates. Knapper for nytt scenario (tomt eller kopi) og slett. Bruk `formatHeleKr` fra `lib/penger.ts`.
- [ ] **Step 6: Legg til «Kandidater» i `AdminNavbar.tsx`.**
- [ ] **Step 7: Kjør** `npx vitest run`, `npx tsc --noEmit`, `npm run lint`. Start deretter dev-serveren (`./start-dev.sh`), logg inn, opprett en kandidat manuelt, legg til to scenarier med ulike kryss, og bekreft at nøkkeltallene endrer seg og overlever en ny innlasting, i lys og mørk modus.
- [ ] **Step 8: Commit** `Kandidater: liste, kalkyleside og scenarier`.

---

### Task 5: Tolkere for FINN-annonser

**Files:**
- Create: `lib/kandidat/kilder/tall.ts`, `lib/kandidat/kilder/finnHtml.ts`, `lib/kandidat/kilder/finnTekst.ts`
- Create: `tests/fixtures/finn/481806339.html`, `tests/fixtures/finn/481806339.txt`, `tests/fixtures/finn/uten-felt.html`
- Test: `lib/kandidat/kilder/tall.test.ts`, `finnHtml.test.ts`, `finnTekst.test.ts`

**Interfaces:**
- Consumes: `KandidatUtkast`, `KandidatFakta` (Task 4).
- Produces:

```ts
export function tolkTall(tekst: string): number | null;   // første heltall i teksten, uten tusenskille
export function tolkFinnHtml(html: string): KandidatUtkast;
export function tolkFinnTekst(tekst: string): KandidatUtkast;
```

Kildefil for testannonsen: `/private/tmp/claude-501/s/273278823142/scratchpad/finn-481806339.html` (hentet 2026-12-04). Finnes den ikke lenger, hent annonsen på nytt én gang med `curl` og nettleser-lignende User-Agent. Lag testfilen ved å fjerne `<script>`, `<style>`, `<svg>` og annonseplasseringer, og kort beskrivelsen ned til to setninger. `481806339.txt` lages ved å gjøre samme HTML om til ren tekst med ett blokkelement per linje, som er det nettleseren gir ved Cmd+A og kopier. `uten-felt.html` er samme fil uten `pricing-municipal-fees`, `pricing-estate-tax`, `energy-label` og `info-plot-area`.

HTML-tolkeren leser `data-testid`-feltene: `object-title`, `object-address`, `pricing-incicative-price` (skrivefeilen er FINNs), `pricing-total-price`, `pricing-registration-charge`, `pricing-municipal-fees`, `pricing-estate-tax`, `pricing-tax-value`, `pricing-joint-debt` og `pricing-common-monthly-cost` hvis de finnes, `info-property-type`, `info-ownership-type`, `info-bedrooms`, `info-rooms`, `info-usable-i-area`, `info-usable-area`, `info-plot-area`, `info-construction-year`, `energy-label` (bokstaven i `aria-label="Energimerke F"`), `om boligen` (beskrivelse), bildeadresser fra `images.finncdn.no`, og koordinater. Finnkoden leses fra «FINN-kode» i `object-info`. Hvert felt har i tillegg et reservesøk på etiketten (`<dt>Etikett</dt><dd>verdi</dd>`), slik at en endret `data-testid` ikke stopper feltet. Tekst-tolkeren bruker de samme etikettene: etikett på én linje, verdi på neste.

Valg av HTML-tolker er opp til deg: en liten avhengighet (for eksempel `node-html-parser`) eller regulære uttrykk. Ingen nettleser, ingen kjøring av sidens skript.

- [ ] **Step 1: Lag de tre testfilene.**
- [ ] **Step 2: Skriv testene som feiler**
  - `tolkTall` (Review Focus 2): `"2 490 000 kr"` → 2490000; `"20 410 kr per år"` → 20410; `"74 m² (BRA-i)"` → 74; `"1 574,-"` → 1574; `"879 m² (eiet)"` → 879; `""`, `"Ikke oppgitt"` og `"kr"` → null.
  - `tolkFinnHtml leser testannonsen`: `finnkode: "481806339"`, og fakta med `adresse: "Kvernhusåkeren 13"`, `postnummer: "6016"`, `poststed: "Ålesund"`, `prisantydning: 2490000`, `omkostninger: 63340`, `kommunaleAvgAar: 20410`, `eiendomsskattAar: 4013`, `formuesverdi: 716932`, `boligtype: "Tomannsbolig"`, `eieform: "Selveier"`, `soverom: 2`, `rom: 3`, `braI: 74`, `bra: 146`, `tomteareal: 879`, `byggeaar: 1957`, `energimerke: "F"`; `lat` nær 62.4606 og `lng` nær 6.2835; `bilder.length > 0` og alle starter med `https://images.finncdn.no/`; `tittel` inneholder «Tomannsbolig»; `mangler` inneholder `"felleskostMnd"` og `"fellesgjeld"`.
  - `tolkFinnHtml tåler manglende felt` (Review Focus 1): `uten-felt.html` gir utkast uten `kommunaleAvgAar`, `eiendomsskattAar`, `energimerke`, `tomteareal`, med de fire i `mangler`, og `prisantydning: 2490000` fortsatt på plass.
  - `tolkFinnHtml kaster aldri`: `""`, `"<html></html>"` og `"ikke html"` gir `{ finnkode: null, fakta: {}, mangler: [alle felt] }`.
  - `tolkFinnTekst leser innlimt annonse`: samme tallfelt, adresse, boligtype, eieform og finnkode som HTML-testen; `lat`, `lng` og `bilder` står i `mangler`.
  - `tolkFinnTekst kaster aldri` på tom tekst og på vilkårlig tekst.
- [ ] **Step 3: Kjør testene.** Forventet: FAIL.
- [ ] **Step 4: Implementer de tre filene.**
- [ ] **Step 5: Kjør testene.** Forventet: PASS.
- [ ] **Step 6: Commit** `Kandidater: tolkere for FINN-annonser`.

---

### Task 6: Hent fra FINN, lim inn, og oppdater

**Files:**
- Create: `lib/kandidat/kilder/finnHent.ts`, `lib/kandidat/kilder/finnHent.test.ts`
- Modify: `lib/kandidat/kandidat.ts`, `lib/kandidat/kandidat.test.ts`
- Modify: `app/admin/(protected)/kandidater/actions.ts`, `actions.test.ts`, `NyKandidat.tsx`, `[id]/KandidatPanel.tsx`

**Interfaces:**
- Consumes: `tolkFinnHtml`, `tolkFinnTekst` (Task 5); `opprettKandidat`, `KandidatUtkast` (Task 4).
- Produces:

```ts
// finnHent.ts
export function finnkodeFra(inn: string): string | null;
export type FinnHentResultat = { ok: true; finnkode: string; html: string } | { ok: false; grunn: "ugyldig_lenke" | "blokkert" | "ikke_funnet" | "feil" };
export async function hentFinnAnnonse(inn: string, hent?: typeof fetch): Promise<FinnHentResultat>;

// kandidat.ts
export async function oppdaterFraUtkast(prisma, id: number, utkast: KandidatUtkast): Promise<{ endret: string[] }>;
```

Regler:
- `finnkodeFra` godtar bare (a) en streng på 6 til 12 sifre, eller (b) en `https:`-adresse der vertsnavnet er nøyaktig `finn.no` eller `www.finn.no` og `finnkode`-parameteren er 6 til 12 sifre. Alt annet gir `null`.
- `hentFinnAnnonse` henter alltid `https://www.finn.no/realestate/homes/ad.html?finnkode=<kode>`, bygget fra finnkoden. Brukerens adresse hentes aldri. Tidsavbrudd 10 sekunder (`AbortSignal.timeout`). Hoder: nettleser-lignende `User-Agent` og `Accept-Language: nb-NO`. Etter omdirigering må endelig vertsnavn være `www.finn.no`, ellers `feil`. Status 404 eller 410 → `ikke_funnet`. Status 403 eller 429, eller svar som inneholder `captcha-delivery.com` → `blokkert`. Nettverksfeil og andre statuser → `feil`.
- `oppdaterFraUtkast` skriver bare felt som ikke er merket `"bruker"` i `feltkilder`, merker dem `"finn"`, setter `hentet`, og returnerer navnene på felt som faktisk endret verdi.

Actions:
- `leggTilFraFinnAction(lenke: string)` → `{ ok: true; id; fantes }` eller `{ ok: false; grunn; feilmelding }`. Henter, tolker, og oppretter. Et utkast uten både `adresse` og `prisantydning` regnes som mislykket (`grunn: "feil"`), så siden kan vise innlimingsfeltet.
- `leggTilFraTekstAction(tekst: string)` → samme form. Tekst over 500 000 tegn avvises.
- `oppdaterFraFinnAction(id: number)` → `{ ok: true; endret: string[] }` eller feil som over.

Feilmeldinger: `ugyldig_lenke` → «Det ser ikke ut som en FINN-lenke.»; `ikke_funnet` → «Fant ikke annonsen. Den kan være fjernet.»; `blokkert` og `feil` → «Fikk ikke hentet annonsen. Lim inn hele annonsen under i stedet.»

- [ ] **Step 1: Skriv testene som feiler**
  - `finnkodeFra` (Review Focus 5): `"481806339"` og `"https://www.finn.no/realestate/homes/ad.html?finnkode=481806339&ci=12"` → `"481806339"`; `"https://finn.no.evil.com/?finnkode=481806339"`, `"http://localhost/?finnkode=481806339"`, `"http://www.finn.no/?finnkode=481806339"`, `"javascript:alert(1)"`, `"https://www.finn.no/?finnkode=1;rm"`, `"abc"` og `""` → `null`.
  - `hentFinnAnnonse henter aldri en ugyldig lenke`: med en falsk `hent` som teller kall gir de ugyldige lenkene over `{ ok: false, grunn: "ugyldig_lenke" }` og 0 kall.
  - `hentFinnAnnonse bygger adressen selv`: gyldig lenke med ekstra parametre gir ett kall til nøyaktig `https://www.finn.no/realestate/homes/ad.html?finnkode=481806339`.
  - Statuser: 404 → `ikke_funnet`; 403 → `blokkert`; 200 med `captcha-delivery.com` i svaret → `blokkert`; `hent` som kaster → `feil`; svar med annen endelig vert → `feil`; 200 med vanlig HTML → `ok: true`.
  - `oppdaterFraUtkast bevarer det eieren har satt`: kandidat fra FINN med `prisantydning: 2_490_000`; eieren setter `kommunaleAvgAar: 25_000`; nytt utkast med `prisantydning: 2_390_000` og `kommunaleAvgAar: 20_410` gir `prisantydning: 2_390_000`, `kommunaleAvgAar: 25_000` og `endret: ["prisantydning"]`.
  - Actions krever innlogging; `leggTilFraTekstAction` med innholdet i `481806339.txt` oppretter en kandidat med `finnkode: "481806339"`; kalt to ganger gir `fantes: true`.
- [ ] **Step 2: Kjør testene.** Forventet: FAIL.
- [ ] **Step 3: Implementer `finnHent.ts`, `oppdaterFraUtkast` og de tre actionene.**
- [ ] **Step 4: Bygg inngangen i `NyKandidat.tsx`.** Øverst på listesiden: ett felt «Lim inn FINN-lenke» med knapp «Hent». Under: en sammenfoldet boks «Lim inn hele annonsen» med forklaringen «Åpne annonsen, trykk Cmd+A og Cmd+C, og lim inn her», som åpnes automatisk når henting feiler. Deretter «Legg inn manuelt» fra Task 4. Vellykket henting går rett til kandidaten; fantes den fra før vises «Denne ligger allerede inne».
- [ ] **Step 5: Legg til «Oppdater fra FINN» på detaljsiden** (bare når kandidaten har finnkode). Viser etterpå hvilke felt som endret seg, eller «Ingen endringer».
- [ ] **Step 6: Kjør** `npx vitest run`, `npx tsc --noEmit`, `npm run lint`. Prøv deretter i nettleseren mot dev-serveren: lim inn `https://www.finn.no/realestate/homes/ad.html?finnkode=481806339`, bekreft at feltene i Task 5 er fylt ut med etiketten «FINN», og at innliming av hele annonsen fra en ekte nettleserfane gir samme tall. Avviker ekte innlimt tekst fra `481806339.txt`, bytt ut testfilen med den ekte teksten og rett tolkeren.
- [ ] **Step 7: Commit** `Kandidater: hent fra FINN og lim inn annonse`.

---

### Task 7: Gjør om til eiendom

**Files:**
- Create: `lib/kandidat/tilEiendom.ts`, `lib/kandidat/tilEiendom.test.ts`
- Modify: `app/admin/(protected)/kandidater/actions.ts`, `actions.test.ts`, `[id]/KandidatPanel.tsx`
- Create: `app/admin/(protected)/kandidater/[id]/GjorOmDialog.tsx`

**Interfaces:**
- Consumes: `hentKandidat`, `tilKalkyleInput` (Task 4); `hentKalkyleStandard` (Task 3); `synkroniserDelprosjektBudsjett`, `UKATEGORISERT` fra `lib/budsjett.ts`.
- Produces:

```ts
export const ALLEREDE_EIENDOM_FEIL = "Kandidaten er allerede gjort om til eiendom.";
export async function gjorOmTilEiendom(prisma, kandidatId: number, valg: { scenarioId: number; type: "leie" | "salg" }, iDag: string): Promise<{ eiendomId: number }>;
```

Alt skjer i én transaksjon:
- `Bolig`: `tittel` og `adresse` = kandidatens adresse; `by` = `poststed ?? ""`; `type` = valget; `status: "kjopt"`; `aktiv` satt slik den eksisterende opprettelsen i `app/api/boliger/route.ts` setter den for status «kjøpt»; `beskrivelse: "Kjøpt etter vurdering i Kandidater."`; `storrelse` = `braI`; `rom`, `lat`, `lng`; `kjopesum` og `estimertVerdiNa` = kalkylens kjøpesum; `estimertVerdiEtterOppussing` = scenariets verdi; `budsjettRamme` = avrundet oppussingskostnad; `bilder` forblir `"[]"`.
- `Laan`: navn «Boliglån», beløp, rente, type og løpetid fra kalkylen, `startDato` = `iDag`. Opprettes ikke når beløpet er 0.
- `Okonomipost` (kostnad) for hvert av disse som er over 0: «Felleskostnader» (per måned), «Kommunale avgifter», «Eiendomsskatt», «Forsikring», «Annet» (per år). Ved `type: "leie"` også inntekten «Leie» per måned.
- Ett `Delprosjekt` per scenariopost (navn fra posten, status «planlagt») med én `Budsjettpost { kategori: UKATEGORISERT, beskrivelse: navn, pris: enhetspris, antall: mengde }`, og `Delprosjekt.budsjett` synkronisert.
- Kandidaten får `status: "kjopt"` og `eiendomId`.

Action: `gjorOmTilEiendomAction(kandidatId, valg)` → `{ ok: true; eiendomId }`; skjermbildet sender eieren til `/admin/boliger/<eiendomId>`.

- [ ] **Step 1: Skriv testene som feiler**
  - `oppretter eiendom med lån, poster og delprosjekter`: kandidat med kjøpesum 2 000 000, kommunale avgifter 20 000, scenario med «Kjøkken» 10 × 12 000 og «Gulv» 70 × 1 000, verdi 2 600 000, leie 15 000, standard belåning 85 %. Etter `type: "leie"`: `Bolig` har `status: "kjopt"`, `type: "leie"`, `kjopesum: 2_000_000`, `estimertVerdiEtterOppussing: 2_600_000`, `budsjettRamme: 190_000`, `bilder: "[]"`; ett `Laan` på 1 700 000; `Okonomipost` «Kommunale avgifter» 20 000 per år og «Leie» 15 000 per måned; to `Delprosjekt` med `budsjett` 120 000 og 70 000; kandidaten har `status: "kjopt"` og riktig `eiendomId`.
  - `salg gir ingen leieinntekt`: `type: "salg"` gir ingen `Okonomipost` av typen inntekt.
  - `eiendommen er ikke offentlig synlig`: `hentOffentligSynligeBoliger(prisma)` inneholder den ikke.
  - `kan ikke gjøres om to ganger`: andre kall kaster `ALLEREDE_EIENDOM_FEIL`, og det finnes fortsatt én `Bolig`.
  - `ukjent scenario eller scenario fra en annen kandidat` kaster `SCENARIO_FEIL` og oppretter ingenting.
  - `annonsebilder følger ikke med`: kandidat med bilder gir `Bolig.bilder === "[]"`.
  - Action krever innlogging.
- [ ] **Step 2: Kjør testene.** Forventet: FAIL.
- [ ] **Step 3: Implementer `gjorOmTilEiendom` og actionen.**
- [ ] **Step 4: Bygg `GjorOmDialog.tsx`.** Knappen «Gjør om til eiendom» på detaljsiden åpner en bekreftelse der eieren velger scenario og «Leie ut» eller «Selge», og ser hva som opprettes. En kandidat som alt er gjort om viser i stedet lenken «Åpne eiendommen».
- [ ] **Step 5: Kjør** `npx vitest run`, `npx tsc --noEmit`, `npm run lint`, og prøv hele flyten i nettleseren: FINN-lenke, to scenarier, gjør om, og bekreft at eiendommen har budsjett, lån og økonomiposter under `/admin/boliger/<id>`.
- [ ] **Step 6: Commit** `Kandidater: gjør om til eiendom`.

---

## Etter siste task

- Ikke merge og ikke kjør migrasjon i produksjon. Åpne PR mot `main` uten beløp i PR-teksten og vent på eieren.
- Første utrulling avklarer om FINN-henting virker fra Vercel. Gjør den ikke det, er innliming veien inn, og det endrer ingenting i koden.
- Eierne må gå over enhetsprisene i startsettet (bruk `scripts/kjv12-prisgrunnlag.ts`) før tallene brukes til en beslutning.
