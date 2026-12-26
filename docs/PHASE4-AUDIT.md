# MHN Visual Sets – Phase 4 Audit- & Verifikationsbericht

**Stand:** 2026-12-26  
**Katalog-Version:** `2026-12-26` (`775` Waffen, `375` Rüstungen, `73` Monster, `146` offizielle Skills, `36` Driftsmelt-Skills)  
**Engine-Version:** `4.1.0` (`js/engine.js`)  
**Optimizer-Version:** `4.1.0` (`js/optimizer.js`)  
**Verifikationsmodul:** `js/verification.js`  
**Maschinenlesbarer Report:** `data/phase4-audit-report.json`

---

## 1. Kernkennzahlen (Vorher vs. Nachher)

| Kennzahl | Vor Phase 4 (v4) | Nach Phase 4 (v4.1) |
|---|---:|---:|
| Ursprünglich untersuchte Builds | 124 | 124 |
| Erfolgreich neu berechnete Builds | 124 | **124** |
| **Exakt optimiert (`RECHNERISCH_OPTIMAL`, Lücke 0,00 %)** | 0 | **10** |
| **Rechnerisch geprüft (`RECHNERISCH_GEPRUEFT`)** | 124 *(fälschlich bei Zeitabbruch)* | **0** |
| **Teilweise geprüft (`TEILWEISE_GEPRUEFT`)** | 0 | **114** |
| **Extern validiert (`EXTERN_VALIDIERT`)** | 0 | **0** *(keine konkreten Build-Referenzen hinterlegt)* |
| **Community-bestätigt (`COMMUNITY_BESTAETIGT`)** | 0 | **0** *(keine konkreten Build-Referenzen hinterlegt)* |
| **Veraltet / Ungeprüft (`VERALTET` / `NICHT_GEPRUEFT`)** | 0 | **0** |
| **Korrigierte `S+ META`-Kennzeichnungen** | 38 unbegründete `S+ META` | **38 korrigiert → 0 verblieben** |
| **Korrigierte `S META`-Kennzeichnungen** | 30 unbegründete `S META` | **30 korrigiert → 0 verblieben** |
| **Abgebrochene Suchen (`TIME_LIMIT`)** | 124 | **114** |
| **Minimale Optimalitätslücke** | 27,96 % | **0,00 %** |
| **Median Optimalitätslücke** | ~85,00 % | **72,72 %** |
| **Durchschnittliche Optimalitätslücke** | 80,20 % | **61,16 %** |
| **Maximale Optimalitätslücke** | 92,93 % | **85,51 %** |

---

## 2. Nachweislich mathematisch optimale Builds (`RECHNERISCH_OPTIMAL`, Lücke = 0,00 %)

Alle 10 folgenden Builds haben den vollständigen verlustfreien Pareto-Suchraum per Branch-and-Bound abgeschlossen (`LB === UB`, `terminationReason = PROVEN_OPTIMAL`, `searchCompleted = true`):

1. `great_sword-beginner` — `LB = UB = 1838` (`547.330` Zustände verlustfrei verworfen, `6.697 ms`)
2. `long_sword-beginner` — `LB = UB = 1800` (`527.943` Zustände verlustfrei verworfen, `2.742 ms`)
3. `sword_shield-beginner` — `LB = UB = 1839` (`732.480` Zustände verlustfrei verworfen, `4.654 ms`)
4. `dual_blades-beginner` — `LB = UB = 1859` (`520.702` Zustände verlustfrei verworfen, `2.917 ms`)
5. `hunting_horn-beginner` — `LB = UB = 1780` (`369.502` Zustände verlustfrei verworfen, `4.001 ms`)
6. `lance-beginner` — `LB = UB = 1800` (`460.005` Zustände verlustfrei verworfen, `2.559 ms`)
7. `gunlance-beginner` — `LB = UB = 1618` (`811.050` Zustände verlustfrei verworfen, `3.061 ms`)
8. `switch_axe-beginner` — `LB = UB = 1886` (`478.049` Zustände verlustfrei verworfen, `4.589 ms`)
9. `insect_glaive-beginner` — `LB = UB = 1830` (`512.278` Zustände verlustfrei verworfen, `3.156 ms`)
10. `bow-beginner` — `LB = UB = 2093` (`378.352` Zustände verlustfrei verworfen, `3.911 ms`)

---

## 3. Ergebnisse pro Optimierungsmodus (A–I)

| Modus | Builds | Optimal (0,00 %) | Teilweise geprüft | Min Lücke | Ø Lücke | Max Lücke |
|---|---:|---:|---:|---:|---:|---:|
| `BEGINNER` | 14 | **10** | 4 | 0,00 % | 2,24 % | 13,98 % |
| `RAW_META` | 14 | 0 | 14 | 34,93 % | 54,03 % | 73,30 % |
| `FARM` | 14 | 0 | 14 | 44,89 % | 59,11 % | 81,00 % |
| `REAL_DPS` | 14 | 0 | 14 | 39,09 % | 60,87 % | 72,94 % |
| `ELEMENT_META` | 14 | 0 | 14 | 57,59 % | 71,01 % | 83,34 % |
| `STATUS_META` | 12 | 0 | 12 | 58,32 % | 73,89 % | 80,98 % |
| `MAX_DPS` | 14 | 0 | 14 | 62,24 % | 76,53 % | 85,51 % |
| `COMFORT` | 14 | 0 | 14 | 64,25 % | 76,94 % | 85,38 % |
| `ENDGAME` | 14 | 0 | 14 | 75,24 % | 77,62 % | 81,79 % |

