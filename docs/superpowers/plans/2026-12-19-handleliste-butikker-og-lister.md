# Handleliste: butikker og flere lister — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Varer får butikk (lagret felles) og hører til en av flere lister per dag.

**Architecture:** To nye tabeller uten relasjoner; `lib/handleliste.ts` får funksjoner for lister og butikker og
returnerer hele dagen (lister, varer, butikker) i `Handleliste`. Panelet viser faner for lister og grupper per butikk.

**Tech Stack:** Next.js 16 server functions, Prisma 7 + libsql, vitest.

**Spec:** `docs/superpowers/specs/2026-12-19-handleliste-butikker-og-lister-design.md`

## Global Constraints

- Nye lister heter «Handletur N»; varer uten butikk står under «Uten butikk».
- Butikknavn og listenavn: 1–60 tegn etter trim.
- Migrasjonen sletter ingenting; eksisterende varer får «Handletur 1» på sin dag.
- Alle innloggede ser og endrer alt (ingen eierskap).

## Review Focus

- To brukere oppretter samme butikk samtidig («byggern» / «Byggern») → én butikk, begge varer får den.
- Vare med `listeId` null (gammel klient under utrulling) → vises i dagens første liste.
- Sletting av butikk som varer bruker → varene står igjen, uten butikk.
- Sletting av liste med varer → avvises med melding.
- Flytte glemte varer inn i en tenkt liste (dag uten lister) → lista opprettes, varene havner der.

---

### Task 1: Skjema, migrasjon og bibliotek

**Files:**
- Modify: `prisma/schema.prisma` (ny `HandlelisteButikk`, `HandlelisteListe`; `listeId Int?`, `butikkId Int?` på `HandlelisteVare`)
- Create: `prisma/migrations/20261219180000_handleliste_butikker_lister/migration.sql` (generert + INSERT/UPDATE for «Handletur 1»)
- Modify: `lib/handlelisteTekst.ts`, `lib/handleliste.ts`
- Test: `lib/handleliste.test.ts`

**Interfaces (Produces):**
- Typer: `ListeVisning {id: number|null, navn, rekkefolge}`, `ButikkVisning {id, navn}`,
  `VareVisning` + `listeId: number|null`, `butikkId: number|null`, `butikk: string|null`,
  `Handleliste {dato, lister, varer, tidligere, butikker}` (varer = alle dagens varer; `listeId` null er normalisert til første listes id).
- `leggTilVarer(prisma, brukerId, dato, tekst, valg?: {listeId?: number|null, butikkId?: number|null}): Promise<number[]>`
- `endreVare(prisma, id, tekst, valg?: {listeId?: number|null, butikkId?: number|null}): Promise<string>`
- `flyttTilDato(prisma, ider, dato, listeId?: number|null): Promise<number>`
- `nyListe(prisma, dato): Promise<number>`, `endreListe(prisma, id, navn)`, `slettListe(prisma, id)` (feil `LISTE_IKKE_TOM` hvis varer)
- `nyButikk(prisma, navn): Promise<number>` (finner eksisterende på nøkkel), `endreButikk(prisma, id, navn)`, `slettButikk(prisma, id)`
- Feiltekster: `TOMT_NAVN`, `LANGT_NAVN`, `LISTE_IKKE_TOM`, `LISTE_FINNES_IKKE`, `BUTIKK_FINNES_IKKE`, `BUTIKK_FINNES` (navnekollisjon ved omdøping)

- [ ] Tester: ny dag gir én tenkt liste (id null, «Handletur 1»); første vare oppretter lista; `nyListe` gir «Handletur 2»;
      varer med butikk får navnet og `sistBrukt` oppdateres; `nyButikk("byggern")` etter «Byggern» gir samme id;
      `slettButikk` nuller varene; `slettListe` med varer kaster `LISTE_IKKE_TOM`; `endreVare` flytter liste/butikk;
      `flyttTilDato` til tenkt liste oppretter den; vare med `listeId` null vises i første liste.
- [ ] Kjør, se at de feiler; implementer; kjør `npx vitest run lib/handleliste.test.ts` → alt grønt.

### Task 2: Server functions og API

**Files:** `app/admin/(protected)/handleliste/actions.ts`, `page.tsx` (leser `?liste=`), `app/api/handleliste/route.ts` (uendret signatur)

- [ ] Actions: `leggTilVarerAction(dato, tekst, valg)`, `endreVareAction(visDato, id, tekst, valg)`, `flyttTilDatoAction(dato, ider, listeId)`,
      `nyListeAction(dato)` (svarer også med ny id), `endreListeAction`, `slettListeAction`, `nyButikkAction(visDato, navn)` (svarer med id),
      `endreButikkAction`, `slettButikkAction`. Nye feiltekster i `HANDLELISTE_BRUKERFEIL`.
- [ ] `npx tsc --noEmit` rent.

### Task 3: Panelet

**Files:** `app/admin/(protected)/handleliste/HandlelistePanel.tsx`

- [ ] Faner for lister (+ Ny liste, gi nytt navn / slett på aktiv fane), butikk-knapper over skrivefeltet (Ingen, butikkene, + Ny butikk, Rediger),
      grupper per butikk med dra-og-slipp innen gruppen, kjøpt-seksjon med butikknavn, endre-modus med valg av butikk og liste.
- [ ] Nettlesertest med to nettlesere: opprett butikker, legg varer, grupper vises, ny liste, flytt vare, gi nytt navn, slett tom liste, mobil og PC.
- [ ] Hele testpakken, tsc, eslint, `next build`.
