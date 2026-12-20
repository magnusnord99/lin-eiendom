# Dokumenter som i Google Drive

**Hvorfor:** Man går oftest inn i Dokumenter for å se, ikke for å laste opp. Filene skal komme først.
Godkjent 2026-12-20.

## Hva
- Rutenett eller liste; valget huskes i nettleseren. Sortering på navn, dato og størrelse. Mapper alltid først.
- «+ Ny» (ny mappe, last opp filer, last opp mappe) erstatter opplastingsboksen.
- Filer og mapper kan slippes hvor som helst på siden, eller rett på en mappe. Fremdrift i et lite felt nede i hjørnet.
- Filer og mapper dras til en mappe eller til stien øverst. «Flytt til» i ⋯-menyen gjør det samme på mobil.
- PDF og bilder åpnes i ny fane med et klikk. Andre filer lastes ned.
- Kategorien gjettes fra filnavnet. Kategori og delprosjekt endres i ⋯-menyen.
- Mapper lagres i egen tabell, så tomme mapper blir værende.

## Ikke nå
Merking av flere filer, nytt navn på filer og mapper.

## Tilnærminger
1. **Valgt:** bygge om dagens side med nettleserens egen dra-og-slipp og en mappetabell.
2. Bare nytt utseende: raskere, men tomme mapper forsvinner.
3. Ferdig filbehandler-bibliotek: mer å vedlikeholde, passer dårlig med resten av admin.

## Bygging
- `Dokument.mappe` (sti) er fortsatt fasit for hvor en fil ligger. `Dokumentmappe` gjør at mapper finnes uten filer.
  Mappene som vises er summen av de to, så en manglende rad aldri skjuler en fil.
- En mappe kan ikke flyttes inn i seg selv, eller dit det alt finnes en mappe med samme navn.
- En mapperad slettes bare når ingen filer ligger i eller under den.
- Migrasjonen er et rent tillegg, og må kjøres i produksjon **før** koden rulles ut.

## Plan
1. Tabell, migrasjon med eksisterende mapper, `lib/dokumentmappe.ts` og tester.
2. Registrering, e-postlagring og boligvalg bruker mappetabellen. Visning av PDF. Forhåndsbilder. Tester.
3. Serverhandlinger og ny side.
4. Kontroll i nettleser (skrivebord, mobil, mørk modus), hele testpakken, lint og bygg.
