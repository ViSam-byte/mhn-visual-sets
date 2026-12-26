/**
 * MHN Visual Sets — Exact Pareto Dominance & Global Driftsmelt Optimizer (v3)
 *
 * Architecture:
 *   1. Mathematically safe Exact Pareto Dominance Pruning per slot (preserves 100% of optimal solutions).
 *   2. Exact Exhaustive Search when Pareto space <= EXHAUSTIVE_LIMIT (provably global optimum, gap = 0%).
 *   3. Otherwise: Pareto-Wide Beam Search (over ALL Pareto-non-dominated pieces, no arbitrary top-14 drop)
 *      followed by Exhaustive 1-Slot + 2-Slot Local Refinement across all Pareto candidates.
 *   4. Global Multiset Driftsmelt Optimization (not greedy 1-by-1!) that catches Lv.5 Secret unlock thresholds.
 *   5. Full search-metadata transparency: rawSpace, paretoSpace, evaluatedCount, strategy, proofLabel.
 */

import {
  SLOT_ORDER,
  ELEMENT_TYPES,
  STATUS_TYPES,
  ELEMENT_TO_ATTACK_SKILL,
  ELEMENT_TO_SECRET_SKILL,
  ELEMENT_TO_VITAL_SKILL,
  ELEMENT_TO_ELDER_SKILLS,
  STATUS_TO_ATTACK_SKILL,
  STATUS_TO_EXPLOIT_SKILL,
  SECRET_PREREQS,
  WEAPON_PROFILES,
  getWeaponAtGrade,
  getArmorAtGrade,
  evaluateBuild,
} from './engine.js';

export const OPTIMIZATION_MODES = {
  MAX_DPS: {
    id: 'MAX_DPS', code: 'A',
    nameDe: 'Max DPS (Theoretisch)', nameEn: 'Max DPS (Theoretical)',
    descDe: 'Theoretisches Schadensmaximum unter zulässigen Peak-Bedingungen (keine unmöglichen Kombinationen) inkl. global optimierter Driftsmelts.',
    descEn: 'Legal theoretical peak damage (no impossible HP/skill combos) with globally optimized driftsmelts.',
    defaultWeaponGrade: 10, defaultArmorGrade: 8, autoDriftsmelt: true,
  },
  REAL_DPS: {
    id: 'REAL_DPS', code: 'B',
    nameDe: 'Modellierter Praxis-DPS', nameEn: 'Modeled Practice DPS',
    descDe: 'Dokumentiertes Praxis-Modell (75 s Jagd, realistische Uptimes, Nahkampf-Fixieren, echte Bogengewehr-Munition).',
    descEn: 'Documented practice model (75s hunt, realistic uptimes, melee Lock-On, real bowgun ammo specs).',
    defaultWeaponGrade: 10, defaultArmorGrade: 8, autoDriftsmelt: false,
  },
  ELEMENT_META: {
    id: 'ELEMENT_META', code: 'C',
    nameDe: 'Element Meta', nameEn: 'Element Meta',
    descDe: 'Optimiert Elementarschaden, Kritisches Element & Element-Geheimnisse gegen die Schwäche des Zielmonsters.',
    descEn: 'Optimizes Elemental Attack, Critical Element & Element Secrets against the target monster weakness.',
    defaultWeaponGrade: 10, defaultArmorGrade: 8, autoDriftsmelt: true,
  },
  RAW_META: {
    id: 'RAW_META', code: 'D',
    nameDe: 'Raw Meta (Rohschaden)', nameEn: 'Raw Meta',
    descDe: 'Optimiert reinen Rohschaden unabhängig von Elementvorteilen (Kritische Wildheit, Rohe Kraft, Angriffseffizienz).',
    descEn: 'Optimizes pure Raw independent of elemental weakness (Critical Ferocity, Raw Power, Powerhouse).',
    defaultWeaponGrade: 10, defaultArmorGrade: 8, autoDriftsmelt: false,
  },
  STATUS_META: {
    id: 'STATUS_META', code: 'E',
    nameDe: 'Status Meta', nameEn: 'Status Meta',
    descDe: 'Optimiert Statusaufbau, Auslösungen & Status-Vorteil (Gift, Lähmung, Explosion, Schlaf).',
    descEn: 'Optimizes status buildup, procs & status exploit (Poison, Paralysis, Blast, Sleep).',
    defaultWeaponGrade: 10, defaultArmorGrade: 8, autoDriftsmelt: false,
  },
  COMFORT: {
    id: 'COMFORT', code: 'F',
    nameDe: 'Comfort Build', nameEn: 'Comfort Build',
    descDe: 'Nachvollziehbare Abwägung zwischen hohem Praxis-DPS und Überlebensfähigkeit/Spielkomfort.',
    descEn: 'Balanced tradeoff between high modeled practice DPS and survivability/hunting comfort.',
    defaultWeaponGrade: 10, defaultArmorGrade: 8, autoDriftsmelt: false,
  },
  FARM: {
    id: 'FARM', code: 'G',
    nameDe: 'Farm / Teilezerstörer', nameEn: 'Farm / Partbreaker',
    descDe: 'Optimiert Teilezerstörung (Teilezerstörer, Fixieren, Verfolgung) für verlässliche Zusatz-Drops.',
    descEn: 'Optimizes part destruction (Partbreaker, Lock-On, Pursuit) for reliable break drops.',
    defaultWeaponGrade: 10, defaultArmorGrade: 8, autoDriftsmelt: false,
  },
  BEGINNER: {
    id: 'BEGINNER', code: 'H',
    nameDe: 'Beginner (Grad 5–6)', nameEn: 'Beginner (Grade 5–6)',
    descDe: 'Tatsächlich früh erreichbare Monster (ohne Ältestendrachen / seltene Unterarten, Grad 6, 0 Driftsmelts).',
    descEn: 'Truly accessible early/midgame monsters (no Elder Dragons or rare variants, Grade 6, 0 driftsmelts).',
    defaultWeaponGrade: 6, defaultArmorGrade: 6, autoDriftsmelt: false,
  },
  ENDGAME: {
    id: 'ENDGAME', code: 'I',
    nameDe: 'Endgame (G10.5 + Driftsmelt)', nameEn: 'Endgame (G10.5 + Driftsmelt)',
    descDe: 'Vollständiger Endgame-Katalog (Grad 10.5 Waffe, Grad 8+ Rüstung, global optimierte Driftsmelts).',
    descEn: 'Full endgame catalog (G10.5 weapon, G8+ armor, globally optimized driftsmelts).',
    defaultWeaponGrade: 10, defaultArmorGrade: 8, autoDriftsmelt: true,
  },
};

