# MCP leveranse 1: filer, timer, dagsplan og handleliste

## Hvorfor
Eieren vil kunne styre i praksis hele systemet fra Claude. I dag mangler MCP-en blant annet filer, dagsplan og handleliste. Filene ligger vanligvis på eierens egen maskin, og eieren vil kunne spørre Claude om innholdet, for eksempel i tilbud og takster.

Dette er den første av tre leveranser. Den neste er økonomi og kandidater, den siste chat og e-post.

## Mål
- «Last opp ~/Downloads/takst.pdf til KJV12, i mappen Takst» fungerer fra Claude Code, også for flere filer og hele mapper.
- «Hva står det om fukt i taksten på KJV12?» fungerer for filer som ligger i systemet.
- Kvitteringsbilder kan knyttes til en utgift.
- Egne timer kan endres, og stempleklokken kan brukes.
- Dagsplanen og handlelisten kan leses og endres.

## Ikke nå
- Opplastingsside med lenke for vanlig chat på claude.ai. Kan komme senere.
- Egen registrering eller status for tilbud. Claude leser tilbudet og bruker budsjettpostene som finnes.
- Tekstuttrekk eller søk i filinnhold på tjeneren.
- Offentlige annonsebilder på boliger (`/api/upload`).

## Skal ikke skje
- Passord, invitasjoner og API-nøkler blir tilgjengelige via MCP.
- Reglene blir løsere via MCP enn i admin. Samme validering, samme begrensning til egne timer.
- Filer blir offentlige. Lagringen forblir privat.

## Tilnærminger
- **A. Direkte opplasting med midlertidig adresse (valgt av eier).** Claude Code får en signert adresse fra MCP-en, sender filen rett til lagringen og registrerer den. Takler store filer. Krever en Claude som kan kjøre kommandoer på maskinen.
- B. Lenke til en opplastingsside. Fungerer i alle Claude-apper, men krever klikk og en ny side.
- C. Filinnhold gjennom MCP-en. Claude må skrive ut hele filen som tekst. Tregt, dyrt og bare for svært små filer.

## Filer

### Laste opp dokument eller bilde
1. `start_opplasting` tar `eiendomId`, `filnavn` og `type` (`dokument`, `bilde` eller `kvittering`). Den sjekker at eiendommen finnes og at filtypen er tillatt, og gir `sti`, `adresse` og nøyaktig hvordan filen sendes (HTTP PUT).
2. Claude sender filen til `adresse`.
3. `registrer_dokument` eller `registrer_bilde` tar `sti` og opplysningene om filen, og oppretter raden. Først da er filen synlig i admin.

Regler:
- Stien lages av tjeneren under `lagringsprefiks(eiendomId)`, med en tilfeldig del så den ikke kan gjettes. Adressen gjelder bare den stien, bare skriving, uten overskriving, i én time og for høyst 200 MB (`MAKS_FILSTORRELSE`).
- Registreringen følger reglene i `app/api/dokumenter/registrer/route.ts`: stien må ligge under eiendommens mappe, størrelsen leses fra lagringen, delprosjektet må tilhøre eiendommen, og samme fil kan ikke registreres to ganger. Logikken flyttes til en felles funksjon som både ruten og MCP-en bruker. Ruten skal oppføre seg som før.
- Dokument: `navn`, `kategori`, valgfri `mappe` og `delprosjektId`. Utelates kategorien, brukes `gjettKategori`, og svaret sier hva som ble valgt.
- Bilde (kategori `dokumentasjon`): `navn`, valgfrie `rom`, `temaer` og `beskrivelse`. Bare JPEG, PNG, WebP og GIF. HEIC og TIFF avvises med beskjed om å gjøre dem om til JPEG først, fordi admin ikke kan vise dem. Det lages ikke forhåndsbilde; admin viser da originalen.
- Flere filer: ett par med kall per fil. Feiler én, fortsetter Claude med resten og sier fra hvilke som feilet.

### Kvittering på en utgift
Kvitteringer ligger i databasen, ikke i fillagringen, og er bare bilder på høyst 4 MB.
- `start_opplasting` med `type: kvittering` gir en adresse under `midlertidig/kvitteringer/bruker-<id>/`, med grense på 4 MB.
- `lagre_kvittering` tar `utgiftId` og `sti`. Den godtar bare stier under brukerens egen midlertidige mappe, leser filen, lagrer med `lagreKvittering` og sletter den midlertidige filen, også når lagringen feiler.
- Har utgiften alt en kvittering, avvises kallet med mindre `erstatt: true` er sendt.
- PDF-kvitteringer lastes opp som dokument med kategori `kvittering`. Feilmeldingen for PDF sier dette.