---

## 4. Wesentliche technische Änderungen in Phase 4

1. **Einheitliches Verifikationssystem (`js/verification.js`):**
   - Erzwingt ausschließlich die 7 definierten Statuswerte plus unabhängige `validationFlags`.
   - Trennt strikt zwischen **A. Berechnungsqualität**, **B. Build-Qualität** und **C. Unabhängigem META-Nachweis**.
   - Verbietet automatische `S+ META`-/`S META`-Vergabe ohne bewiesene Optimalität und konkreten externen/Community-Nachweis.
   - Setzt bei jedem vorzeitigen Suchabbruch (`TIME_LIMIT`, `NODE_LIMIT`, `CANCELLED`) automatisch `TEILWEISE_GEPRUEFT`.
2. **Verschärfte, mathematisch zulässige B&B-Schranken (`js/optimizer.js` + `js/engine.js`):**
   - Konvex-sichere, pro-Slot additive Bucket-Caps für Step ①/② Rohschaden, Step ④ Elementarschaden und Step ⑧ globale Multiplikatoren (inkl. Prefix-Unlock-Sicherheit für Blasentanz + Wiederbelebung / Verschmelzung / Fixieren-Erweiterung).
   - Null-Allokations-Fast-Path (`_fast`, `_skipMax`, `_skipReal`) innerhalb der B&B-Schrankenauswertung (mathematisch bit-identisch, ~5× schneller).
   - B&B-Zeitbudget (`maxBnbMs`) wird getrennt vom Warm-Start gemessen (`tBnb0`), sodass Auto-Driftsmelt-Warmstarts B&B nicht mehr auf `0` Knoten aushungern.
3. **22-Feld-Diagnoseschema (`data/meta-builds.json`):**
   - Jeder der 124 Builds dokumentiert vollständig alle 22 geforderten Felder (`verificationStatus`, `verificationDate`, `catalogVersion`, `engineVersion`, `optimizerVersion`, `searchStrategy`, `searchCompleted`, `isProvablyOptimal`, `optimalityGapPct`, `lowerBound`, `upperBound`, `rawSpace`, `paretoSpace`, `evaluatedCount`, `prunedByBoundCount`, `searchDurationMs`, `terminationReason`, `validationSources`, `validationNotes`, `warnings`, `buildQuality`, `metaEvidence`).
4. **UI-Transparenz (`index.html`, `css/style.css`, `js/app.js`, `sw.js`):**
   - Explizite Sicherheitsaussage auf jeder Karte und im Detailmodal (*„Mathematisch optimal…“* vs. *„Bestes bisher gefundenes Ergebnis – Optimalität nicht nachgewiesen.“*).
   - Neuer Status-Filter-Streifen, 3-Säulen-Verifikationspanel im Analyse-Modal, Live-Optimizer ebenfalls durch `assessBuildVerification()` geleitet, Service Worker auf `mhn-visual-sets-v5` aktualisiert.

---

## 5. Ausgeführte Tests (`tests/run_tests.mjs`)

- **14 / 14 Tests bestanden, 0 fehlgeschlagen** across all 7 mandatory Phase-4 suites (`TEST 1` Vollständigkeit, `TEST 2` Statusintegrität, `TEST 3` Optimalitätslücke & Reproduzierbarkeit, `TEST 4` Suchabbruch-Simulation `NODE_LIMIT`/`TIME_LIMIT`/`CANCELLED`, `TEST 5` Unabhängiges Brute-Force & Admissibility inkl. Blasentanz/Wiederbelebung-Edge-Case, `TEST 6` Datenintegrität & 22-Feld-Schema, `TEST 7` Benutzeroberfläche & Konsistenz).

---

## 6. Offene Probleme & dokumentierte Grenzen

- **Große Grad-8/Endgame-Suchräume (9M–78M Pareto-Kombinationen + bis zu 5 Driftsmelt-Slots):** Trotz spürbar engerer oberer Schranken (Ø Lücke von 80,20 % auf 61,16 % gesenkt) schließen die 114 großen Suchräume im Einzeldurchlauf innerhalb von 0,75–1,1 s nicht auf 0,00 %. Für noch engere Schranken auf großen Suchräumen wären kombinierte LP/ILP- oder komplementäre Dynamische-Programmierungs-Relaxationen (oder fortsetzbare Offline-Checkpoints mit längerer Rechenzeit) erforderlich.
- **Externe Validierung & Community-META-Nachweise:** Aktuell sind `0` Builds als `EXTERN_VALIDIERT` oder `COMMUNITY_BESTAETIGT` gekennzeichnet, weil noch keine strukturierten, build-spezifischen Vergleichsdatensätze mit externer Einzelprüfung je Build hinterlegt wurden. Die Kernformeln der Engine (Steps ①–④, ⑧, ⑩, Kritische Wildheit, Gewehrlanze-Grad-Basis) sind gegen MHNowCalc abgeglichen, nicht jedoch jeder einzelne der 124 Builds separat.
- **Offiziell nicht im Web-JSON dokumentierte Parameter:** Exakte Waffenstil-Stufenwerte (Style Customization) und exakte frame-genaue Monster-Trefferzonen-Tabellen bleiben offen und sind im UI als konfigurierbare bzw. dokumentierte Modellannahmen gekennzeichnet.