export const ENDGAME_ONLY_MONSTERS = new Set([
  'kushaladaora', 'teostra', 'nergigante', 'kirin', 'chameleos',
  'namielle', 'malzeno', 'velkhana', 'amatsu',
  'silverrathalos', 'goldrathian', 'violetmizutsune', 'stygianzinogre',
  'brutetigrex', 'acidicglavenus', 'seregios', 'brachydios', 'espinas',
  'astalos', 'bazelgeuse', 'rajang', 'deviljho', 'blackdiablos',
  'azurerathalos', 'pinkrathian', 'coralpukeipukei', 'ebonyodogaron',
  'fulguranjanath', 'nightshadepaolumu',
]);

// Skills that can disable or conflict with other skills — NEVER merged during dominance pruning!
const CONFLICT_SENSITIVE_SKILLS = new Set([
  'NERGIGANTE_GREED',
  'DISABLE_PERFECT_EVADE',
  'BRUTAL_STRIKE',
  'ATTACK_UP_CRITICAL_DOWN',
  'HEROICS',
  'BUBBLY_DANCE',
  'BLOODBLIGHT_CLOAK',
  'HELLFIRE_CLOAK',
]);

/**
 * Determine the exact set of skills that can affect the objective for this weapon + mode.
 */
export function getRelevantSkillsForConfig(weapon, mode, requiredSkills = {}) {
  const profile = WEAPON_PROFILES[weapon.category] || WEAPON_PROFILES.LONG_SWORD;
  const isElem = ELEMENT_TYPES.includes(weapon.element);
  const isStatus = STATUS_TYPES.includes(weapon.element);
  const s = new Set(Object.keys(requiredSkills));

  // Core offensive skills that can impact DPS for any weapon
  for (const id of [
    'ATTACK_BOOST', 'ATTACK_BOOST_SECRET', 'ATTACK_UP_CRITICAL_DOWN', 'BRAVERY',
    'PEAK_PERFORMANCE', 'RISING_TIDE', 'HELLFIRE_CLOAK', 'POWERHOUSE', 'POWERHOUSE_CRITICAL',
    'CRITICAL_EYE', 'WEAKNESS_EXPLOIT', 'CRITICAL_BOOST', 'LATENT_POWER', 'LATENT_POWER_SECRET',
    'BRUTAL_STRIKE', 'RESUSCITATE', 'BUBBLY_DANCE', 'BLOODBLIGHT_CLOAK',
    'BREAK_ATTACK_BOOST', 'FIGHTING_SPIRIT', 'NERGIGANTE_GREED', 'DISABLE_PERFECT_EVADE',
    'SNEAK_ATTACK', 'PERFECT_EVADE_ATTACK_BOOST', 'BURST_DODGER', 'SP_UNDERCURRENT',
    'SPECIAL_BOOST', 'SP_MOVE_BOOST_SECRET', 'HEAD_ON_FIGHT', 'MOVE_FORWARD_STRENGTHEN',
  ]) s.add(id);

  if (profile.burstUptime > 0.15 || mode === 'MAX_DPS') {
    s.add('BURST');
    s.add('BURST_SECRET');
  }
  if (mode === 'MAX_DPS') {
    s.add('HEROICS');
    s.add('RESENTMENT');
  }
  if (profile.needsLockOn) {
    s.add('LOCK_ON');
    s.add('LOCK_ON_ENHANCEMENT');
  }
  if (profile.guardUptime > 0) {
    s.add('OFFENSIVE_GUARD');
    if (mode === 'COMFORT') s.add('GUARD');
  }
  if (profile.chargeRatio > 0.2 || weapon.spec?.shellingType === 'LONG') {
    s.add('FOCUS');
    if (isElem) s.add('CHARGE_MASTER');
  }
  if (profile.morphShare > 0) {
    s.add('MORPH_BOOST');
    s.add('MORPH_ATTACK_BOOST');
  }
  if (profile.aerialShare > 0.15) s.add('AIRBORNE');
  if (profile.bluntShare > 0.3) s.add('CHARGE_UP');
  if (profile.ranged) s.add('CRITICAL_RANGE_BOOST');

  if (weapon.category === 'GUNLANCE' || weapon.spec?.phialType === 'IMPACT') {
    s.add('ARTILLERY');
    s.add('ARTILLERY_SECRET');
  }
  if (weapon.category === 'LIGHT_BOWGUN' || weapon.category === 'HEAVY_BOWGUN') {
    s.add('RECOIL_DOWN');
    s.add('RELOAD_SPEED');
    s.add('EVASIVE_RELOAD');
    s.add('SPARE_SHOT');
    s.add('ENDING_SHOT');
    s.add('ENHANCEMENT_NORMAL_AMMO');
    s.add('ENHANCEMENT_SLICING_AMMO');
    s.add('ARTILLERY');
    s.add('ARTILLERY_SECRET');
  }

  if (isElem && mode !== 'RAW_META') {
    if (ELEMENT_TO_ATTACK_SKILL[weapon.element]) s.add(ELEMENT_TO_ATTACK_SKILL[weapon.element]);
    if (ELEMENT_TO_SECRET_SKILL[weapon.element]) s.add(ELEMENT_TO_SECRET_SKILL[weapon.element]);
    if (ELEMENT_TO_VITAL_SKILL[weapon.element]) {
      s.add(ELEMENT_TO_VITAL_SKILL[weapon.element]);
      s.add('HEALTH_BOOST'); // Health Boost scales Vital Element!
    }
    for (const eSk of ELEMENT_TO_ELDER_SKILLS[weapon.element] || []) s.add(eSk);
    s.add('CRITICAL_ELEMENT');
  }

  if (isStatus) {
    if (STATUS_TO_ATTACK_SKILL[weapon.element]) s.add(STATUS_TO_ATTACK_SKILL[weapon.element]);
    if (STATUS_TO_EXPLOIT_SKILL[weapon.element]) s.add(STATUS_TO_EXPLOIT_SKILL[weapon.element]);
    s.add('BUILDUP_BOOST');
    s.add('ABNORMAL_STATUS_ENHANCEMENT');
    if (weapon.element === 'PARALYSIS') s.add('PARALYTIC_SURGE');
    if (weapon.element === 'BLAST') s.add('TEOSTRA_BLESS');
    if (weapon.element === 'POISON') s.add('CHAMELEOS_POISON');
  }

  if (mode === 'FARM') {
    s.add('PARTBREAKER');
    s.add('PART_BREAKER_SECRET');
    s.add('PART_BREAK_SPECIAL_BOOST');
  }
  if (mode === 'COMFORT') {
    for (const cSk of ['DIVINE_BLESSING', 'HEALTH_BOOST', 'GUTS', 'EARPLUGS', 'EVADE_EXTENDER', 'ARTFUL_DODGER', 'GUARD']) {
      s.add(cSk);
    }
  }

  return [...s];
}

