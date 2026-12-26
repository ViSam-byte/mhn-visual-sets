# MHN Visual Sets – Monster Hunter Now Visual & Build Optimizer (0 €)

Live-App: **https://visam-byte.github.io/mhn-visual-sets/**

Eine vollständige, kostenlose **Monster Hunter Now** Plattform (PWA):
- **Alle 14 Waffenklassen** gleichwertig abgedeckt (**775 offizielle Waffen**, **375 Rüstungsteile** mit Typ A & Typ B, **73 Monster**, **146 offizielle Fähigkeiten**, **36 Driftsmelt-Fähigkeiten**).
- **Interaktiver Build-Optimizer** über den gesamten 375-Rüstungen-Katalog für jede Waffe, jedes Zielmonster, alle 9 Optimierungsrichtungen (**A. Max DPS, B. Real-World DPS, C. Element Meta, D. Raw Meta, E. Status Meta, F. Comfort, G. Farm, H. Beginner, I. Endgame**), Upgrade-Stufen (Grad 5/6/8/10.5), Driftsmelting, Komfort-Pflichtskills und eigenen Rüstungsbestand.
- **Transparente Schadensberechnung (`js/engine.js`)** mit Trennung von theoretischem Max-DPS und praxisnahem Real-World-DPS, Roh-/Element-Aufschlüsselung, Kritischer Wildheit, Kritischem Element, Secret-Skill-Prüfung, Waffen-Specs (Bogen-Pfeiltypen, LBG/HBG-Munition inkl. Rückstoß/Nachladen, Gewehrlanzen-Schusstyp, Energieklingen-Phiole) sowie direktem **Build-Vergleich** & **Teilen per Direktlink**.
- **124 rechnerisch geprüfte Meta-Sets** über alle 14 Waffenklassen und alle 9 Kategorien mit offenem Prüfstatus.

## Lokal starten & testen

```bash
# Automatisierte Tests (Datenintegrität, Schadensberechnung, Optimizer, alle 14 Klassen)
node tests/run_tests.mjs

# Lokal im Browser starten
python3 -m http.server 8080
```

## Offizielle Daten & geprüfte Builds aktualisieren (0 €)

```bash
python3 scripts/sync_official_data.py --fetch
node scripts/generate_verified_builds.mjs
node tests/run_tests.mjs
```

## Vertrauenswürdige Quellen

- **Offizielle Ausrüstung, Bilder, Skill-Effekte & Specs:** [monsterhunternow.com](https://monsterhunternow.com/de/weapons)
- **Schadensformeln & Vergleichslogik:** [mhnowcalc.com](https://mhnowcalc.com/)
- **Katalog- & Optimizer-Referenz:** [mhn.quest](https://mhn.quest/)
- **Community-Builds:** [mhnow.me](https://mhnow.me/)
