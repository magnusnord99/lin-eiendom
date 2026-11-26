#!/usr/bin/env python3
"""Trekker ut Spjelkavika-regnearket («Et helvete i Spjelkavika») til det nøytrale
JSON-formatet som scripts/importer-regneark.ts leser (se lib/import/regneark.ts).

Bruk:
    python3 scripts/regneark-til-json.py regneark.xlsx uttrekk.json

Regnearket lastes ned som .xlsx (Fil > Last ned > Microsoft Excel). Krever openpyxl.
Skriptet gjør ingen stille gjetninger: alt som hoppes over eller tolkes skrives ut
som en merknad, og summene skrives ut ved siden av arkets egne totaler slik at de
kan avstemmes før importen kjøres.
"""
import json
import sys
from datetime import date, datetime, timedelta

import openpyxl

EIERE = ["Magnus", "Øystein", "Oskar", "Simen"]
merknader = []


def tekst(verdi):
    if verdi is None:
        return None
    renset = str(verdi).strip()
    return renset or None


def iso(verdi):
    if isinstance(verdi, datetime):
        return verdi.date().isoformat()
    if isinstance(verdi, date):
        return verdi.isoformat()
    return None


def tall(verdi):
    return verdi if isinstance(verdi, (int, float)) and not isinstance(verdi, bool) else None


def pent_tall(verdi):
    """Tall som celletekst: 5405.0 -> "5405", 2848.5 -> "2848,5"."""
    if verdi is None:
        return ""
    if isinstance(verdi, (int, float)):
        if float(verdi).is_integer():
            return str(int(verdi))
        return str(round(verdi, 2)).replace(".", ",")
    return str(verdi).strip()


def betaler(verdi, hvor):
    navn = tekst(verdi)
    if navn is None:
        merknader.append(f"{hvor}: «Betalt av» er tom – føres som betalt fra driftskontoen.")
        return None
    if navn.lower() == "driftskonto":
        return None
    if navn not in EIERE:
        raise SystemExit(f"{hvor}: ukjent betaler «{navn}»")
    return navn


def les_budsjett(ws):
    poster = []
    for r in range(2, ws.max_row + 1):
        gruppe = tekst(ws.cell(r, 1).value)
        prosjekt = tekst(ws.cell(r, 3).value)
        if gruppe is None or prosjekt is None:
            continue
        # Åtte blokker à (Beskrivelse, Pris, Antall, Sum) fra kolonne D.
        for blokk in range(8):
            kol = 4 + blokk * 4
            beskrivelse = tekst(ws.cell(r, kol).value)
            pris = tall(ws.cell(r, kol + 1).value)
            antall = tall(ws.cell(r, kol + 2).value)
            if beskrivelse is None or pris is None:
                continue
            hvor = f"Detaljer prosjektKostnad!{ws.cell(r, kol).coordinate}"
            if antall is None:
                antall = 1
                merknader.append(f"{hvor}: antall mangler – satt til 1.")
            arkets_sum = tall(ws.cell(r, kol + 3).value)
            if arkets_sum is None and pris * antall != 0:
                merknader.append(
                    f"{hvor}: «{prosjekt} / {beskrivelse}» ({pris:g} x {antall:g}) mangler sum-formel i arket og er "
                    f"derfor ikke med i arkets total. Posten importeres, så budsjettet blir {pris * antall:g} kr høyere."
                )
            poster.append({
                "delprosjekt": gruppe,
                "kategori": prosjekt,
                "beskrivelse": beskrivelse,
                "pris": pris,
                "antall": antall,
                "kilde": hvor,
            })
    return poster


def les_utgifter(ws):
    utgifter = []
    for r in range(6, ws.max_row + 1):
        dato = iso(ws.cell(r, 1).value)
        belop = tall(ws.cell(r, 6).value)
        hvor = f"Utgifter!A{r}"
        if dato is None and belop is None:
            continue
        if belop is None:
            # Forhåndsutfylte rader med bare dato/prosjekt.
            continue
        if dato is None:
            raise SystemExit(f"{hvor}: beløp uten dato")
        beskrivelse = tekst(ws.cell(r, 4).value)
        if belop == 0:
            merknader.append(f"{hvor}: beløp 0 («{beskrivelse or ''}») – ikke importert.")
            continue
        utgifter.append({
            "dato": dato,
            "delprosjekt": tekst(ws.cell(r, 2).value),
            "kategori": tekst(ws.cell(r, 3).value),
            "beskrivelse": beskrivelse,
            "leverandor": tekst(ws.cell(r, 5).value),
            "belop": round(belop, 2),
            "betaltAv": betaler(ws.cell(r, 7).value, hvor),
            "kilde": hvor,
        })
    # Sidetabellene «Reise» (I:L) og «Salg/Kjøp» (N:R) skal være tomme.
    for r in range(6, ws.max_row + 1):
        if tall(ws.cell(r, 11).value) or tall(ws.cell(r, 17).value):
            raise SystemExit(f"Utgifter!{r}: sidetabellene Reise/Salg-Kjøp har data som dette skriptet ikke håndterer")
    return utgifter


