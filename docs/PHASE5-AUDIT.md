# MHN Visual Sets – Phase 5 Abschluss- & Verifikationsbericht

**Stand:** 2026-12-26  
**Katalog-Version:** `2026-12-26` (`775` Waffen, `375` Rüstungen, `73` Monster, `146` Skills, `36` Driftsmelt-Skills)  
**Engine-Version:** `5.0.0` (`js/engine.js`)  
**Optimizer-Version:** `5.0.0` (`js/optimizer.js`)  
**Checkpoint-Schema:** `5.0.0` (`js/checkpoint.js`)  
**Maschinenlesbarer Report:** `data/phase5-audit-report.json` · **Checkpoint-Index:** `data/checkpoint-index.json`

---

## 1. Gesamtergebnis (Phase 4 → Phase 5 nach 2 fortgesetzten Durchläufen)

| Kennzahl | Phase 4 (v4.1) | Phase 5 Pass 1 (Fresh) | Phase 5 Pass 2 (Fortgesetzt) |
|---|---:|---:|---:|
| Builds gesamt (14 Klassen · 9 Modi) | 124 | 124 | **124** |
| **`RECHNERISCH_OPTIMAL` (0,00 %, `LB === UB`)** | 10 | 9 *(nach Pareto-Fix)* | **14 (alle 14 Beginner-Klassen!)** |
| **`TEILWEISE_GEPRUEFT`** | 114 | 115 | **110** |
| **`RECHNERISCH_GEPRUEFT`** | 0 | 0 | **0** |
| **`EXTERN_VALIDIERT` / `COMMUNITY_BESTAETIGT`** | 0 / 0 | 0 / 0 | **0 / 0** |
| **`VERALTET` / `NICHT_GEPRUEFT`** | 0 / 0 | 0 / 0 | **0 / 0** |
| **`S+ META` / `S META` (unbelegt)** | 0 / 0 | 0 / 0 | **0 / 0** |
| Wiederaufgenommene Suchläufe (`resumeCount >= 1`) | 0 | 0 | **115** *(alle 115 UB reduziert!)* |
| Minimale Optimalitätslücke | 0,00 % | 0,00 % | **0,00 %** |
| **Mediane Optimalitätslücke** | 72,72 % | 69,95 % | **62,70 %** *(-10,02 pp)* |
| **Durchschnittliche Optimalitätslücke** | 61,16 % | 60,72 % | **55,61 %** *(-5,55 pp)* |
| Maximale Optimalitätslücke | 85,51 % | 85,39 % | **84,52 %** |
| Kumulative CPU-Rechenzeit (8 Worker) | 222,7 s | 519,8 s | **958,5 s** |

---

## 2. Ergebnisse pro Optimierungsmodus (A–I)

| Modus | Builds | Optimal (0,00 %) | Teilweise geprüft | Min Lücke | Ø Lücke | Max Lücke |
|---|---:|---:|---:|---:|---:|---:|
| `BEGINNER` | 14 | **14 / 14** | **0** | **0,00 %** | **0,00 %** | **0,00 %** |
| `RAW_META` | 14 | 0 | 14 | 30,25 % | 49,79 % | 68,63 % |
| `REAL_DPS` | 14 | 0 | 14 | 24,93 % | 51,12 % | 66,34 % |
| `FARM` | 14 | 0 | 14 | 39,27 % | 53,32 % | 72,59 % |
| `STATUS_META` | 12 | 0 | 12 | 45,03 % | 61,26 % | 67,86 % |
| `ELEMENT_META` | 14 | 0 | 14 | 50,02 % | 67,40 % | 80,19 % |
| `COMFORT` | 14 | 0 | 14 | 57,38 % | 70,07 % | 84,52 % |
| `MAX_DPS` | 14 | 0 | 14 | 54,06 % | 71,60 % | 84,37 % |
| `ENDGAME` | 14 | 0 | 14 | 73,29 % | 76,77 % | 82,31 % |

---

## 3. Wichtige mathematische Funde & Korrekturen in Phase 5

1. **Durch den 25-fach randomisierten unabhängigen Fuzzer entdeckter Pareto-Bug behoben:**
   - In `getRelevantSkillsForConfig()` (`js/optimizer.js`) wurden `FOCUS` (`> 0.1`), `AIRBORNE` (`> 0.05`) und `CHARGE_UP` (`> 0.15`) mit höheren Schwellenwerten geprüft als in `js/engine.js` (`> 0`). Dadurch konnte z. B. bei Morph-Axt (`chargeRatio = 0.08`) eine Rüstung mit `Fokus` fälschlicherweise per Pareto verworfen werden (`Trial 20: VELKHANA_SWITCHAXE`, `3600` vs. Brute-Force `3622`).
   - Alle drei Schwellenwerte wurden exakt auf `> 0` an `js/engine.js` angeglichen. Nach dem Fix bestanden alle 25 zufälligen Admissibility-Fuzz-Läufe mit `0` Abweichungen.
   - Zusätzlich wurde `HEROICS` für `ENDGAME` (nutzt 20 % `maxDps`) ergänzt, `PEAK_PERFORMANCE` verlustfrei auf Modi mit `hpPct >= 100` begrenzt und `preserveAffEq` exakt an das reale Vorhandensein von `BRUTAL_STRIKE` im jeweiligen Suchraum gebunden.