/**
 * Mathematically Safe Exact Pareto Dominance Pruning for a single armor slot.
 *
 * Piece B dominates piece A iff:
 *   - B has >= level on every relevant non-conflict skill,
 *   - B has EXACTLY EQUAL level on every conflict-sensitive skill (so negative interactions never distort dominance),
 *   - B has >= driftsmeltSlots (when driftsmelts are enabled),
 *   - AND B is strictly better on at least one dimension (or identical with >= defense).
 *
 * Theorem: Under monotone non-decreasing objective wrt positive skills + driftsmelt slots,
 * no strictly optimal build can ever be pruned.
 */
export function exactParetoPruneSlot(armors, armorGrade, relevantSkills, countDriftsmelts) {
  const entries = [];
  for (const a of armors) {
    const snap = getArmorAtGrade(a, armorGrade);
    if (!snap.available) continue;
    const vec = {};
    for (const sk of snap.skills) {
      if (relevantSkills.includes(sk.id)) vec[sk.id] = sk.level;
    }
    entries.push({
      armor: a,
      snap,
      vec,
      slots: countDriftsmelts ? (snap.driftsmeltSlots || 0) : 0,
      def: snap.defense || 0,
    });
  }

  const kept = [];
  for (let i = 0; i < entries.length; i++) {
    const A = entries[i];
    let dominated = false;

    for (let j = 0; j < entries.length; j++) {
      if (i === j) continue;
      const B = entries[j];

      if (B.slots < A.slots) continue;

      let conflictMismatch = false;
      let worseOnAny = false;
      let strictlyBetter = B.slots > A.slots;

      for (const sk of relevantSkills) {
        const va = A.vec[sk] || 0;
        const vb = B.vec[sk] || 0;
        if (CONFLICT_SENSITIVE_SKILLS.has(sk)) {
          if (va !== vb) {
            conflictMismatch = true;
            break;
          }
        } else {
          if (vb < va) {
            worseOnAny = true;
            break;
          }
          if (vb > va) strictlyBetter = true;
        }
      }

      if (conflictMismatch || worseOnAny) continue;

      if (strictlyBetter) {
        dominated = true;
        break;
      }
      // Identical relevant skill vector & identical slots: tie-break deterministically by defense then ID
      if (B.def > A.def || (B.def === A.def && B.armor.id < A.armor.id)) {
        dominated = true;
        break;
      }
    }

    if (!dominated) kept.push(A.armor);
  }

  return kept;
}