def les_timer(ws):
    timer = []
    for r in range(5, ws.max_row + 1):
        dato = iso(ws.cell(r, 1).value)
        navn = tekst(ws.cell(r, 2).value)
        antall = tall(ws.cell(r, 4).value)
        if navn is None and antall is None:
            continue
        hvor = f"Timelister!A{r}"
        if dato is None or navn is None or antall is None:
            raise SystemExit(f"{hvor}: ufullstendig rad")
        if navn not in EIERE:
            raise SystemExit(f"{hvor}: ukjent person «{navn}»")
        prosjekt = tekst(ws.cell(r, 3).value)
        if prosjekt is None:
            raise SystemExit(f"{hvor}: prosjekt mangler")
        merke = tekst(ws.cell(r, 5).value)
        timer.append({
            "dato": dato,
            "navn": navn,
            "delprosjekt": prosjekt,
            "timer": antall,
            "beskrivelse": "Felles arbeidsdag" if merke and merke.upper() == "FELLES" else merke,
            "kilde": hvor,
        })
    return timer


def les_innskudd(ws):
    innskudd = []
    for r in range(5, ws.max_row + 1):
        dato = iso(ws.cell(r, 1).value)
        belop = tall(ws.cell(r, 2).value)
        if dato is None and belop is None:
            continue
        hvor = f"Innbetalinger!A{r}"
        if dato is None or belop is None:
            raise SystemExit(f"{hvor}: ufullstendig rad")
        navn = tekst(ws.cell(r, 3).value)
        beskrivelse = None
        if navn is None or navn.lower() == "driftskonto":
            navn = None
            beskrivelse = "Ført som «Driftskonto» i regnearket (ikke knyttet til en eier)"
            merknader.append(
                f"{hvor}: innbetaling på {belop:,.0f} kr er ført med «Driftskonto» som innbetaler. "
                "Importeres som «Lån / annet» – teller i saldoen, men gir ingen eierandel."
            )
        elif navn not in EIERE:
            raise SystemExit(f"{hvor}: ukjent innbetaler «{navn}»")
        if float(belop) != int(belop):
            raise SystemExit(f"{hvor}: innbetaling med øre støttes ikke")
        innskudd.append({"dato": dato, "belop": int(belop), "betaltAv": navn, "beskrivelse": beskrivelse, "kilde": hvor})
    return innskudd


def rad(celler, ferdig=False):
    return {"ferdig": ferdig, "celler": [pent_tall(c) if not isinstance(c, str) else c.strip() for c in celler]}


def les_tabeller(wb):
    tabeller = []

    ws = wb["Vinduer"]
    kolonner = ["Vindu", "Etasje", "Ikke flyttes", "Skal bli større?", "Flyttes hvor?", "Størrelse", "Byggern",
                "Byggern 2", "Spar", "Sparevindu", "Oskar vindu", "Forslag på ny størrelse", "Leverandør (lenke)"]
    rader = []
    for etasje, fra, til in (("Overetasje", 4, 8), ("Førsteetasje", 13, 20)):
        for r in range(fra, til + 1):
            navn = tekst(ws.cell(r, 2).value)
            if navn is None:
                continue
            verdier = [ws.cell(r, k).value for k in range(3, 14)]
            bestilt = (tekst(ws.cell(r, 14).value) or "").lower() == "ja"
            rader.append(rad([navn, "" if navn == "Frakt" else etasje] + verdier, ferdig=bestilt))
    tabeller.append({"navn": "Vinduer – prissammenligning (avkrysset = bestilt)", "kolonner": kolonner,
                     "rader": rader, "avkrysning": True})

    # Mengdelisten under prissammenligningen: blokker adskilt av tomme rader, der
    # første rad i hver blokk er overskriften (Vinduer, Gulv, Tak, Dører, ...).
    rader = []
    gruppe = ""
    for r in range(27, ws.max_row + 1):
        navn = tekst(ws.cell(r, 2).value)
        if navn is None:
            continue
        if tekst(ws.cell(r - 1, 2).value) is None:
            gruppe = navn
            continue
        if navn == "Vinduer strl":
            continue  # kolonneoverskrift inne i Vinduer-blokken
        rader.append(rad([gruppe, navn, ws.cell(r, 3).value, tekst(ws.cell(r, 4).value) or ""]))
    tabeller.append({"navn": "Materialbehov", "kolonner": ["Gruppe", "Materiale", "Mengde", "Merknad"],
                     "rader": rader, "avkrysning": False})

    ws = wb["To watch"]
    rader = []
    tema = ""
    for r in range(4, ws.max_row + 1):
        b, c = tekst(ws.cell(r, 2).value), tekst(ws.cell(r, 3).value)
        if b is None and c is None:
            continue
        if c is None:
            rader.append(rad(["Dører", b]))
            continue
        tema = b or tema
        rader.append(rad([tema, c]))
    tabeller.append({"navn": "To watch – lenker og produkter", "kolonner": ["Tema", "Lenke / produkt"],
                     "rader": rader, "avkrysning": False})

    ws = wb["BAD"]
    rader = [rad([tekst(ws.cell(r, 1).value)], ferdig=(tekst(ws.cell(r, 2).value) or "").upper() == "JA")
             for r in range(2, ws.max_row + 1) if tekst(ws.cell(r, 1).value)]
    tabeller.append({"navn": "Bad – sjekkliste", "kolonner": ["Punkt"], "rader": rader, "avkrysning": True})

    ws = wb["Mål på huset"]
    rader = [rad([tekst(ws.cell(r, 1).value), tekst(ws.cell(r, 2).value) or ""])
             for r in range(4, ws.max_row + 1) if tekst(ws.cell(r, 1).value)]
    tabeller.append({"navn": "Mål på huset", "kolonner": ["Hva", "Mål"], "rader": rader, "avkrysning": False})

    ws = wb["Handleliste mars"]
    rader = []
    for kol in (1, 2):
        butikk = tekst(ws.cell(1, kol).value)
        for r in range(2, ws.max_row + 1):
            vare = tekst(ws.cell(r, kol).value)
            if vare:
                rader.append(rad([butikk, vare]))
    tabeller.append({"navn": "Handleliste mars", "kolonner": ["Butikk", "Vare"], "rader": rader, "avkrysning": True})

    merknader.append("Arket «PLANLØSNING» er en tegning laget av celler og kan ikke importeres som data. "
                     "Last opp et bilde av planløsningen under Dokumenter (kategori tegning).")
    return tabeller