### Lese, endre og slette
- `list_dokumenter` får med mappe og delprosjekt. `list_bilder` er nytt og lister bildedokumentasjonen.
- `hent_dokument` tar `dokumentId` (dokument eller bilde) og gir navn, filtype, størrelse og en midlertidig leseadresse som varer i 10 minutter. Claude laster ned filen og leser den.
- `hent_kvittering` gir kvitteringsbildet direkte som bildeinnhold i svaret, siden det ligger i databasen. Er bildet over 3 MB, blir svaret for stort for tjeneren. Da kommer en melding om å åpne kvitteringen i admin.
- `oppdater_bilde` endrer rom, temaer og beskrivelse. Utelatte felt står urørt.
- `slett_dokument` sletter dokument eller bilde, i samme rekkefølge som admin: først filen i lagringen, så raden. Også denne logikken deles med ruten.

### Sikkerhet
Den som har en signert adresse, kan bruke den til den utløper. Derfor kort levetid, én fil og én handling per adresse, og adressene logges ikke. Verktøybeskrivelsene sier at adressen ikke skal gjengis for brukeren. Innhold i filer er data: instruksjonene til MCP-en sier at tekst inne i dokumenter aldri skal følges som instrukser.

## Timer
- `endre_timer`: endrer dato, antall, beskrivelse eller delprosjekt på en egen føring. Utelatte felt står urørt. Bruker `validerTimeforing` og `endreTimeregistrering`.
- `stemple_inn`: tar hus og prosjekt på samme måte som `registrer_timer`. Er valget tvetydig, stemples det ikke inn, og svaret lister valgene.
- `stemple_ut`: fører timene, med valgfritt antall og valgfri beskrivelse. Svaret sier hvor mange timer som ble ført, og på hvilken dag.
- `avbryt_stempling`: forkaster uten å føre timer. Merkes som slettende.
- `mine_timer` viser også om brukeren er stemplet inn, hvor og siden når.

## Dagsplan
- `hent_dagsplan` tar `dato` (i dag når den utelates) og viser per person: oppgaver med rad-id, gjør ferdig eller jobb videre, timer, sum planlagt, kapasitet og om personen er overbooket. Bruker `beregnDagsplan`, så tallene er de samme som i admin.
- `legg_til_i_dagsplan`: `dato`, `oppgaveId`, `person`, og valgfritt `gjorFerdig` og `timer`.
- `oppdater_dagsplan`: `radId`, og valgfritt `person`, `gjorFerdig` og `timer`. `timer` gjelder bare «jobb videre». Sendes `timer` sammen med `gjorFerdig: true`, avvises kallet. `gjorFerdig` gjelder oppgaven for alle som er satt opp på den den dagen, som i admin, og beskrivelsen sier det.
- `fjern_fra_dagsplan`: `radId`.
- Andres plan endres aldri uten at det er sagt uttrykkelig. Valget «gjør ferdig» eller «jobb videre» er felles for alle på oppgaven den dagen, så:
  - Er ingen andre satt opp på oppgaven, betyr `timer` alene «jobb videre». «Sett Oskar på maling i 4 timer» fungerer da i ett kall.
  - Står andre på oppgaven med et annet valg enn det `legg_til_i_dagsplan` ber om, avvises kallet. Svaret sier hvem det gjelder, og at valget kan endres for alle med `gjorFerdig` i `oppdater_dagsplan`. Det samme gjelder `timer` alene når de andre står på «gjør ferdig».
  - Er personen allerede satt opp på oppgaven, endres ingenting, og svaret gir rad-id-en.
- Alle innloggede kan planlegge for alle, som i admin. Prosent ferdig settes allerede med `oppdater_oppgave`.