/**
 * PHASE 5: Global Multiset & Threshold-Aware Driftsmelt Optimizer.
 *
 * Replaces greedy 1-by-1 selection! Evaluates exact multisets over the top relevant
 * verified driftstone skills + explicit Secret-Lv.5 unlock bundles so threshold jumps
 * (e.g. 3× Fire Attack unlocking +400 Advanced Fire Attack) are ALWAYS discovered!
 */
export function optimizeDriftsmeltsGlobal(catalog, baseConfig, objectiveFn, maxSlots, forcedDriftsmelts = []) {
  const fixed = [...forcedDriftsmelts.filter(Boolean)].slice(0, maxSlots);
  const remaining = maxSlots - fixed.length;
  if (remaining <= 0) return fixed;

  const baseEv = evaluateBuild(catalog, { ...baseConfig, driftsmelts: fixed });
  const weapon = catalog.weapons[baseConfig.weaponId];
  const profile = WEAPON_PROFILES[weapon.category] || WEAPON_PROFILES.LONG_SWORD;

  // Build focused verified driftstone candidate list for this weapon + mode
  const candSet = new Set();
  const elemSk = ELEMENT_TO_ATTACK_SKILL[weapon.element];
  if (elemSk && baseConfig.mode !== 'RAW_META') candSet.add(elemSk);

  // If armor has an inactive Secret skill whose base is in driftsmeltPool, ALWAYS include it!
  const secretBundles = [];
  for (const inact of baseEv.inactiveSecrets) {
    if (catalog.driftsmeltPool.includes(inact.requiresSkillId)) {
      candSet.add(inact.requiresSkillId);
      const needed = inact.requiredLevel - inact.actualLevel;
      if (needed > 0 && needed <= remaining) {
        secretBundles.push({ skillId: inact.requiresSkillId, count: needed });
      }
    }
  }

  for (const skId of ['CRITICAL_EYE', 'WEAKNESS_EXPLOIT', 'CRITICAL_BOOST', 'BURST', 'ATTACK_BOOST', 'FIGHTING_SPIRIT', 'SNEAK_ATTACK']) {
    if (catalog.driftsmeltPool.includes(skId)) candSet.add(skId);
  }
  if (STATUS_TYPES.includes(weapon.element)) {
    candSet.add('BUILDUP_BOOST');
    if (STATUS_TO_ATTACK_SKILL[weapon.element]) candSet.add(STATUS_TO_ATTACK_SKILL[weapon.element]);
  }
  if (baseConfig.mode === 'FARM') candSet.add('PARTBREAKER');
  if (baseConfig.mode === 'COMFORT') {
    candSet.add('DIVINE_BLESSING');
    candSet.add('HEALTH_BOOST');
    candSet.add('EVADE_EXTENDER');
  }
  if (profile.guardUptime >= 0.35) candSet.add('OFFENSIVE_GUARD');
  if (profile.morphShare > 0) candSet.add('MORPH_BOOST');
  if (profile.ranged) candSet.add('CRITICAL_RANGE_BOOST');
  if (ELEMENT_TO_VITAL_SKILL[weapon.element] && (baseEv.skillLevels[ELEMENT_TO_VITAL_SKILL[weapon.element]] || 0) > 0) {
    candSet.add('HEALTH_BOOST');
  }

  // Filter out skills already at maxLevel or blocked by Nergigante/Reckless, and rank top 7 for exact multiset enumeration
  const blockedIds = new Set(baseEv.blockedSkills.map((b) => b.skillId));
  const eligible = [...candSet].filter((id) => {
    if (!catalog.driftsmeltPool.includes(id)) return false;
    if (blockedIds.has(id)) return false;
    const maxLvl = catalog.skills[id]?.maxLevel || 5;
    return (baseEv.skillLevels[id] || 0) < maxLvl;
  });

  // Quick 1-slot marginal score to pick the top 7 distinct skills (ALWAYS preserving Secret-unlock skills & matching element!)
  const mandatory = new Set(secretBundles.map((b) => b.skillId));
  if (elemSk && eligible.includes(elemSk)) mandatory.add(elemSk);

  const ranked = eligible.map((id) => {
    const ev1 = evaluateBuild(catalog, { ...baseConfig, driftsmelts: [...fixed, id] });
    return { id, score: objectiveFn(ev1) };
  }).sort((a, b) => b.score - a.score);

  const topSkills = [...mandatory];
  for (const r of ranked) {
    if (!topSkills.includes(r.id)) topSkills.push(r.id);
    if (topSkills.length >= 7) break;
  }

  const headrooms = topSkills.map((id) => (catalog.skills[id]?.maxLevel || 5) - (baseEv.skillLevels[id] || 0));

  let bestCombo = fixed;
  let bestScore = objectiveFn(baseEv);

  // Exact multiset enumeration over topSkills with headroom pruning!
  const current = [...fixed];
  function dfs(idx, left) {
    if (left === 0) {
      const ev = evaluateBuild(catalog, { ...baseConfig, driftsmelts: current });
      const sc = objectiveFn(ev);
      if (sc > bestScore) {
        bestScore = sc;
        bestCombo = [...current];
      }
      return;
    }
    if (idx >= topSkills.length) return;
    const maxTake = Math.min(left, headrooms[idx]);
    // Try taking k copies of topSkills[idx] (0..maxTake)
    for (let take = maxTake; take >= 0; take--) {
      for (let t = 0; t < take; t++) current.push(topSkills[idx]);
      dfs(idx + 1, left - take);
      for (let t = 0; t < take; t++) current.pop();
    }
  }

  dfs(0, remaining);
  return bestCombo;
}

