# Kandidater: vurdering av boliger før kjøp

Dato: 2026-12-04. Status: godkjent av Magnus 2026-12-04.

## Hvorfor

Yappuccino kjøper boliger, pusser opp og leier ut eller selger. Ved forrige
kjøp (KJV12) ble det regnet lite på forhånd. Eierne vil ha et verktøy i
`/admin` som gjør regnestykket for dem: lim inn en FINN-lenke, få et komplett
førsteutkast, juster, og se om boligen er verdt å gå videre med. Verktøyet
skal bli stedet der kjøpsbeslutninger tas, og det skal tåle mange kandidater
over tid.

Oppussing er kjernen i konseptet, og omfanget varierer: noen ganger alt,
noen ganger bare kjøkken og gulv. Verktøyet må derfor kunne sammenligne
ulike oppussinger av samme bolig.

## Mål

- En FINN-lenke gir en kandidat med mest mulig ferdig utfylt.
- Hver kandidat får en kalkyle som viser begge utfall side om side: leie ut
  og selge.
- Oppussing velges som pakker med enhetspris og mengde (kjøkken per m²,
  gulv per m², bad per stk), fra en priskatalog eierne vedlikeholder selv.
- Flere scenarier per kandidat kan sammenlignes i kolonner.
- Alt som er hentet eller gjettet kan overstyres, og det vises hvor hvert
  tall kommer fra.
- En kandidat som kjøpes gjøres om til eiendom, og tallene følger med.
- Nye datakilder kan legges til uten å endre kalkyle eller skjermbilder.

## Ikke mål i denne omgangen

- AI som leser annonsetekst og foreslår pakker (planlagt trinn to).
- Automatiske kilder for leienivå og boligverdi (SSB, Eiendomsverdi o.l.).
- Overvåking av FINN-søk eller varsler om nye annonser.
- Harde ja/nei-grenser eller poengsum per kandidat.
- Fordeling av fortjeneste per eier. Den avhenger av timer og innskudd som
  ikke finnes før kjøp.
- Kandidater via MCP-serveren. (Lagt til 2026-12-14 etter ønske fra Magnus: Claude kan lagre og
  vurdere kandidater, fortsatt én annonse om gangen og med en døgngrense for henting fra FINN.)
- Kopiering av annonsebilder til egen lagring eller til offentlig side.

## Det som må unngås

- At verktøyet blir ubrukelig når FINN endrer siden eller blokkerer oss.
  Manuell utfylling og innliming skal alltid gi full funksjon.
- At gjettede tall ser ut som fakta. Et tall som er gjettet skal se gjettet ut.
- At forkastede kandidater roter til porteføljen, dashboardet eller den
  offentlige siden.
- Massehenting fra FINN. Henting skjer bare når en innlogget eier ber om det,
  én annonse om gangen.

## Rammer

- Samme stack som resten: Next.js 16 (les `node_modules/next/dist/docs/` før
  koding), Prisma 7 med libsql, server actions, vitest, Tailwind v4, mørk modus.
- Hele kroner som `Int` der dagens økonomimodul gjør det.
- Kun innloggede eiere har tilgang, som resten av `/admin/(protected)`.
- Migrasjon skrives for hånd og kjøres i produksjon med
  `scripts/migrer-turso.ts`, som de tidligere.
- Bygges i worktree `.claude/worktrees/kandidater` (branch `kandidater`).

## Fremgangsmåter som ble vurdert

1. **Kandidat som eiendom med status «vurderes».** Minst ny kode, men hver
   forkastet annonse blir en `Bolig` med hele prosjektapparatet, og scenarier
   passer ikke inn i `Laan`/`Okonomipost`. Forkastet.
2. **Egen modul «Kandidater»** med egne tabeller, ren regnemotor som
   gjenbruker låneberegningen, og datakilder bak et grensesnitt. **Valgt av
   Magnus 2026-12-04.**
3. **Som 2 pluss AI-lesing av annonsen.** Mest automatisering, men kostnad per
   henting og mer å vedlikeholde. Utsatt til trinn to; grensesnittet i 2 gjør
   at det kan legges på uten ombygging.

## Avklart med Magnus

- Egen kandidatmodul (alternativ 2).
- FINN-lenke som hovedinngang, og innliming av hele annonsesiden
  (Cmd+A, Cmd+C) som likeverdig vei inn.
- Oppussingspakker med pris per m² der størrelsen varierer.
- Avkrysning av hva som skal gjøres, og sammenligning av ulike oppussinger.
- Regnestykket skal dekke leieinntekt, verdiøkning ved oppussing og
  lånekostnader.

Resten av dokumentet er forslag fra Claude, merket der det er et valg av
betydning.

## Datakilder

Testet 2026-12-04 mot finnkode 481806339: annonsesiden leveres ferdig
utfylt fra serveren, med felt merket `data-testid` (`pricing-total-price`,
`info-usable-i-area`, `info-construction-year` osv.). Vanlig HTTP-henting
med nettleser-lignende User-Agent ga status 200 fra en privat maskin. Siden
bruker botbeskyttelse (DataDome), så henting fra Vercel kan bli blokkert.
Det er ikke testet.

