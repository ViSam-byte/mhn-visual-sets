# MHN Visual Sets – Monster Hunter Now Visual & Resumable Build Optimizer (0 €)

Live-Anwendung: **https://visam-byte.github.io/mhn-visual-sets/**  
GitHub-Repository: **https://github.com/ViSam-byte/mhn-visual-sets**

Eine kostenlose, transparente **Monster Hunter Now** Plattform (PWA, Deutsch standardmäßig + DE+EN / EN):

- **Vollständiger offizieller Katalog (`data/mhn-catalog.json`):** Alle **14 Waffenklassen**, **775 Waffen**, **375 Rüstungsteile** (Typ A & Typ B), **73 Monster**, **146 offizielle Fähigkeiten**, **36 Driftsmelt-Fähigkeiten**.
- **Fortsetzbarer, verlustfreier Build-Optimizer (`js/optimizer.js`, `js/checkpoint.js`, `js/optimizer.worker.js`):**
  - Verlustfreies **Exact-Pareto-Dominanz-Pruning** je Rüstungsslot (inkl. exakter Behandlung nichtmonotoner Konfliktskills wie Kritische Wildheit, Nergigante-Habsucht, Waghalsig, Heldentat).
  - **Best-First Branch-and-Bound** mit konvex-sicheren, nachweislich zulässigen (admissible) oberen Schranken über Steps ①/② (Rohschaden), Step ④ (Element), Step ⑧ (globale Multiplikatoren), Step ⑩ (positive Affinität ohne Kritische Wildheit), Teilezerstörer (`FARM`) und Komfort (`COMFORT`).
  - **Globale exakte Driftsmelting-Optimierung (`optimizeDriftsmeltsExact`)** über den gesamten legalen Driftsmelt-Pool ohne Top-N-Begrenzung.
  - **Persistente, prüfsummengesicherte Checkpoints (`js/checkpoint.js`):** Suchläufe können jederzeit pausiert, gespeichert und ohne Verlust offener Suchknoten fortgesetzt werden (im Browser per Pause/Fortsetzen-Button und per Multi-Worker-CLI in `data/checkpoints/`).
- **Transparente Schadensberechnung (`js/engine.js` v5.0.0):**
  - Klare Trennung zwischen **Modus 1 (Theoretischer Max-DPS)**, **Modus 2 (Modellierter Praxis-DPS – ausdrücklich kein gemessener Spielwert)** und **Modus 3 (Benutzerdefinierte Kampfbedingungen)**.
  - Alle 9 Optimierungsmodi (**A. Max DPS, B. Real-World DPS, C. Element Meta, D. Raw Meta, E. Status Meta, F. Comfort, G. Farm, H. Beginner, I. Endgame**).
- **Ehrliches Verifikationssystem (`js/verification.js`):**
  - Die 124 gespeicherten Builds werden **nicht** pauschal als vollständig optimal oder als `S+ META` ausgewiesen.
  - Jeder Build trägt seinen tatsächlichen, technisch erzwungenen Status (`RECHNERISCH_OPTIMAL`, `TEILWEISE_GEPRUEFT`, `RECHNERISCH_GEPRUEFT`, `EXTERN_VALIDIERT`, `COMMUNITY_BESTAETIGT`, `NICHT_GEPRUEFT` oder `VERALTET`), seine untere & obere Schranke (`LB` / `UB`), die exakte Optimalitätslücke, offene Suchknoten sowie getrennte Bewertungen für **Berechnungsqualität**, **Build-Qualität** und **unabhängige META-Nachweise**.
  - Aktuelle Live-Kennzahlen über alle 124 Builds stehen in [data/phase5-audit-report.json](./data/phase5-audit-report.json) und im ausführlichen [docs/PHASE5-AUDIT.md](./docs/PHASE5-AUDIT.md).

---

## Lokal starten, testen & offene Suchläufe fortsetzen (0 €)

```bash
# 1. Automatisierte unabhängige Testsuite ausführen
#    (Unabhängige Brute-Force-Referenzen, 25 zufällige Admissibility-Fuzz-Tests,
#     Checkpoint-Pause/Resume- & Korruptionstests, 14 Klassen, 9 Modi, Daten- & UI-Integrität)
node tests/run_tests.mjs

# 2. Alle offenen Builds aus gespeicherten Checkpoints parallel fortsetzen
#    (bereits RECHNERISCH_OPTIMAL Builds werden verlustfrei übersprungen;
#     alle offenen Builds laden ihre gespeicherten offenen Knoten weiter)
node scripts/resume_builds.mjs --workers=8 --budget-scale=1.5

# Optional: Offizielle Daten neu synchronisieren und alle Checkpoints frisch aufbauen
python3 scripts/sync_official_data.py --fetch
node scripts/resume_builds.mjs --fresh --workers=8
node tests/run_tests.mjs

# 3. Lokal im Browser starten
python3 -m http.server 8080
```

---

## Verifikationsstatus & Dokumentation

- **Verifikationslogik:** [js/verification.js](./js/verification.js)
- **Checkpoint-Schema & Integritätsprüfung (64-Bit-Checksumme + Versions-/ConfigHash-Check):** [js/checkpoint.js](./js/checkpoint.js)
- **Audit-Berichte:** [docs/PHASE5-AUDIT.md](./docs/PHASE5-AUDIT.md) · [docs/PHASE4-AUDIT.md](./docs/PHASE4-AUDIT.md)

## Vertrauenswürdige Quellen

- **Offizielle Ausrüstung, Bilder, Skill-Effekte & Specs:** [monsterhunternow.com](https://monsterhunternow.com/de/weapons)
- **Schadensformeln & mathematische Vergleichslogik:** [mhnowcalc.com](https://mhnowcalc.com/)
- **Katalog- & Optimizer-Referenz:** [mhn.quest](https://mhn.quest/)
- **Community-Orientierung (keine ungeprüfte Optimalitätsgarantie):** [mhnow.me](https://mhnow.me/)