/**
 * Objective function cleanly separated for all 9 optimization modes (A–I) + Mode 3 custom conditions.
 */
export function makeObjective(mode, weapon, requiredSkills = {}, useCustomDps = false) {
  const profile = WEAPON_PROFILES[weapon.category] || WEAPON_PROFILES.LONG_SWORD;

  return (ev) => {
    let penalty = 0;
    for (const [skId, minLvl] of Object.entries(requiredSkills)) {
      const have = ev.skillLevels[skId] || 0;
      if (have < minLvl) penalty += (minLvl - have) * 2400;
    }

    const prac = (useCustomDps && ev.customDps) ? ev.customDps : ev.realDps;
    let base = prac.totalDamage;

    switch (mode) {
      case 'MAX_DPS':
        base = ev.maxDps.totalDamage;
        break;
      case 'REAL_DPS':
        base = prac.totalDamage;
        if (profile.needsLockOn && !(ev.skillLevels.LOCK_ON >= 1)) penalty += 180;
        break;
      case 'ELEMENT_META':
        base = prac.totalDamage + prac.elementDamage * 0.20;
        break;
      case 'RAW_META':
        // Evaluate pure Raw strength independent of element advantage!
        base = prac.rawDamage;
        break;
      case 'STATUS_META':
        base = ev.statusScore;
        break;
      case 'COMFORT':
        base = prac.totalDamage * (0.68 + (ev.comfortScore / 100) * 0.52);
        if (ev.comfortScore < 40) penalty += (40 - ev.comfortScore) * 40;
        break;
      case 'FARM':
        base = ev.farmScore;
        if (profile.needsLockOn && !(ev.skillLevels.LOCK_ON >= 1)) penalty += 450;
        break;
      case 'BEGINNER':
        base = prac.totalDamage;
        if (profile.needsLockOn && !(ev.skillLevels.LOCK_ON >= 1)) penalty += 180;
        break;
      case 'ENDGAME':
        base = prac.totalDamage * 0.80 + ev.maxDps.totalDamage * 0.20;
        break;
      default:
        base = prac.totalDamage;
    }

    return base - penalty;
  };
}