2. **Persistente, prüfsummengesicherte Checkpoints (`js/checkpoint.js`):**
   - Speichert verlustfrei alle offenen Suchknoten (`[depth, ub, slots, ...paretoIndices]`), `slotOrder`, `bestPool`, `lowerBound`, `upperBound`, `evaluatedCount`, `prunedByBoundCount`, `cumulativeDurationMs`, `resumeCount`, `configHash`, Versionsstände (`catalogVersion`, `engineVersion`, `optimizerVersion`, `schemaVersion`) und eine deterministische 64-Bit-Checksumme.
   - Beschädigte oder inkompatible Checkpoints werden strikt abgelehnt (niemals stillschweigend mit falschen Annahmen fortgesetzt).
   - Im Browser über kooperativ zeitgeslicete Web-Worker-Aufrufe (`js/optimizer.worker.js`) pausierbar und über den Button **„Suche fortsetzen“** wiederaufnehmbar.
3. **Verschärfte admissible obere Schranken (`js/optimizer.js` + `js/engine.js`):**
   - Zusätzliche konvex-sichere pro-Slot-Caps für positive Affinität (`_maxAffinityCap`, ausschließlich aktiv wenn `!BRUTAL_STRIKE`), Teilezerstörer (`FARM`), Komfort (`COMFORT`), sowie `analyzeWeaponSpec()`-Wiederverwendung, Prefix-UB-Memoization (`ubMemo`) und Fast-Path in `optimizeDriftsmeltsExact()` & `buildSkillAggregateFromMap()`.

---

## 4. Strenge Abgrenzung der Nachweise

- **Selbst ausgeführte automatisierte Tests (`node tests/run_tests.mjs`):** **11 / 11 Testgruppen bestanden, 0 fehlgeschlagen**:
  - `9.1` Unabhängige Brute-Force-Referenzen (`BF-1` Driftsmelting inkl. Secret-Schwelle & Kritische Wildheit, `BF-2` Rüstung über 5 Modi inkl. Blasentanz+Wiederbelebung & Nergigante-Konflikte, `BF-3` kombiniert Rüstung × Driftsmelting).
  - `9.2` 25 zufällige kleine/mittlere Konfigurationen (`ADMISSIBILITY-FUZZ`): Prüfung von `UB >= tatsächliches Brute-Force-Optimum` sowohl bei frühem Abbruch (`6` Knoten) als auch bei exaktem Abschluss (`0,00 %`).
  - `9.3` Checkpoint-Suite (`CHECKPOINT-1` mehrfaches Pause/Resume == ununterbrochener Lauf + idempotente Doppel-Fortsetzung, `CHECKPOINT-2` Ablehnung manipulierter Checksumme & inkompatibler Engine/Katalog/ConfigHash-Versionen, `CHECKPOINT-3` Simulation von `NODE_LIMIT`, `TIME_LIMIT`, `PAUSED` → `TEILWEISE_GEPRUEFT`).
  - `9.4` Vollständigkeit (`124` Builds, `14` Klassen, `9` Modi), Status-/Lücken-/Schema-Integrität (`25` Felder), 14 Waffenklassen + MHNowCalc-Kernformeln, UI-DOM-IDs & Service Worker `v6`.
- **Mathematisch bewiesen (innerhalb des dokumentierten Modells):**
  - Verlustfreiheit der konvex-sicheren Per-Slot-Caps (`effect(L) <= L * max_k(effect(k)/k)`) und der `RECHNERISCH_OPTIMAL`-Eigenschaft (`openNodeCount === 0`, `LB === UB`, Lücke `0,00 %`) für alle `14 / 14` Beginner-Builds.
- **Empirisch überprüft (kein formaler maschinengeprüfter Beweis über alle denkbaren Edge-Cases):**
  - 25 randomisierte Fuzz-Konfigurationen und 3 gezielte Brute-Force-Referenzszenarien ohne eine einzige Schrankenverletzung.
- **Extern validierte Spielmechaniken vs. Builds:**
  - Kernformeln der Engine (Steps ①–④, ⑧, ⑩, Kritische Wildheit Roh-Only & -10..-30 % Affinität, Gewehrlanzen-Grad-Basis) sind gegen `mhnowcalc.com` & offizielle `monsterhunternow.com`-Daten abgeglichen.
  - Einzelne Builds besitzen noch **keine** build-spezifischen externen Vergleichsprotokolle → `EXTERN_VALIDIERT = 0`, `COMMUNITY_BESTAETIGT = 0`.

---

## 5. Fortsetzung offener Builds & verbleibende Grenzen

Alle `110` weiterhin offenen (`TEILWEISE_GEPRUEFT`) Builds können jederzeit ohne Verlust der bisherigen `958,5 s` Rechenarbeit weitergeführt werden:

```bash
node scripts/resume_builds.mjs --workers=8 --budget-scale=2.0
```

**Offene mathematische Herausforderungen:**
- Bei den großen Grad-8/Endgame-Suchräumen (`9M–78M` Pareto-Rüstungskombinationen × bis zu `5` Driftsmelt-Slots) bleibt die verbleibende Optimalitätslücke nach ~8–10 s CPU pro Build bei `25 %–84 %`, weil die Per-Slot-Skill-Envelope-Relaxation auf Tiefe 1–2 noch mehrere sich gegenseitig ausschließende Rüstungsteile innerhalb getrennter Faktoren (Roh × Affinität × Global) gleichzeitig zulässt. Für noch schnellere Konvergenz auf `0,00 %` bei Grad-8-Endgame-Builds wäre künftig eine gekoppelte LP-/MILP- oder log-additive Dual-Schranke sinnvoll.
- Lokale Open-Node-Checkpoints (`data/checkpoints/*.json`, aktuell ~148 MB über alle 110 offenen Heaps) bleiben lokal erhalten (`.gitignore`), während `data/checkpoint-index.json` (68 KB) und `data/phase5-audit-report.json` (4 KB) im GitHub-Repository versioniert sind.
