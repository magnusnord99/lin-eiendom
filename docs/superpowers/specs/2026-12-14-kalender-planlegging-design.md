# Kalender: dra for å endre perioder, og planleggingsmodus

Dato: 2026-12-14. Status: godkjent av Magnus 2026-12-14.

## Hvorfor

Kalenderen i `/admin/kalender` viser oppgaver og ledig-markeringer, men den
er bare til å se på. For å flytte en ferdigdato må man inn på oppgaven, og
kalenderen sier ingenting om hvor mye arbeid som ligger på hver dag. Magnus
vil bruke kalenderen til å planlegge: dra i periodene og se med en gang om
kabalen går opp, altså om timene som er planlagt får plass på de dagene folk
er ledige.

## Mål

- En oppgave vises som én sammenhengende stripe over dagene den varer, og
  start- og sluttkanten kan dras for å forlenge eller forkorte den.
- Egne ledig-markeringer (ledig og ikke ledig) vises som sammenhengende
  striper og kan dras på samme måte.
- En planleggingsmodus viser timer per dag, per person og per oppgave, holdt
  opp mot hvem som er ledig, og tallene følger med mens man drar.

## Ikke mål

- Flytte en hel stripe ved å dra i midten. Bare kantene kan dras.
- Arbeidshendelser forblir på én dag og kan ikke dras.
- Ingen ny tabell og ingen migrasjon.
- Faktisk førte timer (Timeregistrering) trekkes ikke fra. De er ført på
  delprosjekt, ikke på oppgave, så det finnes ingen kobling å regne med.
- Dra og slipp på tvers av måneder. Man drar innenfor dagene som vises.

## Antimål

- Tall som ser presise ut, men bygger på skjulte antakelser. Antakelsene
  under skal stå i klartekst i planleggingsmodusen.
- At et uhell med musa endrer datoer uten at man merker det. Hver endring
  skal vises tydelig og kunne angres.

## Slik virker det i dag

- `app/admin/(protected)/kalender/page.tsx` henter data for ankermånedens
  hele uker og sender dem til `KalenderGrid.tsx` (klientkomponent).
- Hver dagrute er en knapp med små brikker inni. En oppgave over fem dager er
  fem løse brikker. Bare tre oppgaver vises per dag, resten blir «+N».
- `Oppgave` har `start`, `frist` (planlagt ferdig) og `estimerteTimer`.
  `oppgavePeriode()` i `lib/oppgave.ts` avgjør hvilke dager den vises på.
- `Tilgjengelighet` er én rad per bruker per dag (`@@unique([brukerId, dato])`),
  med status `ledig`/`ikke_ledig` og valgfritt klokkeslett. En bruker kan bare
  endre sine egne.

## Tilnærminger

**Ledig-markering over flere dager**

1. *Behold én rad per dag, vis sammenhengende dager som én stripe (valgt).*
   Like nabodager for samme person (samme status og klokkeslett) tegnes som
   én stripe. Å dra i kanten legger til eller fjerner dagrader. Ingen
   migrasjon, og telling av ledige og alt annet som leser tabellen virker
   som før. Ulempe: to perioder som ligger inntil hverandre og er like,
   blir én stripe.
2. *Ny periodemodell med fra- og til-dato.* Ryddigere på papiret, men krever
   migrasjon i Turso, omskriving av ukentlig gjentakelse, telling og
   overlappsregler. Mye arbeid for en forskjell brukeren ikke ser.

**Striper og dra**

1. *CSS-rutenett per uke og egne pekerhendelser (valgt).* Hver ukerad er et
   rutenett med sju kolonner der stripene spenner over kolonner, og høyden
   følger antall striper. Dra gjøres med pointer events og
   `elementFromPoint` for å finne dagen under pekeren. Ingen ny avhengighet,
   virker med mus og berøring.
2. *Et dra-og-slipp-bibliotek (f.eks. dnd-kit).* Laget for å flytte ting, ikke
   for å endre størrelse på tvers av rader. Ville uansett kreve egen kode.
3. *Et ferdig kalenderbibliotek (f.eks. FullCalendar).* Gir dra gratis, men
   erstatter hele rutenettet, mørk modus og dagpanelet som finnes i dag.

Magnus har overlatt «hvordan» til byggeren. Valgene over er byggerens.

## Design

### Striper

Hver ukerad tegnes som et rutenett: dagnummer øverst, deretter én linje per
stripe. En stripe som krysser en ukegrense fortsetter på neste rad. Rekkefølge
ovenfra: ledig-markeringer, arbeidshendelser (én dag, som før), oppgaver.
Fargene er de samme som i dag. Ferdigdagen på en oppgave beholder «✓».

I vanlig modus vises høyst fire oppgavelinjer per uke, med «+N oppgaver» på
dagene som har flere. I planleggingsmodus vises alle.

```
 Man     Tir     Ons     Tor     Fre     Lør     Søn
 14      15      16      17      18      19      20
‖● Magnus ledig ───────────────‖
‖Fikse gjerde ──────── ✓‖
        ‖Vinduer utvendig ─────────────── ✓‖
                ‖fullføre veranda ────────────────────▶
```

`‖` er håndtak som kan dras. `▶` betyr at stripen fortsetter i neste uke.

### Dra i en oppgave

- Høyre kant setter ferdigdato (`frist`). Venstre kant setter `start`.
- Start kan ikke dras forbi ferdig, og omvendt. Minste lengde er én dag.
- Mangler oppgaven start når høyre kant dras, settes start til dagen stripen
  begynte på, så stripen ikke krymper til én dag. Dras venstre kant på en
  oppgave uten ferdigdato, settes bare start.