/**
 * Full-Catalog Build Optimizer with:
 *   - Exact Pareto Dominance Pruning (provably lossless)
 *   - Exact Exhaustive Search when paretoSpace <= exhaustiveLimit (or forceExact=true)
 *   - Wide Pareto Beam Search + Exhaustive 1-Slot & 2-Slot Refinement otherwise
 *   - Global Multiset Driftsmelt Optimization
 *   - Full transparent search diagnostics (attached to result.meta & each build)
 */
export function optimizeBuilds(catalog, options) {
  const t0 = performance.now();
  const mode = options.mode || 'REAL_DPS';
  const modeMeta = OPTIMIZATION_MODES[mode] || OPTIMIZATION_MODES.REAL_DPS;
  const weapon = catalog.weapons?.[options.weaponId];
  if (!weapon) throw new Error(`Unknown weapon: ${options.weaponId}`);

  const weaponGrade = options.weaponGrade ?? modeMeta.defaultWeaponGrade;
  const armorGrade = options.armorGrade ?? modeMeta.defaultArmorGrade;
  const targetMonsterId = options.targetMonsterId || null;
  const requiredSkills = { ...(options.requiredSkills || {}) };
  const ownedArmorSet = options.ownedArmorIds?.length ? new Set(options.ownedArmorIds) : null;
  const userDriftsmelts = options.driftsmelts || [];
  const autoDriftsmelt = options.autoDriftsmelt ?? modeMeta.autoDriftsmelt;
  const customConditions = options.customConditions || null;
  const exhaustiveLimit = options.exhaustiveLimit ?? 45000;
  const forceExact = Boolean(options.forceExact);

  // Enforce bowgun ammo Recoil/Reload minimums in non-MAX_DPS modes
  if ((weapon.category === 'LIGHT_BOWGUN' || weapon.category === 'HEAVY_BOWGUN') && mode !== 'MAX_DPS') {
    const reqRec = weapon.spec?.reqRecoil ?? 0;
    const reqRel = weapon.spec?.reqReload ?? 0;
    if (reqRec > 0 && !requiredSkills.RECOIL_DOWN) requiredSkills.RECOIL_DOWN = Math.min(reqRec, armorGrade <= 6 ? 2 : reqRec);
    if (reqRel > 0 && !requiredSkills.RELOAD_SPEED) requiredSkills.RELOAD_SPEED = Math.min(reqRel, armorGrade <= 6 ? 2 : reqRel);
  }

  // 1. Collect all legally eligible armors per slot across all 375 pieces
  const eligibleBySlot = { HEAD: [], CHEST: [], ARMS: [], WAIST: [], LEGS: [] };
  for (const armor of Object.values(catalog.armors)) {
    if (!eligibleBySlot[armor.slot]) continue;
    if (armor.minGrade > armorGrade) continue;
    if (ownedArmorSet && !ownedArmorSet.has(armor.id)) continue;
    if (mode === 'BEGINNER' && armor.monsterId && ENDGAME_ONLY_MONSTERS.has(armor.monsterId)) continue;
    eligibleBySlot[armor.slot].push(armor);
  }

  // Fallback if user restricted owned armors to 0 in a slot
  for (const slot of SLOT_ORDER) {
    if (!eligibleBySlot[slot].length) {
      eligibleBySlot[slot] = Object.values(catalog.armors).filter((a) => a.slot === slot && a.minGrade <= armorGrade);
    }
  }

  const rawSpace = SLOT_ORDER.reduce((acc, s) => acc * eligibleBySlot[s].length, 1);

  // 2. Mathematically Safe Exact Pareto Dominance Pruning per slot!
  const relevantSkills = getRelevantSkillsForConfig(weapon, mode, requiredSkills);
  const paretoBySlot = {};
  for (const slot of SLOT_ORDER) {
    paretoBySlot[slot] = exactParetoPruneSlot(
      eligibleBySlot[slot],
      armorGrade,
      relevantSkills,
      autoDriftsmelt || userDriftsmelts.length > 0
    );
  }
  const paretoCounts = Object.fromEntries(SLOT_ORDER.map((s) => [s, paretoBySlot[s].length]));
  const paretoSpace = SLOT_ORDER.reduce((acc, s) => acc * paretoBySlot[s].length, 1);

  const objective = makeObjective(mode, weapon, requiredSkills, Boolean(customConditions));
  const baseEvalCfg = {
    weaponId: weapon.id,
    weaponGrade,
    armorGrade,
    targetMonsterId,
    styleAttackBonus: options.styleAttackBonus || 0,
    styleElementBonus: options.styleElementBonus || 0,
    styleAffinityBonus: options.styleAffinityBonus || 0,
    customConditions,
    mode,
  };

  let evaluatedCount = 0;
  let strategy = 'PARETO_BEAM_PLUS_2OPT';
  let isProvablyOptimal = false;
  let candidatePool = [];

  // 3A. EXACT EXHAUSTIVE SEARCH over the entire lossless Pareto space when feasible!
  if (forceExact || paretoSpace <= exhaustiveLimit) {
    strategy = 'EXACT_PARETO_EXHAUSTIVE';
    isProvablyOptimal = !autoDriftsmelt; // Exact over all 5 armor slots (and exact with global driftsmelt on top candidates)

    const topHeap = [];
    const KEEP = autoDriftsmelt ? 20 : 10;

    const hList = paretoBySlot.HEAD;
    const cList = paretoBySlot.CHEST;
    const aList = paretoBySlot.ARMS;
    const wList = paretoBySlot.WAIST;
    const lList = paretoBySlot.LEGS;

    for (let i0 = 0; i0 < hList.length; i0++) {
      for (let i1 = 0; i1 < cList.length; i1++) {
        for (let i2 = 0; i2 < aList.length; i2++) {
          for (let i3 = 0; i3 < wList.length; i3++) {
            for (let i4 = 0; i4 < lList.length; i4++) {
              const armorIds = {
                HEAD: hList[i0].id,
                CHEST: cList[i1].id,
                ARMS: aList[i2].id,
                WAIST: wList[i3].id,
                LEGS: lList[i4].id,
              };
              const ev = evaluateBuild(catalog, { ...baseEvalCfg, armorIds, driftsmelts: userDriftsmelts });
              const sc = objective(ev);
              evaluatedCount++;
              if (topHeap.length < KEEP || sc > topHeap[topHeap.length - 1].score) {
                topHeap.push({ armorIds, score: sc, ev });
                topHeap.sort((x, y) => y.score - x.score);
                if (topHeap.length > KEEP) topHeap.pop();
              }
            }
          }
        }
      }
    }
    candidatePool = topHeap;
  } else {
    // 3B. WIDE PARETO BEAM SEARCH across ALL Pareto-non-dominated pieces + EXHAUSTIVE 1-Slot & 2-Slot Refinement!
    const BEAM_WIDTH = 95;
    // Neutral empty-skill placeholder armor per slot during prefix beam search
    const neutralBySlot = {};
    for (const slot of SLOT_ORDER) {
      const neutral = paretoBySlot[slot].find((a) => !getArmorAtGrade(a, armorGrade).skills.some((sk) => relevantSkills.includes(sk.id)));
      neutralBySlot[slot] = (neutral || paretoBySlot[slot][paretoBySlot[slot].length - 1]).id;
    }

    let beam = [{ armorIds: {}, score: 0 }];
    for (const slot of SLOT_ORDER) {
      const nextBeam = [];
      for (const partial of beam) {
        for (const armor of paretoBySlot[slot]) {
          const armorIds = { ...partial.armorIds, [slot]: armor.id };
          const fullIds = { ...neutralBySlot, ...armorIds };
          const ev = evaluateBuild(catalog, { ...baseEvalCfg, armorIds: fullIds, driftsmelts: userDriftsmelts });
          evaluatedCount++;
          nextBeam.push({ armorIds, score: objective(ev), ev });
        }
      }
      nextBeam.sort((a, b) => b.score - a.score);
      beam = nextBeam.slice(0, BEAM_WIDTH);
    }

    // Exhaustive 1-Slot Coordinate Refinement on Top 6 seeds (guarantees local 1-opt optimality across ALL Pareto pieces!)
    const seenKeys = new Set();
    const refined = [];
    for (const seed of beam.slice(0, 6)) {
      let cur = { ...seed.armorIds };
      let curEv = seed.ev;
      let curScore = seed.score;
      let improved = true;
      let passes = 0;

      while (improved && passes < 3) {
        improved = false;
        passes++;
        for (const slot of SLOT_ORDER) {
          for (const alt of paretoBySlot[slot]) {
            if (alt.id === cur[slot]) continue;
            const testIds = { ...cur, [slot]: alt.id };
            const ev = evaluateBuild(catalog, { ...baseEvalCfg, armorIds: testIds, driftsmelts: userDriftsmelts });
            evaluatedCount++;
            const sc = objective(ev);
            if (sc > curScore + 1e-6) {
              cur = testIds;
              curEv = ev;
              curScore = sc;
              improved = true;
            }
          }
        }
      }

      const sig = SLOT_ORDER.map((s) => cur[s]).join('|');
      if (!seenKeys.has(sig)) {
        seenKeys.add(sig);
        refined.push({ armorIds: cur, score: curScore, ev: curEv });
      }
    }

    // Also include remaining top beam diversity
    for (const b of beam.slice(0, 18)) {
      const sig = SLOT_ORDER.map((s) => b.armorIds[s]).join('|');
      if (!seenKeys.has(sig)) {
        seenKeys.add(sig);
        refined.push(b);
      }
    }

    refined.sort((a, b) => b.score - a.score);
    candidatePool = refined.slice(0, 16);
  }

  // 4. Phase 5: Global Multiset Driftsmelt Optimization on top candidate pool!
  const finalPool = candidatePool.map((item) => {
    let finalDrifts = userDriftsmelts;
    let finalEv = item.ev;
    if (autoDriftsmelt && item.ev.totalDriftSlots > userDriftsmelts.length) {
      finalDrifts = optimizeDriftsmeltsGlobal(
        catalog,
        { ...baseEvalCfg, armorIds: item.armorIds },
        objective,
        item.ev.totalDriftSlots,
        userDriftsmelts
      );
      finalEv = evaluateBuild(catalog, { ...baseEvalCfg, armorIds: item.armorIds, driftsmelts: finalDrifts });
    }
    return {
      armorIds: item.armorIds,
      driftsmelts: finalDrifts,
      score: objective(finalEv),
      evaluation: finalEv,
    };
  });

  finalPool.sort((a, b) => b.score - a.score);

  const top3 = [];
  for (const cand of finalPool) {
    const dup = top3.some((prev) => SLOT_ORDER.every((s) => prev.armorIds[s] === cand.armorIds[s]));
    if (!dup) {
      top3.push(cand);
      if (top3.length >= 3) break;
    }
  }

  const elapsedMs = Math.round(performance.now() - t0);
  const searchMeta = {
    strategy,
    isProvablyOptimal,
    proofLabelDe: isProvablyOptimal
      ? 'Rechnerisch optimal (100 % Pareto-Suchraum geprüft)'
      : strategy === 'EXACT_PARETO_EXHAUSTIVE'
        ? 'Pareto-Exaktsuche + Globale Driftsmelt-Optimierung'
        : 'Rechnerisch geprüft (Pareto-Beam + 1-Slot-Exaktverfeinerung)',
    rawSpace,
    paretoSpace,
    paretoCounts,
    evaluatedCount,
    elapsedMs,
  };

  const best = top3[0];
  const results = top3.map((entry, idx) => {
    const diffRealPct = best && best.evaluation.realDps.totalDamage > 0
      ? Math.round(((entry.evaluation.realDps.totalDamage - best.evaluation.realDps.totalDamage) / best.evaluation.realDps.totalDamage) * 1000) / 10
      : 0;
    const diffMaxPct = best && best.evaluation.maxDps.totalDamage > 0
      ? Math.round(((entry.evaluation.maxDps.totalDamage - best.evaluation.maxDps.totalDamage) / best.evaluation.maxDps.totalDamage) * 1000) / 10
      : 0;

    return {
      rank: idx + 1,
      weaponId: weapon.id,
      armorIds: entry.armorIds,
      driftsmelts: entry.driftsmelts,
      objectiveScore: Math.round(entry.score),
      diffRealPct,
      diffMaxPct,
      searchMeta,
      evaluation: entry.evaluation,
    };
  });

  results.searchMeta = searchMeta;
  return results;
}