Felt som lot seg hente: tittel, adresse, koordinater, prisantydning,
totalpris, omkostninger, kommunale avgifter, eiendomsskatt, formuesverdi,
boligtype, eieform, BRA-i, BRA, BRA-e, tomteareal, rom, soverom, etasje,
byggeår, energimerke, matrikkel, fasiliteter, beskrivelse, bildeadresser,
visninger. Felleskostnader og fellesgjeld var ikke oppgitt som tall i
testannonsen; tolkeren må tåle at et hvilket som helst felt mangler.

Oppbygging (`lib/kandidat/kilder/`):

- `tolkFinnHtml(html)` og `tolkFinnTekst(tekst)` er rene funksjoner som
  returnerer samme `KandidatUtkast`: feltene som ble funnet, pluss en liste
  over hva som mangler. Tekstvarianten leser det man får ved å markere hele
  annonsesiden og lime inn (etikett på én linje, verdi på neste). Den gir
  ikke koordinater eller bilder.
- `hentFinnAnnonse(lenkeEllerFinnkode)` trekker ut finnkoden (kun sifre),
  bygger adressen selv mot `www.finn.no`, og henter med tidsavbrudd. Den
  henter aldri en adresse brukeren har skrevet inn direkte. Feil, blokkering
  eller ukjent sideoppbygging gir et tydelig svar som skjermbildet bruker til
  å vise innlimingsfeltet.
- Senere kilder (AI-lesing, leiepriser) får samme form: inn med det vi har,
  ut med feltforslag og kilde per felt.

Tester bruker lagrede eksempler av annonse-HTML og innlimt tekst. En kopi av
testannonsen ligger utenfor repoet i
`/private/tmp/claude-501/s/273278823142/scratchpad/finn-481806339.html`;
bygger lager en nedkortet versjon som testfil.

## Datamodell

Nye tabeller. Navn og nøyaktige felt kan justeres av bygger.

**Kandidat**: én bolig som vurderes.
- Opphav: `kilde` (finn/manuell), `finnkode` (unik når satt), `hentet`.
- Fakta: tittel, adresse, postnummer og sted, lat/lng, boligtype, eieform,
  BRA-i, BRA, tomteareal, rom, soverom, byggeår, energimerke, beskrivelse,
  bildeadresser (JSON, vises kun i admin direkte fra FINN).
- Kjøp: prisantydning, antatt kjøpesum (standard lik prisantydning),
  omkostninger, fellesgjeld.
- Løpende kostnader: felleskostnader per måned, kommunale avgifter og
  eiendomsskatt per år, forsikring og annet.
- Finansiering: egenkapital eller belåningsgrad, rente, lånetype, løpetid.
- `feltkilder` (JSON): per felt om verdien er hentet, standard eller satt av
  bruker.
- Arbeidsflyt: `status` (ny, vurderes, bud lagt, forkastet, kjøpt), notat,
  hvem som la den inn, `eiendomId` når den er gjort om.

**Scenario**: én tenkt oppussing av en kandidat.
- Navn, rekkefølge, byggetid i måneder, verdi etter oppussing, leie per måned.

**ScenarioPost**: én avkrysset pakke i et scenario.
- Peker til pakken den kom fra, pluss egen kopi av navn, enhet, mengde og
  enhetspris. Kopien gjør at gamle kalkyler ikke endrer seg når katalogen
  oppdateres, og at prisen kan overstyres for akkurat denne boligen.

**Oppussingspakke**: priskatalogen.
- Navn, enhet (m², stk, løpemeter, fast pris), enhetspris, standardmengde
  (fast tall, eller «boligens BRA-i»), rekkefølge, aktiv.
- Seedes med et startsett (kjøkken, bad, gulv, maling, elektrisk, vinduer,
  rør, diverse). Enhetsprisene i startsettet utledes så langt det går fra
  faktiske KJV12-tall i `Budsjettpost` og `Utgift`, og eierne går over dem
  før verktøyet tas i bruk. *(Claudes forslag.)*

**Standardverdier for kalkylen** legges i `Innstilling` og redigeres under
Innstillinger: rente, belåningsgrad, løpetid, salgskostnader i prosent,
skattesats (22 %, selskapet er et AS), ledighet i prosent, vedlikehold i
prosent av leie, leie per m² per måned.

## Regnemotoren

`lib/kalkyle.ts`: én ren funksjon fra kandidat, scenario og standardverdier
til nøkkeltall. Ingen database, full testdekning. Lånekostnad regnes med
`beregnLaan` fra `lib/okonomi.ts`.

Felles:
- Oppussingskostnad = sum av mengde × enhetspris.
- Bærekostnad = (renter + løpende kostnader) × byggetid i måneder.
- Totalinvestering = kjøpesum + omkostninger + oppussing + bærekostnad.
- Lån og egenkapitalbehov.

Leie ut:
- Brutto yield = årsleie / totalinvestering.
- Netto yield = (årsleie etter ledighet − løpende kostnader − vedlikehold)
  / totalinvestering.