- Alle innloggede kan dra i alle oppgaver, slik alle kan redigere dem i dag.
- Lagres med en ny, smal handling som bare endrer `start` og `frist` og ikke
  rører ansvarlige eller andre felt.

### Dra i en ledig-markering

- Bare egne markeringer har håndtak.
- Å dra utover legger til dager med samme status og klokkeslett. Å dra innover
  fjerner dager. Minst én dag blir stående; sletting gjøres i dagpanelet.
- Dras en stripe over dager der man har en annen markering, overskrives de.
  Det er samme regel som «Til og med» i dagpanelet har i dag.

### Felles for all draing

- Mens man drar, vises ny periode som forhåndsvisning, og en liten etikett
  viser datoene («15.12 – 19.12, 5 dager»).
- Ved slipp lagres endringen. Feiler den, går stripen tilbake og feilen vises.
- Etter lagring vises en kort melding med «Angre». For en oppgave settes de
  gamle datoene tilbake. For en ledig-markering gjenopprettes dagene nøyaktig
  slik de var, også markeringer som ble overskrevet eller fjernet. Handlingen
  returnerer derfor et øyeblikksbilde av de berørte dagene, og en egen
  handling legger det tilbake.
- Escape avbryter mens man drar. Et vanlig klikk på en dag åpner dagpanelet
  som før.

### Planleggingsmodus

En knapp «Planlegg» ved siden av Måned/Uke. Valget ligger i adressen
(`?modus=planlegg`) så det overlever blaing mellom måneder.

**Regnereglene** (vises som en kort forklaring i modusen):

- En oppgaves estimerte timer fordeles jevnt på dagene som gjenstår av
  perioden, altså fra i dag (eller start, hvis den er senere) til ferdigdato,
  helger medregnet. Hele estimatet regnes som gjenstående, siden førte timer
  ikke er koblet til oppgaver. Dager som er passert får ingen timer.
- Oppgaver som ikke har både start og ferdigdato fordeles ikke. Det gjelder
  oppgaver med bare ferdigdato og oppgaver som pågår uten ferdigdato. De
  listes under «ikke med i regnestykket» med timene sine.
- Timene deles likt mellom de ansvarlige. Uten ansvarlig havner de under
  «Ikke tildelt».
- Kapasitet per person per dag: ledig med klokkeslett gir timene mellom
  klokkeslettene. Ledig hele dagen gir 8 timer. Ikke ledig hele dagen gir 0.
  Ikke ledig med klokkeslett gir 8 minus de timene. Ingen markering betyr
  ukjent kapasitet, og gir ingen dom.
- En dag er overbooket for en person når planlagte timer er høyere enn
  kjent kapasitet.

**I dagrutene:** sum planlagte timer for dagen (f.eks. «12,5 t»), og rødt
merke når minst én person er overbooket.

**Oppsummering for perioden.** Perioden er kalendermåneden (ikke
utfyllingsdagene fra nabomånedene), eller uka i ukevisning. Av en oppgave som
krysser periodegrensen teller bare timene som faller på dager i perioden.

- Planlagte timer totalt, antall dager med arbeid, snitt timer per arbeidsdag.
- Per person: planlagte timer, ledige dager, kapasitet i timer, snitt per
  ledig dag, differanse (kapasitet minus planlagt), antall overbookede dager.
  Kapasitet og differanse regnes bare på dager med kjent kapasitet. Timer
  som faller på dager uten markering vises som et eget tall («på dager uten
  markering»), så differansen ikke blir misvisende negativ.
- Ikke tildelte timer.
- Det som ikke kommer med i regnestykket, med antall og timer: oppgaver uten
  estimat, oppgaver uten både start og ferdigdato, og oppgaver som er over
  ferdigdato.

**Per oppgave:** klikk en stripe i planleggingsmodus for å se estimerte timer,
antall dager, snitt timer per dag, timer per person per dag, ansvarlige og
lenke til oppgaven. Tallene endrer seg mens man drar i stripen.

**Per dag:** dagpanelet får en linje per person: planlagt, kapasitet, og
hvilke oppgaver timene kommer fra.

### Kode

- Ren logikk i en ny `lib/kalenderplan.ts` med tester: fordeling av timer,
  kapasitet, sammenslåing av ledig-dager til striper, plassering av striper i
  linjer per uke.
- Nye serverhandlinger i `kalender/actions.ts`: sett oppgavedatoer, og endre
  egen ledig-periode (legg til og fjern dager i én transaksjon).
- `KalenderGrid.tsx` deles opp: rutenett med striper, dra-logikk, og
  planleggingspanel som egne filer.
- `page.tsx` sender i tillegg `estimerteTimer` og ansvarliges id-er.

## Overlatt til byggeren

- Nøyaktig utseende på håndtak, forhåndsvisning og oppsummering, innenfor
  dagens farger og mørk modus.
- Hvordan dra-tilstanden holdes i React.
- Avrunding og visning av timer (norsk komma, én desimal).

## Byggerens valg som Magnus bør se over

- Ledig hele dagen regnes som 8 timer.
- Helger teller som vanlige dager når timer fordeles.
- Timer deles likt mellom ansvarlige.
- Høyst fire oppgavelinjer i vanlig modus.
- Timer fordeles bare på dager fra i dag og fremover, med hele estimatet som
  gjenstående.
- Oppgaver uten både start og ferdigdato holdes utenfor regnestykket.
- Differanse per person regnes bare på dager med kjent kapasitet.
- Arbeidshendelser dras ikke.