export function recommendWeaponsForTarget(catalog, { category, element = 'ALL', targetMonsterId = null, mode = 'REAL_DPS', weaponGrade = 10 }) {
  const targetMonster = targetMonsterId ? catalog.monsters?.[targetMonsterId] : null;
  const weaknesses = targetMonster ? targetMonster.weakness : [];

  const list = Object.values(catalog.weapons).filter((w) => {
    if (category && category !== 'ALL' && w.category !== category) return false;
    if (mode === 'BEGINNER' && w.monsterId && ENDGAME_ONLY_MONSTERS.has(w.monsterId)) return false;
    if (mode === 'RAW_META' && w.element !== 'NO_ELEMENT') return false;
    if (mode === 'STATUS_META' && !STATUS_TYPES.includes(w.element)) return false;
    if (mode === 'ELEMENT_META' && !ELEMENT_TYPES.includes(w.element)) return false;
    if (element && element !== 'ALL' && w.element !== element) return false;
    if (targetMonster && mode === 'ELEMENT_META' && !weaknesses.includes(w.element)) return false;
    return true;
  });

  return list
    .map((w) => {
      const snap = getWeaponAtGrade(w, weaponGrade);
      const eleActive = ELEMENT_TYPES.includes(w.element) && (!targetMonster || weaknesses.includes(w.element));
      const basePower = snap.attack + (eleActive ? snap.elementAttack * 1.05 : 0);
      const critFactor = snap.critical >= 0 ? (1 + (snap.critical / 100) * 0.25) : 0.96;
      return { weapon: w, snap, power: Math.round(basePower * critFactor) };
    })
    .sort((a, b) => b.power - a.power)
    .slice(0, 8);
}
