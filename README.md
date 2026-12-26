# MHN Visual Sets – Monster Hunter Now Visual & Resumable Build Optimizer (0 €)

Live-Anwendung: **https://visam-byte.github.io/mhn-visual-sets/**  
GitHub-Repository: **https://github.com/ViSam-byte/mhn-visual-sets**

Eine kostenlose, transparente **Monster Hunter Now** Plattform (PWA, Deutsch standardmäßig + DE+EN / EN):

- **Vollständiger offizieller Katalog (`data/mhn-catalog.json`):** Alle **14 Waffenklassen**, **775 Waffen**, **375 Rüstungsteile** (Typ A & Typ B), **73 Monster**, **146 offizielle Fähigkeiten**, **36 Driftsmelt-Fähigkeiten**.
- **Desktop-, Tastatur- & Touch-taugliche horizontale Navigation (`js/hscroll.js`):**
  - Echte `overflow-x: auto`-Scroll-Container mit griffiger Desktop-Scrollbar, sichtbaren `‹`/`›`-Scroll-Pfeilen, Pointer-Event **Drag-to-Scroll** mit 6-px-Schwellenwert & Klick-Unterdrückung nach Ziehen, Mausrad-Horizontalübersetzung sowie vollständiger Tastatursteuerung (`ArrowLeft`/`ArrowRight`/`Home`/`End`/`Enter`).
- **Fortsetzbarer, verlustfreier Build-Optimizer (`js/optimizer.js`, `js/checkpoint.js`, `js/optimizer.worker.js`):**
  - Verlustfreies **Exact-Pareto-Dominanz-Pruning** je Rüstungsslot (inkl. exakter Behandlung nichtmonotoner Konfliktskills wie Kritische Wildheit, Nergigante-Habsucht, Waghalsig, Heldentat).
  - **Best-First Branch-and-Bound** mit konvex-sicheren, nachweislich zulässigen (admissible) oberen Schranken sowie globaler exakter Driftsmelting-Optimierung (`optimizeDriftsmeltsExact`) ohne Top-N-Begrenzung.
  - **Persistente, prüfsummengesicherte Checkpoints (`js/checkpoint.js`):** Pausierbar und verlustfrei fortsetzbar im Browser (Pause/Fortsetzen-Button) sowie per Multi-Worker-CLI (`data/checkpoints/`).
- **Ehrliches Verifikationssystem (`js/verification.js`):**
  - Die 124 gespeicherten Builds werden **nicht** pauschal als vollständig optimal oder als `S+ META` ausgewiesen (`14` `RECHNERISCH_OPTIMAL` auf allen 14 Beginner-Klassen mit `0,00 %` Lücke; `110` `TEILWEISE_GEPRUEFT` mit dokumentierter Lücke und offenen Suchknoten; `0` unbelegte `S+ META`).

---

## Automatische Spieldaten-Updates (GitHub Actions)

MHN Visual Sets aktualisiert offizielle Spielinhalte automatisch über [`.github/workflows/auto-sync-data.yml`](./.github/workflows/auto-sync-data.yml):

- **Datenquelle (Primär):** Offizielle Monster-Hunter-Now-Daten (`https://monsterhunternow.com/de/weapons`, `/en/weapons`, `/de/armor`, `/en/armor`).
- **Automatisch erfasste Spielinhalte:** Neue & geänderte Waffen (inkl. Angriff, Element, Affinität, Grad-Fortschritt G5/G6/G8/G10, Bogen-/Bogengewehr-/Gewehrlanzen-/Phiolen-/Jagdhorn-Specs & `styleCustomizable`-Flag), neue & geänderte Rüstungen (Typ A & B, Slots, Verteidigung, Skills), Monster (Elementschwächen & zerstörbare Teile) sowie offizielle Skill-Effektwerte.
- **Zeitplan:** Täglich um **04:30 UTC** (`cron: '30 4 * * *'`).
- **Manueller Start:** Jederzeit im GitHub-Tab **Actions → Auto-Sync MHN Official Game Data → Run workflow** (optional mit `force_rebuild: true`).
- **Validierung & Fehlerschutz (`scripts/sync_official_data.py`):**
  - Prüft vor jedem Schreiben Schema, Pflichtfelder, ID-Eindeutigkeit, Referenzintegrität über alle Grad-Stufen, Mindest-Bestandsgrenzen sowie einen >15 %-Einbruchschutz.
  - Bei fehlerhaften, leeren oder im Format geänderten Quelldaten bricht das Skript mit Exit-Code `1` ab und lässt `data/mhn-catalog.json` unverändert (atomarer Schreibvorgang).
  - **Idempotenz (`--skip-if-unchanged`):** Vergleicht den deterministischen SHA-256-`contentHash` über alle Spieldaten; unveränderte Daten erzeugen **keine** unnötigen Commits.
