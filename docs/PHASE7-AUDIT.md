# MHN Visual Sets – Phase 7 Audit- & Verifikationsbericht

**Ausgangszustand (geprüfter Commit):** `36de5729341feb6b42c7f2726fcda49b802403b7` (`main`)  
**Repository:** https://github.com/ViSam-byte/mhn-visual-sets  
**Live-Website:** https://visam-byte.github.io/mhn-visual-sets/

---

## 1. Bestandsaufnahme & Klassifikation der Befunde

Alle Dateien, Workflows, Katalogdaten, der Optimizer sowie die Live-UI wurden ohne Übernahme früherer Annahmen neu geprüft und in vier Kategorien eingeteilt:

### A. Nachgewiesene Fehler (in Phase 7 behoben)
1. **Desktop Drag-to-Scroll außerhalb des Containers (`js/hscroll.js`):**  
   *Befund:* `setPointerCapture()` wurde erst nach Überschreiten der 6-px-Schwelle gesetzt. Bewegte ein Nutzer den Mauszeiger beim Ansetzen des Ziehens minimal vertikal aus dem 40-px-Streifen heraus, verlor der Container die `pointermove`-Events und der Drag brach ab.  
   *Behebung:* Temporäre `window`-Listener (`pointermove`/`pointerup`/`pointercancel`) werden exakt zwischen `pointerdown` und `pointerup`/`pointercancel` gebunden und beim Loslassen sowie in `destroy()` sauber deregistriert. Nachgewiesen durch neuen Test `[NAV-3B]`.
2. **UI-Vergleichsmodus zerstörte DOM-Zustand (`js/app.js`):**  
   *Befund:* `toggleCompare()` rief bei jedem Klick `renderBuilds()` auf und ersetzte `#buildsGrid.innerHTML` komplett, wodurch angeklickte Buttons sofort vom DOM getrennt wurden und die Scrollposition sprang.  
   *Behebung:* `toggleCompare()` aktualisiert `[data-compare-key]`-Buttons nun direkt in-place ohne Neurendern des gesamten Grids. Nachgewiesen durch `[UI-MODALS]`.
3. **Veralteter Methodik-Text & statische Katalogzahlen in der UI (`index.html`, `js/app.js`):**  
   *Befund:* Im Quellen-Tab standen veraltete v2-Werte (`Wagemut 58%, Verfolgung 55%, Heldentat 5%`), obwohl `js/engine.js` seit Phase 5 das `75s / 80% LP`-Modell (`Wagemut 76%`, `Verfolgung 57%`, `Heldentat 0%` in Praxis) verwendet. Zudem waren `775 Waffen` und `375 Rüstungsteile` statisch im Optimizer-HTML verankert und hätten sich bei künftigen Auto-Sync-Updates nicht automatisch aktualisiert.  
   *Behebung:* Methodik-Text korrigiert; `#optWeaponTotal`, `#optArmorTotal` und Monster-Auswahl werden dynamisch aus `state.catalog` befüllt (nachgewiesen im End-to-End-Browsertest `[E2E-NEW-CONTENT]`).

### B. Nachgewiesene Einschränkungen (transparent dokumentiert & sichtbar gemacht)
1. **Unmodellierte offizielle & künftige Offensiv-Skills (`js/engine.js`, `js/app.js`):**  
   Von 146 offiziellen Skills sind 107 in der Schadens-/Skill-Logik referenziert, 19 rein defensiv (`DEFENCE_BOOST`), 10 Kampf-Utility (`BATTLE_ACTION`), und **10 Offensiv-/Sonderskills** (`FORTIFY`, `ELDER_DRAGON_RESONANCE`, `REVENGE_GUARD`, `HEAVY_BLOW`, `GUARD_REFLECT`, `COUNTER_ATTACK_STRENGTH`, `DEATHGARON`, `PART_BREAKER_TAIL`, `SLUGGER`, `PERFECT_EVADE_AILMENTS_ATTACK_BOOST`) mangels gesicherter Kampf-Trigger-Raten nicht im DPS-Wert modelliert.  
   *Maßnahme:* `evaluateAggregatedBuild()` weist diese (sowie automatisch jeden künftig neu gesyncten unbekannten Offensiv-Skill) jetzt explizit im Feld `ev.unmodeledSkills` aus; im Schadensanalyse-Modal erscheint ein transparenter Hinweis (`Bonus = 0`).
2. **Offizielle Datenquelle (`monsterhunternow.com`):**  
   Liefert zuverlässig alle Waffen (inkl. G5/G6/G8/G10, Specs, `styleCustomizable`), Rüstungen (Typ A & B, Slots, Verteidigung, Skills), Monster (Schwächen, brechbare Teile) und Skill-Effektwerte. Nicht enthalten und daher weiterhin manuell gepflegt: exakte Körperteil-Trefferzonen-Tabellen (HZV), exakte Style-Upgrade-Zahlenwerte sowie neue Driftsmelt-Pool-Zuordnungen.
3. **124 Meta-Builds Verifikationsstand (unverändert streng):**  
   - `14 × RECHNERISCH_OPTIMAL` (alle 14 Beginner-Waffenklassen, Optimalitätslücke exakt `0,00 %`).  
   - `110 × TEILWEISE_GEPRUEFT` (mit dokumentierter Lower/Upper Bound, offenen Knoten, Optimalitätslücke und fortsetzbaren Checkpoints).  
   - `0 × S+ META` / `0 × S META` ohne belastbaren externen Nachweis.