def main():
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    wb = openpyxl.load_workbook(sys.argv[1], data_only=True)

    oversikt = wb["Oversikt"]
    burnup = wb["BurnUp data"]
    prosjektstart = burnup["B1"].value
    antall_perioder = max(int(burnup.cell(r, 1).value) for r in range(2, burnup.max_row + 1)
                          if tall(burnup.cell(r, 1).value))
    planlagt_ferdig = prosjektstart + timedelta(days=14 * antall_perioder)

    budsjett = les_budsjett(wb["Detaljer prosjektKostnad"])
    utgifter = les_utgifter(wb["Utgifter"])
    timer = les_timer(wb["Timelister"])
    innskudd = les_innskudd(wb["Innbetalinger"])
    tabeller = les_tabeller(wb)

    uttrekk = {
        "eiendom": {
            "tittel": "Spjelkavika",
            "adresse": "Spjelkavik",
            "by": "Ålesund",
            "type": "salg",
            "status": "under_oppussing",
            "beskrivelse": "Oppussingsprosjekt i Spjelkavika. Historikken er importert fra regnearket "
                           "«Et helvete i Spjelkavika».",
            "kjopesum": int(oversikt["C3"].value),
            "forventetSalgspris": int(oversikt["C4"].value),
            "budsjettRamme": int(oversikt["C9"].value),
            "estimerteTimer": int(oversikt["C10"].value),
            "prosjektStart": iso(prosjektstart),
            "planlagtFerdig": iso(planlagt_ferdig),
        },
        "budsjett": budsjett,
        "utgifter": utgifter,
        "timer": timer,
        "innskudd": innskudd,
        "tabeller": tabeller,
    }

    with open(sys.argv[2], "w", encoding="utf-8") as fil:
        json.dump(uttrekk, fil, ensure_ascii=False, indent=1)

    sum_utgifter = round(sum(u["belop"] for u in utgifter), 2)
    fra_driftskonto = round(sum(u["belop"] for u in utgifter if u["betaltAv"] is None), 2)
    sum_innskudd = sum(i["belop"] for i in innskudd)
    print("Avstemming mot arkets egne totaler (uttrekk / arket):")
    print(f"  Utgifter:        {sum_utgifter:>12,.2f} / {oversikt['C34'].value:>12,.2f}   ({len(utgifter)} rader)")
    print(f"  Timer:           {sum(t['timer'] for t in timer):>12,.2f} / {oversikt['C11'].value:>12,.2f}   ({len(timer)} rader)")
    print(f"  Innbetalinger:   {sum_innskudd:>12,.2f} / {wb['Innbetalinger']['C3'].value:>12,.2f}   ({len(innskudd)} rader)")
    print(f"  Saldo konto:     {sum_innskudd - fra_driftskonto:>12,.2f} / {oversikt['C35'].value:>12,.2f}")
    print(f"  Budsjett:        {sum(p['pris'] * p['antall'] for p in budsjett):>12,.2f} / {oversikt['C8'].value:>12,.2f}   ({len(budsjett)} poster)")
    print(f"  Lister/tabeller: {len(tabeller)}")
    print("\nMerknader:")
    for merknad in merknader:
        print(f"  - {merknad}")


if __name__ == "__main__":
    main()
