# Handleliste: butikker og flere lister per dag

Godkjent av brukeren 2026-12-19 («kjør på»). Bygger på `2026-12-19-handleliste-design.md`.

## Hvorfor

De handler på flere butikker (Coop Obs, Byggern …) og noen ganger flere ganger samme dag. De vil se hva som
skal kjøpes hvor, og slippe å skrive butikknavnet på nytt hver gang.

## Mål

- Hver vare kan ha en butikk. Butikkene lagres felles og velges med knapper over skrivefeltet.
- Listen deles opp med en overskrift per butikk; varer uten butikk står under «Uten butikk».
- En dag kan ha flere lister (faner). Nye heter «Handletur N» og kan få nytt navn; tomme lister kan slettes.
- En vare kan flyttes til en annen liste samme dag og få en annen butikk når den endres.
- Varene som finnes, havner i «Handletur 1» på sin dag. Ingenting slettes.

## Ikke mål

- Ingen kobling til prosjekter, priser eller mengder.
- Ingen egen rekkefølge på butikkene utover rekkefølgen varene står i.

## Tilnærminger

1. **Butikk-knapper (valgt).** Faste navn, så oppdelingen holder. Litt mer å bygge.
2. Butikk skrevet i teksten («Byggern: panel»). Raskt å skrive, men gir flere stavemåter av samme butikk.

## Valg (mine, lagt fram for brukeren)

- Tabeller: `HandlelisteButikk` (navn, unik nøkkel i små bokstaver, `sistBrukt`), `HandlelisteListe` (dato, navn,
  rekkefølge). `HandlelisteVare` får `listeId?` og `butikkId?` uten relasjoner, som før.
- Migrasjonen lager «Handletur 1» for hver dag med varer og kobler varene dit. En dag uten lister vises med én
  tenkt liste (id null) som opprettes ved første vare. Varer uten liste regnes til dagens første liste.
- Butikkene sorteres etter sist brukt. Slettes en butikk, mister varene butikken men blir stående.
- En liste kan bare slettes når den er tom. Den første lista på en dag kan få nytt navn, men ikke slettes når den er alene.
- Butikkgruppene står i den rekkefølgen den første varen i hver gruppe har; «Uten butikk» sist. Dra og slipp
  flytter varer innen en gruppe. Uten butikker på lista ser den ut som før, uten overskrifter.
- Kjøpte varer står samlet nederst som før, med butikknavnet i liten tekst.
- Glemte varer fra tidligere dager flyttes inn i lista man står i, og beholder butikken.
- Valgt liste står i adressen (`?liste=`), valgt butikk huskes på enheten.