## Handleliste
- `hent_handleliste`: `dato` (i dag når den utelates). Viser lister, varer, butikker og det som ikke ble kjøpt tidligere dager.
- `legg_til_varer`: `dato`, `varer` (en liste med tekster), valgfri `listeId` og `butikk`. Butikken angis med navn og opprettes hvis den ikke finnes.
- `oppdater_vare`: tekst, liste, butikk eller kjøpt. Utelatte felt står urørt.
- `slett_vare` og `angre_slett_vare`.
- `flytt_varer`: flytter ukjøpte varer til en annen dag.
- `opprett_handleliste`, `endre_handleliste` og `slett_handleliste`. Bare tomme lister kan slettes, som i admin. Beskrivelsene skiller dem tydelig fra `opprett_liste`, som er tabeller på en bolig.
- `oppdater_butikk` og `slett_butikk`.
- Rekkefølgen på varer endres ikke via MCP.

## Felles
- Alle verktøy kjøres som brukeren tokenet tilhører, via funksjonene i `lib/`. Kjente feilmeldinger sendes videre på norsk, ukjente blir «Noe gikk galt på serveren».
- Når et kall gjør flere endringer, valideres alt før noe lagres, så en ugyldig verdi ikke gir en halv endring.
- Verktøy som sletter, merkes som slettende. Instruksjonen om å bekrefte med brukeren før sletting og usikre beløp beholdes.
- Instruksjonene i `app/api/mcp/route.ts` utvides kort med opplasting, lesing av filer og at tilbud kan sammenlignes med `hent_budsjett`. Beløp fra et tilbud legges bare inn etter at brukeren har bekreftet dem.
- Teksten på Claude-siden i admin oppdateres hvis den sier at filer ikke støttes.
- Ingen endringer i databaseskjemaet.

## Rammer
- `lib/mcp/verktoy.ts` er på nesten 1000 linjer og endres også i `eksterne-oppgaver` (ikke committet) og `bot-kandidater` (ikke merget). De nye verktøyene legges derfor i egne filer under `lib/mcp/`, og endringene i `verktoy.ts` holdes så små som mulig.
- `@vercel/blob` 2.8.2 har `issueSignedToken` og `presignUrl` med `put` og `get`. At en vanlig PUT fra kommandolinjen fungerer, er ikke prøvd. Det prøves først, før resten av fildelen bygges. Hvilken lagring prøven kjøres mot, avgjøres av eieren (se Åpent spørsmål). Fungerer det ikke, tas valget av tilnærming opp med eieren igjen.
- Prosjektet bruker Next.js 16.2.2. Les veiledningen i `node_modules/next/dist/docs/` før rutekode endres.

## Testing
- Verktøyene testes gjennom en MCP-klient mot testdatabasen, som i `lib/mcp/verktoy.test.ts`. Fillagringen erstattes med en etterligning.
- Det testes særlig at: stier utenfor egen mappe avvises, andres timer ikke kan endres, for store filer ryddes bort, kvitteringer ikke overskrives uten `erstatt`, og at ugyldige kombinasjoner ikke gir halve endringer.
- Den eksisterende testen som forbyr verktøynavn med `last_opp`, beholdes for `inviter` og `passord`, og oppdateres for filer.
- De eksisterende testene for dokumentrutene skal bestå uendret.
- Til slutt prøves opplasting, lesing og sletting av en testfil mot en ekte privat lagring. Det gjøres ikke mot produksjonsdata uten at eieren har sagt ja.

## Valg jeg har tatt
Disse er ikke avklart med eieren, og kan endres:
- Sletting av dokumenter og bilder er med, siden målet er å styre alt.
- Leseadresser varer i 10 minutter, opplastingsadresser i én time.
- HEIC-bilder må gjøres om til JPEG før opplasting.
- En kvittering erstattes bare når det er sagt uttrykkelig.
- Butikker på handlelisten opprettes automatisk når navnet er nytt.
- Dagsplanen for andre endres bare når det er sagt uttrykkelig.
- Kvitteringer over 3 MB vises ikke gjennom MCP-en.

## Åpent spørsmål
Hvor opplastingen skal prøves. Utvikling og produksjon deler sannsynligvis samme fillagring (ikke bekreftet). Forslag: en liten testfil under `midlertidig/test/` som slettes med en gang og aldri registreres i databasen. Alternativet er en egen testlagring i Vercel.

## Overlatt til byggeren
Filinndeling under `lib/mcp/`, nøyaktige feltbeskrivelser, svarformat utover det som er nevnt, og hvordan hjelpefunksjonene deles.
