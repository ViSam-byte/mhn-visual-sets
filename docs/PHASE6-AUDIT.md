# MHN Visual Sets – Phase 6 Abschluss- & Auditbericht

**Stand:** 2026-12-26  
**Live-Website:** https://visam-byte.github.io/mhn-visual-sets/  
**GitHub-Repository:** https://github.com/ViSam-byte/mhn-visual-sets

---

## A. Horizontale Desktop-Navigation

### Tatsächlich festgestellte Fehlerursachen (Bestandsaudit)
1. **Quasi unbedienbare Scrollbar am Desktop (`css/style.css`):** `.chip-strip` nutzte lediglich `scrollbar-width: thin` mit `padding-bottom: 4px` und fast unsichtbarer Farbe `rgba(255,255,255,0.15)` ohne `::-webkit-scrollbar`-Definitionen; `.main-tabs` blendete die Scrollbar komplett aus (`scrollbar-width: none; display: none`).
2. **Fehlende Maus-Bedienung:** Weder Drag-to-Scroll noch Mausrad-Horizontalübersetzung noch sichtbare Links-/Rechts-Pfeilbuttons existierten. Mit einer normalen Desktop-Maus war die 15-teilige Waffenleiste (`#weaponCategoryStrip`) faktisch nicht navigierbar.
3. **Scroll- & Fokusverlust bei Klick (`js/app.js`):** Jeder Klick auf einen Waffen-/Modus-Chip ersetzte das gesamte `innerHTML` der Leiste, wodurch Tastaturfokus verloren ging und die Scrollposition springen konnte.
4. **Fehlende Tastatur-Navigation:** `role="tablist"` war gesetzt, jedoch fehlten `role="tab"`, `aria-selected`, Roving `tabindex` und `ArrowLeft`/`ArrowRight`/`Home`/`End`-Handler.

### Implementierte Lösung (`js/hscroll.js`, `css/style.css`, `index.html`, `js/app.js`)
- Neues wiederverwendbares Modul `js/hscroll.js` für alle 5 horizontalen Navigationsleisten (`mainTabsWrap`, `weaponCategoryWrap`, `modeFilterWrap`, `elementFilterWrap`, `verificationFilterWrap`).
- **Native `overflow-x: auto`** mit griffiger 8-px-Desktop-Scrollbar (gold-getönter Thumb mit Hover-Feedback).
- **Pointer-Event Drag-to-Scroll** ausschließlich für Desktop-Maus (`pointerType === 'mouse'`, linker Mausbutton) mit 6-px-Schwellenwert, `setPointerCapture`/`releasePointerCapture`, `.is-dragging`-Textselektionsschutz und Capture-Phase-Klickunterdrückung nach echtem Drag (Touch-Wischen bleibt 100 % nativ!).
- **Mausrad-Horizontalübersetzung** ohne Blockieren des vertikalen Seiten-Scrollens an den Rändern.
- **Semantische Links-/Rechts-Pfeilbuttons (`‹` / `›`)** außerhalb des Scrollbereichs (keine Überdeckung der Chips), mit automatischem `disabled`/`aria-disabled` an den Scrollgrenzen und Ausblendung auf reinen Touch-Geräten (`(hover: none) and (pointer: coarse)`).
- **Vollständige Tastatursteuerung** (`ArrowLeft`, `ArrowRight`, `Home`, `End`, `Enter`/`Space`), Roving `tabindex`, In-Place-Zustandsaktualisierung (`syncStripSelection`) ohne Fokus-/Scrollverlust und `prefers-reduced-motion`-Unterstützung.

---

## B. UI/UX, Responsivität, Performance & Barrierefreiheit