### C. Fehlende Funktionsnachweise vor Phase 7 (jetzt geschlossen)
- Modifizierte Einträge & zulässige kleine Entfernungen (`<15 %`) im Sync-Skript (`[SYNC-6]`).
- Nicht erreichbare Datenquelle (`[SYNC-7]`).
- Drag-Verhalten beim Verlassen des Containers & Pfeil-Überlappungsprüfung (`[NAV-3B]`).
- Tastatur-Auswahl mit `Enter` (`[NAV-5]`), natives Touch-Wischen (`[TOUCH-SWIPE]`) und `375 × 812`-Viewport (`[RESP-375x812]`).
- Durchgängiger Browser-End-to-End-Nachweis `Quelle → Sync → Katalog → Optimizer → UI` (`[E2E-NEW-CONTENT]`).
- Automatische Ausführung der Headless-Chrome-Browsertests direkt in `.github/workflows/ci-tests.yml`.

### D. Bewusst verworfene Änderungen (kein Fehler nachgewiesen)
- Keine Änderung an der mathematischen Optimierungs-Kernlogik (`js/optimizer.js`, `js/checkpoint.js`, `js/verification.js`), da alle 11 Phase-5-Verifikationstests (inkl. unabhängiger Brute-Force-Referenzen und 25× Admissibility-Fuzzing) fehlerfrei bestanden wurden.
- Keine Neugestaltung des bestehenden Dark-Gaming-Designs.

---

## 2. Automatisches Update-Intervall (Dokumentierte Entscheidung)

- **Workflow:** `.github/workflows/auto-sync-data.yml`
- **Intervall:** Täglich um `04:30 UTC` (`cron: '30 4 * * *'`) plus manueller Start via `workflow_dispatch`.
- **Begründung:** Monster Hunter Now veröffentlicht saisonale Updates, Events und neue Monster in der Regel wöchentlich bis mehrwöchentlich, häufig mit serverseitiger Freischaltung gegen `00:00–03:00 UTC`. Ein täglicher Lauf um `04:30 UTC` erkennt neue Inhalte innerhalb von maximal 24 Stunden, verbraucht bei unveränderten Daten dank deterministischem SHA-256-`contentHash` (`--skip-if-unchanged`) nur ~15–20 Sekunden Runner-Zeit und erzeugt **keine** unnötigen Commits.

---

## 3. Lokal ausgeführte automatisierte Testsuiten (Phase 7)

| Testsuite | Befehl | Ergebnis |
|---|---|---|
| JS-Syntaxprüfung (8 Module) | `node --check js/*.js sw.js` | **8 / 8 bestanden** |
| Optimizer, Brute-Force, 25× Admissibility-Fuzz, Checkpoints & 124-Build-Integrität | `node tests/run_tests.mjs` | **11 / 11 bestanden** |
| Auto-Sync, Validierung, Idempotenz, Modifikation/Entfernung, Offline-Schutz & Integration | `node tests/test_sync_pipeline.mjs` | **7 / 7 bestanden** |
| Echte Headless-Chrome-Tests (Drag, Pointer Capture, Pfeile, Tastatur, Touch, Modals, 8 Viewports, E2E-Neuinhalt) | `node tests/test_browser_ui.mjs` | **19 / 19 bestanden** |
| **Gesamt lokal automatisiert** | | **37 / 37 Tests (0 Fehler)** |

---

## 4. Geänderte Dateien in Phase 7

- `js/hscroll.js` — Temporäre `window`-Drag-Listener für stabiles Drag-to-Scroll auch außerhalb des schmalen Navigationsstreifens.
- `js/engine.js` — `MODELED_SKILL_IDS` und `unmodeledSkills`-Ausgabe für transparente Kennzeichnung nicht modellierter Offensiv-/Neu-Skills.
- `js/app.js` — Dynamische Katalog-Zähler (`#optWeaponTotal`, `#optArmorTotal`, Monster-Zähler), Anzeige unmodellierter Skills im Schadens-Modal, In-Place-Update in `toggleCompare()`.
- `index.html` — Korrigierte v5-Praxis-Methodik im Quellen-Tab, dynamische Platzhalter-Spans statt harter Zahlen.
- `sw.js` — Cache-Version auf `mhn-visual-sets-v8` erhöht.
- `.github/workflows/ci-tests.yml` — Echte Headless-Chrome-Browsertests (`tests/test_browser_ui.mjs`) in den CI-Workflow aufgenommen.
- `tests/test_sync_pipeline.mjs` — Erweitert auf 7 Tests (`[SYNC-6]`, `[SYNC-7]`, `unmodeledSkills`-Prüfung).
- `tests/test_browser_ui.mjs` — Erweitert auf 19 Tests (`[NAV-3B]`, `[UI-MODALS]`, `375×812`, `[TOUCH-SWIPE]`, `[E2E-NEW-CONTENT]`, Linux-CI-Flags).
- `README.md` & `docs/PHASE7-AUDIT.md` — Aktualisierte Dokumentation.