- Kontantstrøm per måned etter renter og avdrag.
- Avkastning på egenkapital.

Selge:
- Fortjeneste = verdi etter oppussing − salgskostnader − egen investering,
  før og etter skatt. Egen investering er totalinvestering uten fellesgjeld:
  fellesgjeld regnes ikke med fordi kjøper overtar den.
- Avkastning på egenkapital, og verdiøkning per oppussingskrone.

Stresstest: de samme tallene med rente +2 prosentpoeng, oppussing +20 % og
leie −10 %, vist som en liten tabell. *(Claudes forslag.)*

Forslag til de to vanskelige tallene, begge merket som gjettet til en eier
endrer dem:
- Leie = BRA-i × standard leie per m².
- Verdi etter oppussing = kjøpesum + oppussingskostnad, altså at oppussingen
  akkurat betaler seg. Det er et forsiktig utgangspunkt som tvinger eierne
  til å ta stilling til verdiøkningen selv. *(Claudes forslag.)*

## Skjermbilder

Ny lenke «Kandidater» i `AdminNavbar`.

**`/admin/kandidater`**: øverst ett felt: «Lim inn FINN-lenke». Under: en
utvidbar boks «Fungerte det ikke? Lim inn hele annonsen», og «Legg inn
manuelt». Listen viser kandidatene med bilde, adresse, pris, areal, status
og nøkkeltall for beste scenario (netto yield, kontantstrøm, fortjeneste ved
salg, egenkapitalbehov). Sortering på nøkkeltall, filter på status.
Forkastede er skjult som standard. Samme finnkode to ganger åpner den
eksisterende kandidaten.

**`/admin/kandidater/[id]`**:

```
Kvernhusåkeren 13, Ålesund          [vurderes ▾]   [Oppdater fra FINN]  [Gjør om til eiendom]
Tomannsbolig · 74 m² BRA-i · 1957 · energimerke F              åpne annonsen ↗

Kjøp og finansiering                      Løpende kostnader
Kjøpesum      2 490 000  (prisantydning)  Kommunale avg.  20 410 /år  (FINN)
Omkostninger     63 340  (FINN)           Eiendomsskatt    4 013 /år  (FINN)
Egenkapital     15 %     (standard)       Forsikring           – 
Rente          5,6 %     (standard)

                    Kun kjøkken og gulv     Total             [+ scenario]
[x] Kjøkken  m²     10 × 12 000             12 × 12 000
[x] Gulv     m²     74 ×    900             74 ×    900
[ ] Bad      stk    –                        1 × 180 000
Byggetid            2 mnd                   5 mnd
Oppussing           186 600                 ...
Verdi etter         2 900 000 (du)          3 300 000 (du)
Leie per mnd        14 000 (gjettet)        16 500 (du)
──────────────────────────────────────────────────────────────
Totalinvestering    ...
Egenkapitalbehov    ...
LEIE UT   netto yield / kontantstrøm per mnd / avkastning EK
SELGE     fortjeneste etter skatt / avkastning EK
Stresstest          rente +2 · oppussing +20 % · leie −10 %
```

(Tallene i skissen er eksempler, ikke beregnet.) Endringer lagres når feltet
forlates, og nøkkeltallene oppdateres med en gang. «Oppdater fra FINN»
henter på nytt og oppdaterer bare felt eieren ikke har overstyrt.

**Innstillinger**: priskatalogen for oppussingspakker og standardverdiene
for kalkylen.

## Gjør om til eiendom

Eieren velger scenario og om boligen skal leies ut eller selges. I én
transaksjon opprettes:
- `Bolig` med status «kjøpt», kjøpesum, adresse, koordinater, areal og rom,
  anslått verdi nå og etter oppussing, og budsjettramme lik oppussingskostnaden.
  `type` settes til «leie» eller «salg» etter valget, `by` fra poststed, og
  `beskrivelse` til en kort egen tekst (feltet er påkrevd). Statusen «kjøpt»
  er ikke offentlig synlig, så boligen dukker ikke opp på nettsiden.
- `Laan` fra finansieringen.
- `Okonomipost` for løpende kostnader, og for leie når det er utleie.
- Ett `Delprosjekt` per avkrysset pakke, med `Budsjettpost` fra mengde og pris.

Kandidaten får status «kjøpt» og peker til eiendommen. Annonsebilder og
megleres beskrivelse kopieres ikke over, siden de ikke er våre.

## Overlatt til bygger

- Nøyaktige feltnavn, indekser og oppdeling av komponenter.
- Valg av HTML-tolker (liten avhengighet eller egen kode).
- Lagring av ubehandlet uttrekk for feilsøking.
- Rekkefølgen arbeidet deles opp i. Naturlig snitt: regnemotor og
  priskatalog, deretter kandidat med manuell utfylling, deretter FINN-kilder,
  til slutt omgjøring til eiendom.

## Åpent etter første versjon

- Om FINN-henting virker fra Vercel. Sjekkes ved første utrulling; innliming
  er reserven.
- Trinn to: AI-lesing av annonsetekst, kilder for leie og verdi, måltall.
