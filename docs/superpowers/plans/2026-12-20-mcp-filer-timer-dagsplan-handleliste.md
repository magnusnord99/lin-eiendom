# MCP leveranse 1 – implementeringsplan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Claude kan håndtere filer, egne timer, dagsplan og handleliste gjennom MCP-en.

**Architecture:** Nye verktøy i egne moduler under `lib/mcp/`, registrert fra `registrerVerktoy` med et felles kontekstobjekt. Fillogikken i API-rutene flyttes til `lib/dokumentlagring.ts`, som rutene og MCP-en deler.

**Tech Stack:** TypeScript, zod, MCP SDK, Prisma/libsql, `@vercel/blob` 2.8.2, vitest.

**Spec:** `docs/superpowers/specs/2026-12-20-mcp-filer-timer-dagsplan-handleliste-design.md`

## Global Constraints
- Ingen skjemaendringer. Tekster på norsk. Små endringer i `lib/mcp/verktoy.ts`.
- Opplastingsadresse: 1 time, `put`, uten overskriving, 200 MB (kvittering 4 MB). Leseadresse: 10 minutter, `get`.
- Validering før skriving. Adresser logges aldri.
- Tester: `npx vitest run <filer> --maxWorkers=5 --testTimeout=60000 --hookTimeout=60000`. De eksisterende rutetestene består uendret.

## Prøve (gjort 2026-12-20)
PUT med `curl --data-binary` mot adresse fra `issueSignedToken` + `presignUrl` virker. For stor fil gir 403, overskriving 400, lesing med skriveadresse 403, usignert lesing 403. Testfilen er slettet. Alle miljøer deler samme fillagring.

## Review Focus
- Filnavn med æøå, mellomrom eller apostrof: navnet beholdes i admin, stien blir trygg. (Task 2)
- Sti fra en annen eiendom eller en annen brukers kvitteringsmappe: avvises, og filen røres ikke. (Task 2)
- `endre_timer` med bare beskrivelse: dato, timer og prosjekt står. (Task 3)
- Timer på en oppgave kollegaer har på «gjør ferdig»: avvises, og ingen rader endres. (Task 4)
- Ny butikk sammen med ugyldig liste: verken butikk eller vare opprettes. (Task 5)

### Task 1: Felles grunnlag
**Files:** Create `lib/mcp/felles.ts`; modify `lib/mcp/verktoy.ts`.
**Produces:** `class Brukerfeil`, `class Innhold { deler }` (rått MCP-innhold), `idSkjema`, `datoSkjema`, `tilDato`, `iso`, `osloIDag()`, `type Verktoysett = { prisma, bruker, verktoy, krevEiendom, krevDelprosjekt, finnBruker }`, `medBrukerfeil(erKjent, fn)`.
- [ ] Flytt hjelperne, re-eksporter `Brukerfeil`, la `verktoy` sende `Innhold` urørt. Eksisterende MCP-tester grønne. Commit.

### Task 2: Filer
**Files:** Create `lib/dokumentlagring.ts`, `lib/mcp/filer.ts`, `lib/mcp/filer.test.ts`; modify `app/api/dokumenter/registrer/route.ts`, `app/api/dokumenter/[id]/route.ts`.
**Produces:** `class LagringFeil extends Error { status }`, `registrerOpplastetFil(prisma, brukerId, raa): Promise<{ id }>`, `slettDokumentMedFil(prisma, id)`, `lagAdresse(sti, "put" | "get", opts)`, `registrerFilverktoy(sett)`.
- [ ] Tester med etterlignet `@vercel/blob`: hele løpet for dokument, bilde og kvittering; fremmede stier; HEIC og PDF-kvittering; for stor fil slettes; `erstatt`; kvittering over 3 MB; sletting der lagringen feiler beholder raden.
- [ ] Implementer, rutetestene grønne uendret, commit.

### Task 3: Timer
**Files:** Create `lib/mcp/timer.ts`, `lib/mcp/timer.test.ts`; modify `verktoy.ts` (`mine_timer` får `stempletInn`).
- [ ] Tester: delvis endring, andres føring avvises, inn/ut/avbryt, tvetydig prosjekt stempler ikke inn. Implementer, commit.

### Task 4: Dagsplan
**Files:** Create `lib/dagsplanValg.ts`, `lib/mcp/dagsplan.ts`, `lib/mcp/dagsplan.test.ts`.
**Produces:** `leggTilMedValg(prisma, { dato, oppgaveId, brukerId, gjorFerdig?, timer? }): Promise<{ radId, fantes }>`, `endrePlanrad(prisma, radId, { brukerId?, gjorFerdig?, timer? })`, begge i én transaksjon.
- [ ] Tester: timer alene gir «jobb videre» når ingen andre er satt opp; konflikt avvises uten endring; uttrykkelig `gjorFerdig` gjelder alle; `timer` + `gjorFerdig: true` avvises; flytting til en som alt står der avvises. Implementer, commit.

### Task 5: Handleliste
**Files:** Create `lib/mcp/handleliste.ts`, `lib/mcp/handleliste.test.ts`.
- [ ] Tester: legg til med ny butikk, delvis endring, kjøpt, slett/angre, flytt, lister, ugyldig liste gir ingen butikk. Implementer, commit.

### Task 6: Instruksjoner og avslutning
**Files:** Modify `app/api/mcp/route.ts`, `app/admin/(protected)/claude/page.tsx`, `lib/mcp/verktoy.test.ts`.
- [ ] Instruksjoner, tekst på Claude-siden, forbudstesten. Full testsuite, `tsc`, `eslint` på endrede filer, `next build`. Uavhengig gjennomgang av hele grenen.