- **Automatische Integration & Deployment:**
  - Bei erkannten Änderungen werden alle 124 Builds per `scripts/resume_builds.mjs` unter strikter Beibehaltung der Phase-4/5-Verifikationsregeln neu berechnet, danach müssen `tests/run_tests.mjs` und `tests/test_sync_pipeline.mjs` bestehen.
  - Erst nach bestandenem Test-Gate pusht der Workflow (mit minimaler Berechtigung `contents: write` und Concurrency-Lock) auf `main`, wodurch GitHub Pages die Live-Website automatisch veröffentlicht.
- **GitHub-Einstellungen:** Unter *Settings → Actions → General → Workflow permissions* muss „Read and write permissions“ für GitHub Actions aktiv sein (bei Standard-Workflow-Token über `permissions: contents: write` abgedeckt).
- **Bekannte Grenzen:** Exakte Monster-Trefferzonen-Tabellen (HZV pro Körperteil), exakte Stufenwerte der Style-Customization-Upgrades sowie neue Driftsmelt-Pool-Zuordnungen (sofern nicht im offiziellen Web-JSON gelistet) erfordern weiterhin manuelle Prüfung bzw. Pflege in `DRIFTSMELT_POOL`.

---

## Lokal starten, testen & offene Suchläufe fortsetzen (0 €)

```bash
# 1. Alle automatisierten Testsuiten ausführen (37 Tests gesamt)
node tests/run_tests.mjs           # 11 Tests: Optimizer, 25x Admissibility-Fuzz, Checkpoints, 124 Builds, UI-Integrität
node tests/test_sync_pipeline.mjs  # 7 Tests: Auto-Sync, Validierung, Idempotenz, Modifikation/Entfernung, Offline-Schutz & Integration
node tests/test_browser_ui.mjs     # 19 Tests: Echte Headless-Chrome-Tests: Drag-to-Scroll, Pfeile, Tastatur, Touch, 8 Viewports & E2E-Neuinhalt

# 2. Offizielle Daten lokal abgleichen & offene Builds fortsetzen
python3 scripts/sync_official_data.py --fetch --skip-if-unchanged
node scripts/resume_builds.mjs --workers=8 --budget-scale=1.5

# 3. Lokal im Browser starten
python3 -m http.server 8080
```

---

## Dokumentation & Quellen

- **Audit-Berichte:** [docs/PHASE7-AUDIT.md](./docs/PHASE7-AUDIT.md) · [docs/PHASE6-AUDIT.md](./docs/PHASE6-AUDIT.md) · [docs/PHASE5-AUDIT.md](./docs/PHASE5-AUDIT.md) · [docs/PHASE4-AUDIT.md](./docs/PHASE4-AUDIT.md)
- **Offizielle Ausrüstung, Bilder, Skill-Effekte & Specs:** [monsterhunternow.com](https://monsterhunternow.com/de/weapons)
- **Schadensformeln & Vergleichslogik:** [mhnowcalc.com](https://mhnowcalc.com/)
- **Katalog- & Optimizer-Referenz:** [mhn.quest](https://mhn.quest/)
- **Community-Orientierung:** [mhnow.me](https://mhnow.me/)