- **Barrierefreiheit:** Skip-to-Content-Link (`.skip-link`), konsistente `:focus-visible`-Gold-Outlines auf allen interaktiven Elementen, vollständige ARIA-Tablist-Semantik, `prefers-reduced-motion`-Regeln.
- **Bedienbarkeit:** Neue **Waffen-Schnellsuche (`#optWeaponSearch`)** direkt im Build-Optimizer über alle 775 Waffen; 1-Klick-Button **„↺ Filter zurücksetzen“ (`#resetFiltersBtn`)** in den Meta-Sets; transparente **Datenstand- & Update-Status-Anzeige (`#updateStatusCard`)** aus echten Metadaten.
- **Responsivität:** `overflow-x: clip` gegen horizontales Seiten-Überlaufen, angepasste mobile Touch-Zielgrößen (`min-height: 38px`) und responsive Tabellen-/Header-Layouts — in echtem Headless Chrome über alle 7 Viewports (`1920×1080`, `1440×900`, `1280×800`, `1024×768`, `768×1024`, `390×844`, `360×800`) mit `0` Überlauf-Fehlern verifiziert.
- **Performance:** In-Place-Chip-Updates statt `innerHTML`-Rebuild, `decoding="async"` auf Bildern, Service-Worker-Cache auf `mhn-visual-sets-v7` aktualisiert.

---

## C. Automatische Spieldaten-Updates & GitHub Actions

- **Gehärtetes Sync-Skript (`scripts/sync_official_data.py`):**
  - 3-fach HTTP-Retry, strikte Vorab-Validierung (`validate_catalog`: Schema, Pflichtfelder, ID-Eindeutigkeit, Referenzintegrität inkl. aller Grad-Stufen G5/G6/G8/G10, Mindestbestandsgrenzen, >15 %-Einbruchschutz).
  - Atomares Schreiben (`tmp` → `os.replace`); bei jedem Fehler sofortiger Abbruch mit Exit-Code `1` unter vollständiger Erhaltung des letzten gültigen Katalogs.
  - Echte Idempotenz über SHA-256-`contentHash` (`--skip-if-unchanged` → `SYNC_STATUS=NO_CHANGES`, keine unnötigen Commits).
- **Workflows unter `.github/workflows/`:**
  - `auto-sync-data.yml`: Täglich `04:30 UTC` + manueller `workflow_dispatch` (optional `force_rebuild`), `permissions: { contents: write }`, Concurrency-Lock (`mhn-data-sync`), verpflichtendes Test-Gate (`run_tests.mjs` + `test_sync_pipeline.mjs`) vor jedem Commit/Push auf `main` (löst GitHub Pages automatisch aus).
  - `ci-tests.yml`: Automatischer Syntax-, Optimizer- und Sync-Test bei jedem Push/PR (`permissions: { contents: read }`).

---

## D. Ausgeführte Tests

1. **Optimizer-, Admissibility-, Checkpoint- & 124-Build-Regression (`node tests/run_tests.mjs`):** **11 / 11 bestanden, 0 fehlgeschlagen** (inkl. 25 zufälliger Admissibility-Fuzz-Läufe; alle 14 `RECHNERISCH_OPTIMAL` und 110 `TEILWEISE_GEPRUEFT` Builds unverändert integer).
2. **Sync-, Validierungs-, Idempotenz- & Neu-Inhalte-Tests (`node tests/test_sync_pipeline.mjs`):** **5 / 5 bestanden, 0 fehlgeschlagen** (simuliert neues Monster + neuen Skill + neue Waffe + neue Rüstung bis in Engine & Optimizer, testet Idempotenz, leeres/defektes HTML, ungültige Skill-Referenz auch in Unter-Graden, ungültigen Angriff `0`, >15 %-Einbruch und Erholung nach Fehler).
3. **Echte Headless-Chrome-Browsertests (`node tests/test_browser_ui.mjs`):** **14 / 14 bestanden, 0 fehlgeschlagen** (echter Maus-Drag mit Klickunterdrückung, Pfeilbuttons + Grenzen, normaler Klick mit Scroll-Erhalt, Tastatursteuerung, Optimizer-Schnellsuche, alle 7 Viewports `1920×1080` bis `360×800`, `0` Runtime-Exceptions).
