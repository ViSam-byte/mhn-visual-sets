/**
 * MHN Visual Sets — Exact Pareto Dominance, Best-First Branch-and-Bound &
 * Lossless Global Driftsmelt Optimizer (v4)
 *
 * Mathematical guarantees:
 *  1. Lossless Global Driftsmelt Solver (`optimizeDriftsmeltsExact`):
 *     - Considers ALL legal relevant skills from `catalog.driftsmeltPool` (ZERO top-7 cutoff!).
 *     - Uses Branch-and-Bound with a provably admissible monotone upper bound (explicitly handling
 *       negative-affinity Critical Ferocity non-monotonicity).
 *     - Guarantees 0.00% optimality gap over the entire legal driftsmelt multiset space.
 *  2. Lossless Exact Pareto Dominance Pruning (`exactParetoPruneSlot`):
 *     - Preserves every armor piece not strictly dominated across all relevant skills,
 *       conflict-sensitive skills (exact equality), and driftsmelt slots.
 *  3. Best-First (Max-UB) Branch-and-Bound over the 5 Pareto Slots:
 *     - Warm-started with Pareto-Beam + Genuine 1-Slot & 2-Slot Pairwise Local Refinement.
 *     - Uses a mathematically admissible Suffix-Envelope Upper Bound (`UB >= score(any completion)`).
 *     - Reports exact `lowerBound`, `upperBound`, `optimalityGapPct = (UB - LB) / UB * 100`,
 *       `rawSpace`, `paretoSpace`, `evaluatedCount`, and `prunedByBoundCount`.
 *     - Marks `isProvablyOptimal = true` ONLY when `optimalityGapPct === 0` with lossless pruning.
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
  WEAPON_PROFILES,
  GUNLANCE_SHELL_SPECS,
  analyzeWeaponSpec,
  getWeaponAtGrade,
  getArmorAtGrade,
  getSkillEffect,
  buildSkillAggregateFromMap,
  evaluateAggregatedBuild,
  evaluateBuild,
} from './engine.js';
import { TERMINATION_REASONS, computeOptimalityGapPct } from './verification.js';
import { computeConfigHash, createCheckpointPayload, validateCheckpoint } from './checkpoint.js';

export const OPTIMIZATION_MODES = {
  MAX_DPS: {
    id: 'MAX_DPS', code: 'A',
    nameDe: 'Max DPS (Theoretisch)', nameEn: 'Max DPS (Theoretical)',
    descDe: 'Theoretisches Schadensmaximum unter zulässigen Peak-Bedingungen (keine unmöglichen Kombinationen) inkl. global exakter Driftsmelts.',
    descEn: 'Legal theoretical peak damage (no impossible HP/skill combos) with globally exact driftsmelts.',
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
    descDe: 'Vollständiger Endgame-Katalog (Grad 10.5 Waffe, Grad 8+ Rüstung, global exakte Driftsmelts).',
    descEn: 'Full endgame catalog (G10.5 weapon, G8+ armor, globally exact driftsmelts).',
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

// Skills that can disable, reduce affinity, or alter legal HP/status interactions.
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

const AFFINITY_UP_SKILLS = new Set(['CRITICAL_EYE', 'WEAKNESS_EXPLOIT', 'LATENT_POWER', 'POWERHOUSE_CRITICAL']);

// Deterministic binary max-heap for Best-First Branch-and-Bound
class MaxHeap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  peek() { return this.a[0]; }
  push(item) {
    const a = this.a;
    a.push(item);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p].ub >= a[i].ub) break;
      const tmp = a[p]; a[p] = a[i]; a[i] = tmp;
      i = p;
    }
  }
  pop() {
    const a = this.a;
    if (!a.length) return undefined;
    const top = a[0];
    const last = a.pop();
    if (a.length) {
      a[0] = last;
      let i = 0;
      const n = a.length;
      while (true) {
        let best = i;
        const l = (i << 1) + 1;
        const r = l + 1;
        if (l < n && a[l].ub > a[best].ub) best = l;
        if (r < n && a[r].ub > a[best].ub) best = r;
        if (best === i) break;
        const tmp = a[i]; a[i] = a[best]; a[best] = tmp;
        i = best;
      }
    }
    return top;
  }
}

function compareCandidatesDeterministic(a, b) {
  if (Math.abs(b.score - a.score) > 1e-9) return b.score - a.score;
  const rd = (b.evaluation?.realDps?.totalDamage || 0) - (a.evaluation?.realDps?.totalDamage || 0);
  if (rd !== 0) return rd;
  const def = (b.evaluation?.totalDefense || 0) - (a.evaluation?.totalDefense || 0);
  if (def !== 0) return def;
  const sigA = SLOT_ORDER.map((s) => a.armorIds[s]).join('|');
  const sigB = SLOT_ORDER.map((s) => b.armorIds[s]).join('|');
  return sigA < sigB ? -1 : sigA > sigB ? 1 : 0;
}

/**
 * Exact set of skills that can have ANY non-zero effect on the objective for (weapon, mode, requiredSkills).
 */
export function getRelevantSkillsForConfig(weapon, mode, requiredSkills = {}, customConditions = null) {
  const profile = WEAPON_PROFILES[weapon.category] || WEAPON_PROFILES.LONG_SWORD;
  const isElem = ELEMENT_TYPES.includes(weapon.element);
  const isStatus = STATUS_TYPES.includes(weapon.element);
  const s = new Set(Object.keys(requiredSkills));

  for (const id of [
    'ATTACK_BOOST', 'ATTACK_BOOST_SECRET', 'ATTACK_UP_CRITICAL_DOWN', 'BRAVERY',
    'RISING_TIDE', 'HELLFIRE_CLOAK', 'POWERHOUSE', 'POWERHOUSE_CRITICAL',
    'CRITICAL_EYE', 'WEAKNESS_EXPLOIT', 'CRITICAL_BOOST', 'LATENT_POWER', 'LATENT_POWER_SECRET',
    'BRUTAL_STRIKE', 'RESUSCITATE', 'COALESCENCE', 'BUBBLY_DANCE', 'BLOODBLIGHT_CLOAK',
    'BREAK_ATTACK_BOOST', 'FIGHTING_SPIRIT', 'NERGIGANTE_GREED', 'DISABLE_PERFECT_EVADE',
    'SNEAK_ATTACK', 'PERFECT_EVADE_ATTACK_BOOST', 'BURST_DODGER', 'SP_UNDERCURRENT',
    'POWER_BURST', 'SPECIAL_BOOST', 'SP_MOVE_BOOST_SECRET', 'HEAD_ON_FIGHT', 'MOVE_FORWARD_STRENGTHEN',
    'BURST', 'BURST_SECRET', 'RESENTMENT',
  ]) s.add(id);

  if (mode === 'MAX_DPS' || mode === 'ENDGAME' || (customConditions && customConditions.remainingHpPct <= 29)) s.add('HEROICS');
  if (mode === 'MAX_DPS' || mode === 'ENDGAME' || (customConditions && customConditions.remainingHpPct >= 100)) s.add('PEAK_PERFORMANCE');
  if (customConditions?.groupHunt) s.add('MULTI_ATTACK_BOOST');
  if (profile.needsLockOn) { s.add('LOCK_ON'); s.add('LOCK_ON_ENHANCEMENT'); }
  if (profile.guardUptime > 0) { s.add('OFFENSIVE_GUARD'); if (mode === 'COMFORT') s.add('GUARD'); }
  if (profile.chargeRatio > 0 || weapon.category === 'GUNLANCE') {
    s.add('FOCUS');
    if (isElem && profile.chargeRatio > 0) s.add('CHARGE_MASTER');
  }
  if (profile.timedChargeShare > 0) s.add('JUST_CHARGE');
  if (profile.gaugeBonus > 0) s.add('POWER_PROLONGER');
  if (profile.morphShare > 0) { s.add('MORPH_BOOST'); s.add('MORPH_ATTACK_BOOST'); }
  if (profile.aerialShare > 0) s.add('AIRBORNE');
  if (profile.bluntShare > 0) s.add('CHARGE_UP');
  if (profile.ranged) s.add('CRITICAL_RANGE_BOOST');

  if (weapon.category === 'GUNLANCE' || weapon.spec?.phialType === 'IMPACT') {
    s.add('ARTILLERY');
    s.add('ARTILLERY_SECRET');
  }
  if (weapon.category === 'LIGHT_BOWGUN' || weapon.category === 'HEAVY_BOWGUN') {
    for (const bg of ['RECOIL_DOWN', 'RELOAD_SPEED', 'EVASIVE_RELOAD', 'SPARE_SHOT', 'ENDING_SHOT', 'ENHANCEMENT_NORMAL_AMMO', 'ENHANCEMENT_SLICING_AMMO', 'ARTILLERY', 'ARTILLERY_SECRET']) {
      s.add(bg);
    }
  }

  if (isElem && mode !== 'RAW_META') {
    if (ELEMENT_TO_ATTACK_SKILL[weapon.element]) s.add(ELEMENT_TO_ATTACK_SKILL[weapon.element]);
    if (ELEMENT_TO_SECRET_SKILL[weapon.element]) s.add(ELEMENT_TO_SECRET_SKILL[weapon.element]);
    if (ELEMENT_TO_VITAL_SKILL[weapon.element]) {
      s.add(ELEMENT_TO_VITAL_SKILL[weapon.element]);
      s.add('HEALTH_BOOST');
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
 * Mathematically Lossless Exact Pareto Dominance Pruning per slot.
 *
 * Piece B dominates A iff:
 *   - B.slots >= A.slots (when driftsmelts enabled)
 *   - For every conflict-sensitive skill c: B[c] === A[c]
 *   - For every positive/affinity relevant skill s:
 *       * If s is an affinity-up skill and weapon can use Critical Ferocity (negative affinity), require B[s] === A[s]
 *         so positive-affinity skills never falsely dominate under negative-affinity builds!
 *       * Otherwise require B[s] >= A[s]
 *   - Strictly better on >= 1 dimension (or identical with higher defense / smaller ID).
 */
export function exactParetoPruneSlot(armors, armorGrade, relevantSkills, countDriftsmelts, preserveAffinityEquality = false) {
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

      let mismatch = false;
      let worseOnAny = false;
      let strictlyBetter = B.slots > A.slots;

      for (const sk of relevantSkills) {
        const va = A.vec[sk] || 0;
        const vb = B.vec[sk] || 0;
        if (CONFLICT_SENSITIVE_SKILLS.has(sk) || (preserveAffinityEquality && AFFINITY_UP_SKILLS.has(sk))) {
          if (va !== vb) { mismatch = true; break; }
        } else {
          if (vb < va) { worseOnAny = true; break; }
          if (vb > va) strictlyBetter = true;
        }
      }

      if (mismatch || worseOnAny) continue;
      if (strictlyBetter || B.def > A.def || (B.def === A.def && B.armor.id < A.armor.id)) {
        dominated = true;
        break;
      }
    }

    if (!dominated) kept.push(A.armor);
  }

  kept.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return kept;
}

/**
 * PHASE 2: Lossless Exact Branch-and-Bound Global Driftsmelt Optimizer.
 *
 * ZERO top-7 heuristic cap! Considers EVERY legal relevant driftstone skill in `catalog.driftsmeltPool`
 * and uses a mathematically admissible monotone suffix upper bound to guarantee 0.00% optimality gap.
 */
export function optimizeDriftsmeltsExact(catalog, baseConfig, objectiveFn, maxSlots, forcedDriftsmelts = [], extraCandidatePool = null) {
  const fixed = [...forcedDriftsmelts.filter(Boolean)].slice(0, maxSlots);
  const remaining = maxSlots - fixed.length;
  const baseEv = evaluateBuild(catalog, { ...baseConfig, driftsmelts: fixed });

  if (remaining <= 0) {
    return {
      driftsmelts: fixed,
      score: objectiveFn(baseEv),
      evaluation: baseEv,
      diagnostics: { candidateSkills: [], evaluatedNodes: 1, prunedNodes: 0, isExact: true, optimalityGapPct: 0 },
    };
  }

  const weapon = catalog.weapons[baseConfig.weaponId];
  const weaponSnap = getWeaponAtGrade(weapon, baseConfig.weaponGrade ?? 10);
  const specInfo = baseConfig._specInfo || analyzeWeaponSpec(weapon);
  const mode = baseConfig.mode || 'REAL_DPS';
  const fastDriftCfg = {
    ...baseConfig,
    _specInfo: specInfo,
    _fast: true,
    _skipMax: mode !== 'MAX_DPS' && mode !== 'ENDGAME',
    _skipReal: mode === 'MAX_DPS',
  };
  const relevantSet = new Set(getRelevantSkillsForConfig(weapon, mode, baseConfig.requiredSkills || {}, baseConfig.customConditions));
  const blockedIds = new Set(baseEv.blockedSkills.map((b) => b.skillId));

  const poolSource = extraCandidatePool || catalog.driftsmeltPool;
  const eligible = poolSource.filter((id) => {
    if (!catalog.skills?.[id]) return false;
    if (!relevantSet.has(id)) return false;
    if (blockedIds.has(id)) return false;
    const maxLvl = catalog.skills[id].maxLevel || 5;
    return (baseEv.skillLevels[id] || 0) < maxLvl;
  });

  if (!eligible.length) {
    return {
      driftsmelts: fixed,
      score: objectiveFn(baseEv),
      evaluation: baseEv,
      diagnostics: { candidateSkills: [], evaluatedNodes: 1, prunedNodes: 0, isExact: true, optimalityGapPct: 0 },
    };
  }

  // Base raw skill map before adding remaining driftsmelts
  const baseRawMap = {};
  for (const s of baseEv.skills) baseRawMap[s.id] = s.rawLevel;

  // Order ALL eligible skills (no cutoff!) so high-value & Secret-unlock skills are tried first for a tight incumbent LB
  const secretBases = new Set(baseEv.inactiveSecrets.map((s) => s.requiresSkillId));
  const ordered = eligible
    .map((id) => {
      const m1 = { ...baseRawMap, [id]: (baseRawMap[id] || 0) + 1 };
      const agg1 = buildSkillAggregateFromMap(catalog, m1, { totalDriftSlots: baseEv.totalDriftSlots, totalDefense: baseEv.totalDefense, fast: true });
      const ev1 = evaluateAggregatedBuild(catalog, weapon, weaponSnap, agg1, fastDriftCfg);
      return { id, gain: objectiveFn(ev1), isSecretBase: secretBases.has(id) ? 1 : 0 };
    })
    .sort((a, b) => b.isSecretBase - a.isSecretBase || b.gain - a.gain || (a.id < b.id ? -1 : 1))
    .map((x) => x.id);

  const headrooms = ordered.map((id) => (catalog.skills[id]?.maxLevel || 5) - (baseEv.skillLevels[id] || 0));
  const hasCF = (baseEv.skillLevels.BRUTAL_STRIKE || 0) > 0;

  let bestScore = objectiveFn(baseEv);
  let bestCombo = [...fixed];
  let evaluatedNodes = 1;
  let prunedNodes = 0;

  const curMap = { ...baseRawMap };
  const chosen = [...fixed];

  // Provably admissible upper bound for placing `left` driftsmelts into `ordered[idx..end]`
  function computeDriftUB(idx, left) {
    const ubMap = { ...curMap };
    for (let i = idx; i < ordered.length; i++) {
      const id = ordered[i];
      ubMap[id] = (ubMap[id] || 0) + Math.min(left, headrooms[i]);
    }
    const aggMax = buildSkillAggregateFromMap(catalog, ubMap, {
      totalDriftSlots: baseEv.totalDriftSlots,
      totalDefense: baseEv.totalDefense,
      fast: true,
    });
    let ub = objectiveFn(evaluateAggregatedBuild(catalog, weapon, weaponSnap, aggMax, fastDriftCfg));

    // If Critical Ferocity is active, positive affinity can be non-monotone: also test WITHOUT extra positive affinity!
    if (hasCF) {
      const ubMapNoAff = { ...curMap };
      for (let i = idx; i < ordered.length; i++) {
        const id = ordered[i];
        if (!AFFINITY_UP_SKILLS.has(id)) ubMapNoAff[id] = (ubMapNoAff[id] || 0) + Math.min(left, headrooms[i]);
      }
      const aggNoAff = buildSkillAggregateFromMap(catalog, ubMapNoAff, {
        totalDriftSlots: baseEv.totalDriftSlots,
        totalDefense: baseEv.totalDefense,
        fast: true,
      });
      const ub2 = objectiveFn(evaluateAggregatedBuild(catalog, weapon, weaponSnap, aggNoAff, fastDriftCfg));
      if (ub2 > ub) ub = ub2;
    }
    return ub;
  }

  function dfs(idx, left) {
    if (left === 0) {
      const agg = buildSkillAggregateFromMap(catalog, curMap, {
        totalDriftSlots: baseEv.totalDriftSlots,
        appliedDriftsmelts: chosen,
        totalDefense: baseEv.totalDefense,
        fast: true,
      });
      const ev = evaluateAggregatedBuild(catalog, weapon, weaponSnap, agg, fastDriftCfg);
      const sc = objectiveFn(ev);
      evaluatedNodes++;
      if (sc > bestScore + 1e-9 || (Math.abs(sc - bestScore) <= 1e-9 && chosen.join(',') < bestCombo.join(','))) {
        bestScore = sc;
        bestCombo = [...chosen];
      }
      return;
    }
    if (idx >= ordered.length) return;

    // Admissible Branch-and-Bound Pruning
    const ub = computeDriftUB(idx, left);
    if (ub < bestScore - 1e-9) {
      prunedNodes++;
      return;
    }

    const skId = ordered[idx];
    const maxTake = Math.min(left, headrooms[idx]);

    for (let take = maxTake; take >= 0; take--) {
      if (take > 0) {
        curMap[skId] = (curMap[skId] || 0) + take;
        for (let t = 0; t < take; t++) chosen.push(skId);
      }
      dfs(idx + 1, left - take);
      if (take > 0) {
        curMap[skId] -= take;
        if (curMap[skId] === 0) delete curMap[skId];
        for (let t = 0; t < take; t++) chosen.pop();
      }
    }
  }

  dfs(0, remaining);

  const finalEv = evaluateBuild(catalog, { ...baseConfig, driftsmelts: bestCombo });
  const finalScore = objectiveFn(finalEv);

  return {
    driftsmelts: bestCombo,
    score: finalScore,
    evaluation: finalEv,
    diagnostics: {
      candidateSkills: ordered,
      evaluatedNodes,
      prunedNodes,
      isExact: true,
      optimalityGapPct: 0,
    },
  };
}

// Backwards-compatible helper export
export function optimizeDriftsmeltsGlobal(catalog, baseConfig, objectiveFn, maxSlots, forcedDriftsmelts = []) {
  return optimizeDriftsmeltsExact(catalog, baseConfig, objectiveFn, maxSlots, forcedDriftsmelts).driftsmelts;
}

/**
 * Clean, distinct objective functions for all 9 modes (A–I) + Mode 3 custom conditions.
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
 * Precompute convex-safe maximum marginal rate per level for Step ①/② (raw), Step ④ (element),
 * and Step ⑧ (global multipliers).
 * Guarantees for EVERY valid 5-piece + driftsmelt completion:
 *   rawMult1(completion)   <= baseSpecRawPct + prefixRawPct + suffixRawPctCap[depth] + driftRawPct + 0.002
 *   flatRaw(completion)    <= prefixFlatRaw + suffixFlatRawCap[depth] + driftFlatRaw + 1
 *   elePct(completion)     <= baseSpecElePct + prefixElePct + suffixElePctCap[depth] + driftElePct + 0.002
 *   flatEle(completion)    <= prefixFlatEle + suffixFlatEleCap[depth] + driftFlatEle + 1
 *   globalMult(completion) <= 1.0 + prefixGlobalSum + suffixGlobalPctCap[depth] + driftGlobalSum + 0.003
 * Zero-loophole algebraic proof: every skill's contribution is upper-bounded by
 *   level * max_{k=1..maxL}(effect(k) / k) * maxUptime(skill, weapon, mode, customConditions),
 * even if the skill was inactive in the partial prefix and unlocked by a later slot!
 */
function buildPerSlotBucketBounds(catalog, paretoBySlot, slotOrder, snapCache, weapon, mode, relevantSet, relevantDriftSkills, customConditions) {
  const profile = WEAPON_PROFILES[weapon.category] || WEAPON_PROFILES.LONG_SWORD;
  const specInfo = analyzeWeaponSpec(weapon);
  const isBowgun = weapon.category === 'LIGHT_BOWGUN' || weapon.category === 'HEAVY_BOWGUN';
  const isElemWeapon = ELEMENT_TYPES.includes(weapon.element);
  const isStatusWeapon = STATUS_TYPES.includes(weapon.element);
  const useMaxUptime = mode === 'MAX_DPS' || mode === 'ENDGAME' || Boolean(customConditions);
  const activeExploitSkill = isStatusWeapon ? STATUS_TO_EXPLOIT_SKILL[weapon.element] : null;

  const maxRateVal = (skId, idx = 0, fallbackVal = 0) => {
    const sk = catalog.skills?.[skId];
    if (!sk?.effects?.length) return fallbackVal;
    let best = 0;
    for (let lv = 1; lv <= sk.effects.length; lv++) {
      const val = sk.effects[lv - 1]?.[idx] || fallbackVal;
      const r = val / lv;
      if (r > best) best = r;
    }
    return best;
  };
  const maxRatePct = (skId, idx = 0, fallbackVal = 0) => maxRateVal(skId, idx, fallbackVal) / 100;

  // --- Step ① rawMult1 rates ---
  const rawPctRateMap = new Map();
  const addRawPct = (skId, r) => { if (r > 0) rawPctRateMap.set(skId, r); };
  addRawPct('BURST', maxRatePct('BURST', 2) * (useMaxUptime ? 1.0 : profile.burstUptime));
  addRawPct('BURST_SECRET', maxRatePct('BURST_SECRET', 0) * (useMaxUptime ? 1.0 : profile.burstUptime));
  if (profile.guardUptime > 0) addRawPct('OFFENSIVE_GUARD', maxRatePct('OFFENSIVE_GUARD', 0) * (useMaxUptime ? 1.0 : profile.guardUptime));
  if (useMaxUptime) addRawPct('HEROICS', maxRatePct('HEROICS', 0));
  addRawPct('RESENTMENT', maxRatePct('RESENTMENT', 1) * (useMaxUptime ? 1.0 : 0.18));
  if (isStatusWeapon) addRawPct('BUILDUP_BOOST', maxRatePct('BUILDUP_BOOST', 0) * (useMaxUptime ? 1.0 : 0.95));
  addRawPct('HEAD_ON_FIGHT', maxRatePct('HEAD_ON_FIGHT', 0) * (useMaxUptime ? 1.0 : 0.35));
  addRawPct('MOVE_FORWARD_STRENGTHEN', maxRatePct('MOVE_FORWARD_STRENGTHEN', 0) * (useMaxUptime ? 1.0 : 0.42));

  // --- Step ② flatRaw rates ---
  const flatRawRateMap = new Map();
  const addFlatRaw = (skId, r) => { if (r > 0) flatRawRateMap.set(skId, r); };
  addFlatRaw('ATTACK_BOOST', maxRateVal('ATTACK_BOOST', 0));
  addFlatRaw('ATTACK_BOOST_SECRET', maxRateVal('ATTACK_BOOST_SECRET', 0));
  if (isBowgun && specInfo.ammoShares.normal > 0) {
    addFlatRaw('ENHANCEMENT_NORMAL_AMMO', maxRateVal('ENHANCEMENT_NORMAL_AMMO', 0) * specInfo.ammoShares.normal);
  }
  if (customConditions?.groupHunt) addFlatRaw('MULTI_ATTACK_BOOST', maxRateVal('MULTI_ATTACK_BOOST', 0));
  addFlatRaw('ATTACK_UP_CRITICAL_DOWN', maxRateVal('ATTACK_UP_CRITICAL_DOWN', 0));
  addFlatRaw('BRAVERY', maxRateVal('BRAVERY', 0) * (useMaxUptime ? 1.0 : ((75 - 18) / 75)));
  if (useMaxUptime) addFlatRaw('PEAK_PERFORMANCE', maxRateVal('PEAK_PERFORMANCE', 0));
  addFlatRaw('RISING_TIDE', maxRateVal('RISING_TIDE', 0) * (useMaxUptime ? 1.0 : 0.72));
  addFlatRaw('HELLFIRE_CLOAK', maxRateVal('HELLFIRE_CLOAK', 0) * (useMaxUptime ? 1.0 : 0.50));
  if (weapon.element === 'PARALYSIS') addFlatRaw('PARALYTIC_SURGE', maxRateVal('PARALYTIC_SURGE', 0) * (useMaxUptime ? 1.0 : 0.50));

  // --- Step ④ elePct & flatEle rates ---
  const elePctRateMap = new Map();
  const flatEleRateMap = new Map();
  if (isElemWeapon) {
    for (const eldSk of ELEMENT_TO_ELDER_SKILLS[weapon.element] || []) {
      const r = maxRatePct(eldSk, 0);
      if (r > 0) elePctRateMap.set(eldSk, r);
    }
    if (profile.chargeRatio > 0) {
      const r = maxRatePct('CHARGE_MASTER', 0) * (useMaxUptime ? Math.min(1.0, profile.chargeRatio + 0.12) : profile.chargeRatio);
      if (r > 0) elePctRateMap.set('CHARGE_MASTER', r);
    }
    const atkSk = ELEMENT_TO_ATTACK_SKILL[weapon.element];
    if (atkSk) flatEleRateMap.set(atkSk, maxRateVal(atkSk, 0));
    const secSk = ELEMENT_TO_SECRET_SKILL[weapon.element];
    if (secSk) flatEleRateMap.set(secSk, Math.max(maxRateVal(secSk, 0), maxRateVal(secSk, 1)));
    const vitalSk = ELEMENT_TO_VITAL_SKILL[weapon.element];
    if (vitalSk) {
      const maxHpFactor = Math.round(150 * (useMaxUptime ? 1.0 : 0.80));
      flatEleRateMap.set(vitalSk, maxRateVal(vitalSk, 1) * maxHpFactor);
    }
  }

  // --- Step ⑧ globalMult rates ---
  const globalSkillRateMap = new Map();
  const addGlobalRate = (skId, rate) => { if (rate > 0) globalSkillRateMap.set(skId, rate); };
  addGlobalRate('RESUSCITATE', maxRatePct('RESUSCITATE', 0) * (useMaxUptime ? 1.0 : 0.85));
  addGlobalRate('COALESCENCE', maxRatePct('COALESCENCE', 0) * (useMaxUptime ? 0.60 : 0.30));
  addGlobalRate('BREAK_ATTACK_BOOST', maxRatePct('BREAK_ATTACK_BOOST', 0) * (useMaxUptime ? 1.0 : ((75 - 32) / 75)));
  addGlobalRate('FIGHTING_SPIRIT', maxRatePct('FIGHTING_SPIRIT', 0) * (useMaxUptime ? 1.0 : Math.min(1, (20 / 75) * 1.35)));
  addGlobalRate('NERGIGANTE_GREED', maxRatePct('NERGIGANTE_GREED', 0) * 1.0);
  addGlobalRate('DISABLE_PERFECT_EVADE', maxRatePct('DISABLE_PERFECT_EVADE', 0) * 1.0);
  addGlobalRate('AMATSU_STORM_EDGE', maxRatePct('AMATSU_STORM_EDGE', 0, 20) * (useMaxUptime ? 1.0 : 0.70));
  addGlobalRate('SNEAK_ATTACK', maxRatePct('SNEAK_ATTACK', 0) * (useMaxUptime ? 1.0 : 0.30));
  addGlobalRate('PERFECT_EVADE_ATTACK_BOOST', maxRatePct('PERFECT_EVADE_ATTACK_BOOST', 0) * (useMaxUptime ? 0.50 : Math.min(1, profile.evadeCounterRate * 0.40)));
  addGlobalRate('BURST_DODGER', maxRatePct('BURST_DODGER', 0) * (useMaxUptime ? 1.0 : Math.min(1, profile.evadeCounterRate)));
  addGlobalRate('SP_UNDERCURRENT', maxRatePct('SP_UNDERCURRENT', 0) * (useMaxUptime ? 1.0 : 0.62));
  addGlobalRate('POWER_BURST', maxRatePct('POWER_BURST', 0) * (useMaxUptime ? 0.80 : 0.35));
  if (profile.timedChargeShare > 0) {
    addGlobalRate('JUST_CHARGE', maxRatePct('JUST_CHARGE', 0) * (useMaxUptime ? profile.timedChargeShare : profile.timedChargeShare * 0.55));
  }
  addGlobalRate('BLOODBLIGHT_CLOAK', maxRatePct('BLOODBLIGHT_CLOAK', 0) * (useMaxUptime ? 1.0 : 0.65));
  addGlobalRate('SPECIAL_BOOST', maxRatePct('SPECIAL_BOOST', 0) * profile.spShare);
  addGlobalRate('SP_MOVE_BOOST_SECRET', maxRatePct('SP_MOVE_BOOST_SECRET', 0) * profile.spShare);
  if (profile.ranged) addGlobalRate('CRITICAL_RANGE_BOOST', maxRatePct('CRITICAL_RANGE_BOOST', 0) * (useMaxUptime ? 1.0 : 0.78));
  if (profile.morphShare > 0) {
    addGlobalRate('MORPH_BOOST', maxRatePct('MORPH_BOOST', 1) * (useMaxUptime ? 1.0 : 0.75));
    addGlobalRate('MORPH_ATTACK_BOOST', maxRatePct('MORPH_ATTACK_BOOST', 0) * profile.morphShare);
  }
  if (profile.aerialShare > 0) addGlobalRate('AIRBORNE', maxRatePct('AIRBORNE', 0) * profile.aerialShare);
  if (profile.bluntShare > 0) addGlobalRate('CHARGE_UP', maxRatePct('CHARGE_UP', 0) * (useMaxUptime ? profile.bluntShare : profile.bluntShare * 0.48));
  addGlobalRate('LOCK_ON_ENHANCEMENT', 0.08 * (useMaxUptime ? 1.0 : (profile.needsLockOn ? 0.78 : 0.72)));
  if (activeExploitSkill) {
    const baseUp = weapon.element === 'POISON' ? (useMaxUptime ? 1.0 : 0.38)
      : weapon.element === 'PARALYSIS' ? (useMaxUptime ? 0.45 : 0.16)
      : weapon.element === 'BLAST' ? (useMaxUptime ? 0.375 : 0.14)
      : (useMaxUptime ? 0.33 : 0.10);
    addGlobalRate(activeExploitSkill, maxRatePct(activeExploitSkill, 0) * baseUp);
  }
  if (isBowgun) {
    addGlobalRate('ENDING_SHOT', maxRatePct('ENDING_SHOT', 0) * 0.35);
    addGlobalRate('ENHANCEMENT_SLICING_AMMO', maxRatePct('ENHANCEMENT_SLICING_AMMO', 0) * 1.0);
  }

  // --- Step ⑩ Positive Affinity rates (admissible when !BRUTAL_STRIKE) ---
  const affRateMap = new Map();
  affRateMap.set('CRITICAL_EYE', maxRateVal('CRITICAL_EYE', 0));
  affRateMap.set('WEAKNESS_EXPLOIT', maxRateVal('WEAKNESS_EXPLOIT', 0) * (useMaxUptime ? 1.0 : (profile.needsLockOn ? 0.78 : 0.72)));
  affRateMap.set('LATENT_POWER', maxRateVal('LATENT_POWER', 0) * (useMaxUptime ? 1.0 : ((75 - 25) / 75)));
  affRateMap.set('POWERHOUSE_CRITICAL', maxRateVal('POWERHOUSE_CRITICAL', 0, 8));
  affRateMap.set('BLOODBLIGHT_CLOAK', maxRateVal('BLOODBLIGHT_CLOAK', 3) * (useMaxUptime ? 1.0 : 0.65));

  // --- FARM Partbreak rates ---
  const pbRateMap = new Map();
  pbRateMap.set('PARTBREAKER', maxRatePct('PARTBREAKER', 0));
  pbRateMap.set('PART_BREAKER_SECRET', maxRatePct('PART_BREAKER_SECRET', 0));
  pbRateMap.set('PART_BREAK_SPECIAL_BOOST', maxRatePct('PART_BREAK_SPECIAL_BOOST', 0) * profile.spShare);

  // --- COMFORT Score convex-safe point rates ---
  const comfortRateMap = new Map();
  comfortRateMap.set('DIVINE_BLESSING', 7);
  comfortRateMap.set('HEALTH_BOOST', 5);
  comfortRateMap.set('GUTS', 14);
  comfortRateMap.set('EARPLUGS', 6);
  comfortRateMap.set('EVADE_EXTENDER', 6);
  comfortRateMap.set('ARTFUL_DODGER', 6);
  comfortRateMap.set('BUBBLY_DANCE', 6);
  if (profile.guardUptime > 0) comfortRateMap.set('GUARD', 5);
  comfortRateMap.set('BLOODBLIGHT_CLOAK', 10);
  if (profile.needsLockOn) comfortRateMap.set('LOCK_ON', 22);
  if (weapon.category === 'BOW') comfortRateMap.set('FOCUS', 20 / 3);

  const perSlotMaxRawPct = new Array(5).fill(0);
  const perSlotMaxFlatRaw = new Array(5).fill(0);
  const perSlotMaxElePct = new Array(5).fill(0);
  const perSlotMaxFlatEle = new Array(5).fill(0);
  const perSlotMaxGlobalPct = new Array(5).fill(0);
  const perSlotMaxAff = new Array(5).fill(0);
  const perSlotMaxPbPct = new Array(5).fill(0);
  const perSlotMaxComfort = new Array(5).fill(0);

  for (let d = 0; d < 5; d++) {
    const slot = slotOrder[d];
    for (const a of paretoBySlot[slot]) {
      const snap = snapCache.get(a.id);
      let pRawPct = 0; let pFlatRaw = 0; let pElePct = 0; let pFlatEle = 0; let pGlobalPct = 0;
      let pAff = 0; let pPb = 0; let pComf = 0;
      for (const sk of snap.skills) {
        if (!relevantSet.has(sk.id)) continue;
        const r1 = rawPctRateMap.get(sk.id); if (r1) pRawPct += sk.level * r1;
        const r2 = flatRawRateMap.get(sk.id); if (r2) pFlatRaw += sk.level * r2;
        const r3 = elePctRateMap.get(sk.id); if (r3) pElePct += sk.level * r3;
        const r4 = flatEleRateMap.get(sk.id); if (r4) pFlatEle += sk.level * r4;
        const r5 = globalSkillRateMap.get(sk.id); if (r5) pGlobalPct += sk.level * r5;
        const r6 = affRateMap.get(sk.id); if (r6) pAff += sk.level * r6;
        const r7 = pbRateMap.get(sk.id); if (r7) pPb += sk.level * r7;
        const r8 = comfortRateMap.get(sk.id); if (r8) pComf += sk.level * r8;
      }
      if (pRawPct > perSlotMaxRawPct[d]) perSlotMaxRawPct[d] = pRawPct;
      if (pFlatRaw > perSlotMaxFlatRaw[d]) perSlotMaxFlatRaw[d] = pFlatRaw;
      if (pElePct > perSlotMaxElePct[d]) perSlotMaxElePct[d] = pElePct;
      if (pFlatEle > perSlotMaxFlatEle[d]) perSlotMaxFlatEle[d] = pFlatEle;
      if (pGlobalPct > perSlotMaxGlobalPct[d]) perSlotMaxGlobalPct[d] = pGlobalPct;
      if (pAff > perSlotMaxAff[d]) perSlotMaxAff[d] = pAff;
      if (pPb > perSlotMaxPbPct[d]) perSlotMaxPbPct[d] = pPb;
      if (pComf > perSlotMaxComfort[d]) perSlotMaxComfort[d] = pComf;
    }
  }

  const makeSuffix = (arr) => {
    const out = new Array(6).fill(0);
    for (let d = 4; d >= 0; d--) out[d] = out[d + 1] + arr[d];
    return out;
  };

  let maxDriftRawPct = 0; let maxDriftFlatRaw = 0; let maxDriftElePct = 0; let maxDriftFlatEle = 0;
  let maxDriftGlobalRate = 0; let maxDriftAff = 0; let maxDriftPb = 0; let maxDriftComfort = 0;
  for (const dSk of relevantDriftSkills) {
    maxDriftRawPct = Math.max(maxDriftRawPct, rawPctRateMap.get(dSk) || 0);
    maxDriftFlatRaw = Math.max(maxDriftFlatRaw, flatRawRateMap.get(dSk) || 0);
    maxDriftElePct = Math.max(maxDriftElePct, elePctRateMap.get(dSk) || 0);
    maxDriftFlatEle = Math.max(maxDriftFlatEle, flatEleRateMap.get(dSk) || 0);
    maxDriftGlobalRate = Math.max(maxDriftGlobalRate, globalSkillRateMap.get(dSk) || 0);
    maxDriftAff = Math.max(maxDriftAff, affRateMap.get(dSk) || 0);
    maxDriftPb = Math.max(maxDriftPb, pbRateMap.get(dSk) || 0);
    maxDriftComfort = Math.max(maxDriftComfort, comfortRateMap.get(dSk) || 0);
  }

  const baseSpecRawPct = specInfo.hhAttackMult * (useMaxUptime ? 1.0 : 0.80) + specInfo.saSwordRawBonus;
  const baseSpecElePct = specInfo.hhElementMult * (useMaxUptime ? 1.0 : 0.80) + specInfo.saSwordEleBonus;
  const baseSpecAff = specInfo.hhAffinityBonus * (useMaxUptime ? 1.0 : 0.80);
  const baseSpecComfort = specInfo.hhComfortBonus + (isBowgun ? 25 : 0);

  const gunlanceShellShare = weapon.category === 'GUNLANCE'
    ? (GUNLANCE_SHELL_SPECS[weapon.spec?.shellingType || 'NORMAL'] || GUNLANCE_SHELL_SPECS.NORMAL).shellShare
    : 0;

  return {
    specInfo,
    profile,
    rawPctRateMap, flatRawRateMap, elePctRateMap, flatEleRateMap, globalSkillRateMap,
    affRateMap, pbRateMap, comfortRateMap,
    suffixRawPctCap: makeSuffix(perSlotMaxRawPct),
    suffixFlatRawCap: makeSuffix(perSlotMaxFlatRaw),
    suffixElePctCap: makeSuffix(perSlotMaxElePct),
    suffixFlatEleCap: makeSuffix(perSlotMaxFlatEle),
    suffixGlobalPctCap: makeSuffix(perSlotMaxGlobalPct),
    suffixAffCap: makeSuffix(perSlotMaxAff),
    suffixPbPctCap: makeSuffix(perSlotMaxPbPct),
    suffixComfortCap: makeSuffix(perSlotMaxComfort),
    maxDriftRawPct, maxDriftFlatRaw, maxDriftElePct, maxDriftFlatEle, maxDriftGlobalRate,
    maxDriftAff, maxDriftPb, maxDriftComfort,
    baseSpecRawPct, baseSpecElePct, baseSpecAff, baseSpecComfort, gunlanceShellShare,
    powerhouseRatePct: maxRatePct('POWERHOUSE', 0) * (useMaxUptime ? 1.0 : 0.72),
  };
}

/**
 * Compute a mathematically admissible upper bound for ANY valid completion of slots `depth..4`
 * (including any valid allocation of all remaining driftsmelt slots!).
 *
 * Combines:
 *   (1) Exact component-wise Skill-Envelope Relaxation
 *   (2) Zero-Loophole Convex-Safe Per-Slot Additive Bucket Caps on Step ①/② Raw, Step ④ Element,
 *       Step ⑧ Global, Step ⑩ Positive Affinity (when !BRUTAL_STRIKE), FARM Partbreak & COMFORT Score.
 */
function computeArmorSuffixUpperBound(
  catalog, weapon, weaponSnap, baseEvalCfg, objectiveFn,
  curRawMap, curSlots, depth, suffixMax, suffixMaxSlots, bucketCaps,
  autoDriftsmelt, relevantDriftSkills, ubMemo
) {
  let memoKey = null;
  if (ubMemo) {
    const keys = Object.keys(curRawMap).sort();
    let s = `${depth}|${curSlots}|`;
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      const v = curRawMap[k];
      if (v > 0) s += `${k}:${v},`;
    }
    memoKey = s;
    const cached = ubMemo.get(memoKey);
    if (cached !== undefined) return cached;
  }

  const ubMap = { ...curRawMap };
  const sMax = suffixMax[depth];
  for (const [sk, lvl] of Object.entries(sMax)) {
    ubMap[sk] = (ubMap[sk] || 0) + lvl;
  }

  const totalMaxSlots = curSlots + suffixMaxSlots[depth];
  if (autoDriftsmelt && totalMaxSlots > 0) {
    for (const dSk of relevantDriftSkills) {
      ubMap[dSk] = (ubMap[dSk] || 0) + totalMaxSlots;
    }
  }

  // Exact, zero-loophole algebraic upper bounds across Steps ①/②, ④, ⑧, ⑩, FARM & COMFORT
  let prefixRawPct = 0; let prefixFlatRaw = 0; let prefixElePct = 0; let prefixFlatEle = 0;
  let prefixGlobalPct = 0; let prefixAff = 0; let prefixPb = 0; let prefixComfort = 0;
  for (const [sk, lvl] of Object.entries(curRawMap)) {
    if (lvl <= 0) continue;
    const r1 = bucketCaps.rawPctRateMap.get(sk); if (r1) prefixRawPct += lvl * r1;
    const r2 = bucketCaps.flatRawRateMap.get(sk); if (r2) prefixFlatRaw += lvl * r2;
    const r3 = bucketCaps.elePctRateMap.get(sk); if (r3) prefixElePct += lvl * r3;
    const r4 = bucketCaps.flatEleRateMap.get(sk); if (r4) prefixFlatEle += lvl * r4;
    const r5 = bucketCaps.globalSkillRateMap.get(sk); if (r5) prefixGlobalPct += lvl * r5;
    const r6 = bucketCaps.affRateMap.get(sk); if (r6) prefixAff += lvl * r6;
    const r7 = bucketCaps.pbRateMap.get(sk); if (r7) prefixPb += lvl * r7;
    const r8 = bucketCaps.comfortRateMap.get(sk); if (r8) prefixComfort += lvl * r8;
  }

  const dSlots = autoDriftsmelt ? totalMaxSlots : 0;
  const maxAllowedRawPct = bucketCaps.baseSpecRawPct + prefixRawPct + bucketCaps.suffixRawPctCap[depth] + dSlots * bucketCaps.maxDriftRawPct + 0.002;
  const maxAllowedFlatRaw = prefixFlatRaw + bucketCaps.suffixFlatRawCap[depth] + dSlots * bucketCaps.maxDriftFlatRaw + 1;
  const maxPowerhouseLvl = Math.min(catalog.skills?.POWERHOUSE?.maxLevel || 5, ubMap.POWERHOUSE || 0);
  const maxEfficacyMult = 1.0 + maxPowerhouseLvl * bucketCaps.powerhouseRatePct;
  const styleAtk = weapon.styleCustomizable ? (Number(baseEvalCfg.styleAttackBonus) || 0) : 0;
  const baseRaw = weaponSnap.attack + styleAtk;
  const maxAllowedEffectiveRaw = Math.ceil((baseRaw * (1 + maxAllowedRawPct) + maxAllowedFlatRaw) * maxEfficacyMult);

  const styleEle = weapon.styleCustomizable ? (Number(baseEvalCfg.styleElementBonus) || 0) : 0;
  const baseEle = ELEMENT_TYPES.includes(weapon.element) ? (weaponSnap.elementAttack + styleEle) : 0;
  const maxAllowedElePct = bucketCaps.baseSpecElePct + prefixElePct + bucketCaps.suffixElePctCap[depth] + dSlots * bucketCaps.maxDriftElePct + 0.002;
  const maxAllowedFlatEle = prefixFlatEle + bucketCaps.suffixFlatEleCap[depth] + dSlots * bucketCaps.maxDriftFlatEle + 1;
  const maxAllowedEffectiveEle = baseEle > 0 ? Math.ceil(baseEle * (1 + maxAllowedElePct) + maxAllowedFlatEle) : 0;

  const maxAllowedGlobalMult = 1.0 + prefixGlobalPct + bucketCaps.suffixGlobalPctCap[depth] + dSlots * bucketCaps.maxDriftGlobalRate + 0.003;

  const styleAff = weapon.styleCustomizable ? (Number(baseEvalCfg.styleAffinityBonus) || 0) : 0;
  const maxAllowedAffinity = Math.min(
    100,
    weaponSnap.critical + styleAff + bucketCaps.baseSpecAff + prefixAff + bucketCaps.suffixAffCap[depth] + dSlots * bucketCaps.maxDriftAff + 0.5
  );

  const lockOnPartFactor = (bucketCaps.profile.needsLockOn && (ubMap.LOCK_ON || 0) >= 1) ? 1.18 : 1.0;
  const maxAllowedPartbreak = (1.0 + prefixPb + bucketCaps.suffixPbPctCap[depth] + dSlots * bucketCaps.maxDriftPb + 0.002) * lockOnPartFactor;
  const maxAllowedComfort = Math.min(100, Math.ceil(bucketCaps.baseSpecComfort + prefixComfort + bucketCaps.suffixComfortCap[depth] + dSlots * bucketCaps.maxDriftComfort));

  const mode = baseEvalCfg.mode;
  const fastUbBaseCfg = {
    ...baseEvalCfg,
    _specInfo: bucketCaps.specInfo,
    _fast: true,
    _skipMax: mode !== 'MAX_DPS' && mode !== 'ENDGAME',
    _skipReal: mode === 'MAX_DPS',
    _maxAffinityCap: maxAllowedAffinity,
  };

  const evalRelaxed = (map, overrideAff) => {
    const agg = buildSkillAggregateFromMap(catalog, map, {
      totalDriftSlots: totalMaxSlots,
      fast: true,
      ignoreConflicts: true,
    });
    const cfg = overrideAff !== undefined ? { ...fastUbBaseCfg, _overrideAffinity: overrideAff } : fastUbBaseCfg;
    const ev = evaluateAggregatedBuild(catalog, weapon, weaponSnap, agg, cfg);

    // Apply provably admissible tightening across Steps ①/② Raw, Step ④ Element, Step ⑧ Global, FARM & COMFORT
    const tightenDps = (d) => {
      let rawScale = 1.0;
      let eleScale = 1.0;

      if (d.effectiveRaw > maxAllowedEffectiveRaw && d.effectiveRaw > 0) {
        const rRaw = maxAllowedEffectiveRaw / d.effectiveRaw;
        rawScale *= bucketCaps.gunlanceShellShare > 0
          ? ((1 - bucketCaps.gunlanceShellShare) * rRaw + bucketCaps.gunlanceShellShare)
          : rRaw;
      }

      if (d.effectiveElement > maxAllowedEffectiveEle && (d.effectiveElement + d.eleCritBonusDamage) > 0) {
        eleScale *= (maxAllowedEffectiveEle + d.eleCritBonusDamage) / (d.effectiveElement + d.eleCritBonusDamage);
      }

      const denom = d.globalMultiplier - 0.001;
      if (denom > maxAllowedGlobalMult && denom > 0) {
        const gRatio = maxAllowedGlobalMult / denom;
        rawScale *= gRatio;
        eleScale *= gRatio;
      }

      if (rawScale < 1.0 || eleScale < 1.0) {
        const rDmg = Math.ceil(d.rawDamage * rawScale);
        const eDmg = Math.ceil(d.elementDamage * eleScale);
        return {
          ...d,
          rawDamage: rDmg,
          elementDamage: eDmg,
          totalDamage: rDmg + eDmg,
          globalMultiplier: Math.min(d.globalMultiplier, maxAllowedGlobalMult),
        };
      }
      return d;
    };

    const tightenedEv = {
      ...ev,
      maxDps: tightenDps(ev.maxDps),
      realDps: tightenDps(ev.realDps),
      customDps: ev.customDps ? tightenDps(ev.customDps) : null,
      comfortScore: Math.min(ev.comfortScore, maxAllowedComfort),
    };
    const effPb = Math.min(ev.partbreakMultiplier, maxAllowedPartbreak);
    tightenedEv.farmScore = Math.ceil(tightenedEv.realDps.totalDamage * effPb);
    if (ev.realDps.totalDamage > 0 && tightenedEv.realDps.totalDamage < ev.realDps.totalDamage) {
      const r = tightenedEv.realDps.totalDamage / ev.realDps.totalDamage;
      tightenedEv.statusScore = Math.ceil(ev.statusScore * r);
    }
    return objectiveFn(tightenedEv);
  };

  let ub = evalRelaxed(ubMap, undefined);

  if ((ubMap.BRUTAL_STRIKE || 0) > 0) {
    const ubNeg = evalRelaxed(ubMap, -100);
    if (ubNeg > ub) ub = ubNeg;
    // Also evaluate positive-affinity ceiling WITHOUT BRUTAL_STRIKE penalty in case a completion omits BRUTAL_STRIKE!
    if (!(curRawMap.BRUTAL_STRIKE > 0)) {
      const noCfMap = { ...ubMap };
      delete noCfMap.BRUTAL_STRIKE;
      const ubNoCf = evalRelaxed(noCfMap, undefined);
      if (ubNoCf > ub) ub = ubNoCf;
    }
  }

  if (mode === 'COMFORT') {
    let stripped = false;
    const cleanMap = { ...ubMap };
    if (!(curRawMap.DISABLE_PERFECT_EVADE > 0) && cleanMap.DISABLE_PERFECT_EVADE) { delete cleanMap.DISABLE_PERFECT_EVADE; stripped = true; }
    if (!(curRawMap.HEROICS > 0) && cleanMap.HEROICS) { delete cleanMap.HEROICS; stripped = true; }
    if (stripped) {
      const ubClean = evalRelaxed(cleanMap, undefined);
      if (ubClean > ub) ub = ubClean;
    }
  }

  if (ubMemo && memoKey) {
    if (ubMemo.size >= 40_000) ubMemo.clear();
    ubMemo.set(memoKey, ub);
  }
  return ub;
}

/**
 * PHASE 5: Resumable Exact Pareto + Best-First Branch-and-Bound + Lossless Global Driftsmelt Optimizer.
 *
 * Supports:
 *  - Seamless checkpoint save & resume (`options.resumeCheckpoint`, `results.checkpoint`)
 *  - Strict schema, checksum, catalog/engine/optimizer version & configHash compatibility validation
 *  - Dynamic smallest-Pareto-first slot branching order (persisted in checkpoint `slotOrder`)
 *  - Zero-loophole per-slot admissible bucket bounds + prefix UB memoization + `maxOpenNodes` memory guard
 *  - Exact Top 3 distinct builds plus full mathematical diagnostics (`openNodeCount`, `resumeCount`, `cumulativeDurationMs`).
 */
export function optimizeBuilds(catalog, options) {
  const t0 = performance.now();
  const mode = options.mode || 'REAL_DPS';
  const modeMeta = OPTIMIZATION_MODES[mode] || OPTIMIZATION_MODES.REAL_DPS;
  const weapon = catalog.weapons?.[options.weaponId];
  if (!weapon) throw new Error(`Unknown weapon: ${options.weaponId}`);

  const weaponGrade = options.weaponGrade ?? modeMeta.defaultWeaponGrade;
  const armorGrade = options.armorGrade ?? modeMeta.defaultArmorGrade;
  const weaponSnap = getWeaponAtGrade(weapon, weaponGrade);
  const targetMonsterId = options.targetMonsterId || null;
  const requiredSkills = { ...(options.requiredSkills || {}) };
  const ownedArmorSet = options.ownedArmorIds?.length ? new Set(options.ownedArmorIds) : null;
  const userDriftsmelts = options.driftsmelts || [];
  const autoDriftsmelt = options.autoDriftsmelt ?? modeMeta.autoDriftsmelt;
  const customConditions = options.customConditions || null;
  const maxBnbNodes = options.maxBnbNodes ?? (options.forceExact ? 2_000_000 : 12_000);
  const maxBnbMs = options.maxBnbMs ?? (options.forceExact ? 60_000 : 1800);
  const maxOpenNodes = options.maxOpenNodes ?? 250_000;
  const buildId = options.buildId || null;
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;
  const shouldCancel = typeof options.shouldCancel === 'function' ? options.shouldCancel : () => false;
  const shouldPause = typeof options.shouldPause === 'function' ? options.shouldPause : () => false;

  // Enforce bowgun ammo Recoil/Reload minimums in non-MAX_DPS modes
  if ((weapon.category === 'LIGHT_BOWGUN' || weapon.category === 'HEAVY_BOWGUN') && mode !== 'MAX_DPS') {
    const reqRec = weapon.spec?.reqRecoil ?? 0;
    const reqRel = weapon.spec?.reqReload ?? 0;
    if (reqRec > 0 && !requiredSkills.RECOIL_DOWN) requiredSkills.RECOIL_DOWN = Math.min(reqRec, armorGrade <= 6 ? 2 : reqRec);
    if (reqRel > 0 && !requiredSkills.RELOAD_SPEED) requiredSkills.RELOAD_SPEED = Math.min(reqRel, armorGrade <= 6 ? 2 : reqRel);
  }

  const normalizedConfig = {
    weaponId: weapon.id,
    mode,
    weaponGrade,
    armorGrade,
    targetMonsterId,
    requiredSkills,
    autoDriftsmelt,
    driftsmelts: userDriftsmelts,
    ownedArmorIds: ownedArmorSet ? [...ownedArmorSet] : null,
    styleAttackBonus: options.styleAttackBonus || 0,
    styleElementBonus: options.styleElementBonus || 0,
    styleAffinityBonus: options.styleAffinityBonus || 0,
    customConditions,
  };
  const configHash = computeConfigHash(normalizedConfig);

  // 1. Collect all legally eligible armors per slot across ALL 375 pieces
  const eligibleBySlot = { HEAD: [], CHEST: [], ARMS: [], WAIST: [], LEGS: [] };
  for (const armor of Object.values(catalog.armors)) {
    if (!eligibleBySlot[armor.slot]) continue;
    if (armor.minGrade > armorGrade) continue;
    if (ownedArmorSet && !ownedArmorSet.has(armor.id)) continue;
    if (mode === 'BEGINNER' && armor.monsterId && ENDGAME_ONLY_MONSTERS.has(armor.monsterId)) continue;
    eligibleBySlot[armor.slot].push(armor);
  }
  for (const slot of SLOT_ORDER) {
    if (!eligibleBySlot[slot].length) {
      eligibleBySlot[slot] = Object.values(catalog.armors).filter((a) => a.slot === slot && a.minGrade <= armorGrade);
    }
  }
  const rawSpace = SLOT_ORDER.reduce((acc, s) => acc * eligibleBySlot[s].length, 1);

  // 2. Mathematically Lossless Exact Pareto Dominance Pruning per slot
  const relevantSkills = getRelevantSkillsForConfig(weapon, mode, requiredSkills, customConditions);
  const relevantSet = new Set(relevantSkills);
  const anyBrutalStrikeAvailable =
    (weaponSnap.skills || []).some((s) => s.id === 'BRUTAL_STRIKE') ||
    SLOT_ORDER.some((sl) => eligibleBySlot[sl].some((a) => getArmorAtGrade(a, armorGrade).skills.some((sk) => sk.id === 'BRUTAL_STRIKE')));
  const preserveAffEq = anyBrutalStrikeAvailable;
  const paretoBySlot = {};
  const paretoIdsBySlot = {};
  const paretoIndexBySlot = {};
  const snapCache = new Map();

  for (const slot of SLOT_ORDER) {
    const kept = exactParetoPruneSlot(
      eligibleBySlot[slot],
      armorGrade,
      relevantSkills,
      autoDriftsmelt || userDriftsmelts.length > 0,
      preserveAffEq
    );
    for (const a of kept) snapCache.set(a.id, getArmorAtGrade(a, armorGrade));
    paretoBySlot[slot] = kept;
    paretoIdsBySlot[slot] = kept.map((a) => a.id);
    paretoIndexBySlot[slot] = new Map(kept.map((a, idx) => [a.id, idx]));
  }

  const paretoCounts = Object.fromEntries(SLOT_ORDER.map((s) => [s, paretoBySlot[s].length]));
  const paretoSpace = SLOT_ORDER.reduce((acc, s) => acc * paretoBySlot[s].length, 1);

  const objective = makeObjective(mode, weapon, requiredSkills, Boolean(customConditions));
  const specInfo = analyzeWeaponSpec(weapon);
  const baseEvalCfg = {
    weaponId: weapon.id,
    weaponGrade,
    armorGrade,
    targetMonsterId,
    requiredSkills,
    styleAttackBonus: options.styleAttackBonus || 0,
    styleElementBonus: options.styleElementBonus || 0,
    styleAffinityBonus: options.styleAffinityBonus || 0,
    customConditions,
    mode,
    _specInfo: specInfo,
  };

  const relevantDriftSkills = catalog.driftsmeltPool.filter((id) => relevantSet.has(id));

  // Initial weapon skill map
  const weaponBaseMap = {};
  for (const s of weaponSnap.skills || []) weaponBaseMap[s.id] = (weaponBaseMap[s.id] || 0) + s.level;
  for (const d of userDriftsmelts) if (d) weaponBaseMap[d] = (weaponBaseMap[d] || 0) + 1;

  // Validate optional resumeCheckpoint strictly before using!
  let resumedFromCheckpoint = false;
  let checkpointRejectedReason = null;
  let priorDurationMs = 0;
  let resumeCount = 0;
  let lastResumedAt = null;
  let evaluatedCount = 0;
  let prunedByBoundCount = 0;
  let bnbNodesExpanded = 0;

  let slotOrder = [...SLOT_ORDER];

  if (options.resumeCheckpoint) {
    const check = validateCheckpoint(options.resumeCheckpoint, {
      buildId,
      weaponId: weapon.id,
      mode,
      catalogVersion: catalog.meta?.updatedAt || null,
      configHash,
      paretoIdsBySlot,
    });
    if (check.valid) {
      resumedFromCheckpoint = true;
      slotOrder = [...options.resumeCheckpoint.slotOrder];
    } else {
      checkpointRejectedReason = check.reason;
      if (options.strictResume) {
        throw new Error(`Checkpoint-Wiederaufnahme abgelehnt: ${check.reason}`);
      }
    }
  }

  // Helper to evaluate a complete 5-piece armor combination (with global exact driftsmelts if enabled)
  const fullEvalMemo = new Map();
  let driftPrunedTotal = 0;
  function evalComplete(armorIds, withAutoDrifts = autoDriftsmelt) {
    const key = SLOT_ORDER.map((s) => armorIds[s]).join('|') + (withAutoDrifts ? ':D' : ':N');
    if (fullEvalMemo.has(key)) return fullEvalMemo.get(key);
    evaluatedCount++;
    let drifts = userDriftsmelts;
    let ev;
    if (withAutoDrifts) {
      const totalSlots = SLOT_ORDER.reduce((sum, s) => sum + (snapCache.get(armorIds[s])?.driftsmeltSlots || 0), 0);
      if (totalSlots > userDriftsmelts.length) {
        const res = optimizeDriftsmeltsExact(catalog, { ...baseEvalCfg, armorIds }, objective, totalSlots, userDriftsmelts);
        drifts = res.driftsmelts;
        ev = res.evaluation;
        driftPrunedTotal += res.diagnostics?.prunedNodes || 0;
      } else {
        ev = evaluateBuild(catalog, { ...baseEvalCfg, armorIds, driftsmelts: drifts });
      }
    } else {
      ev = evaluateBuild(catalog, { ...baseEvalCfg, armorIds, driftsmelts: drifts });
    }
    const out = { armorIds: { ...armorIds }, driftsmelts: drifts, score: objective(ev), evaluation: ev };
    fullEvalMemo.set(key, out);
    return out;
  }

  // Maintain deterministic Top-K distinct incumbents
  const bestPool = new Map();
  function recordCandidate(cand) {
    const sig = SLOT_ORDER.map((s) => cand.armorIds[s]).join('|');
    const prev = bestPool.get(sig);
    if (!prev || cand.score > prev.score) bestPool.set(sig, cand);
  }

  // Precompute Suffix Maximum Skill Envelopes along `slotOrder`
  const suffixMax = Array.from({ length: 6 }, () => ({}));
  const suffixMaxSlots = new Array(6).fill(0);
  const suffixSubtreeSize = new Array(6).fill(1);

  for (let d = 4; d >= 0; d--) {
    const slot = slotOrder[d];
    suffixSubtreeSize[d] = suffixSubtreeSize[d + 1] * paretoBySlot[slot].length;
    const slotMax = {};
    let maxSl = 0;
    for (const a of paretoBySlot[slot]) {
      const snap = snapCache.get(a.id);
      if ((snap.driftsmeltSlots || 0) > maxSl) maxSl = snap.driftsmeltSlots || 0;
      for (const sk of snap.skills) {
        if (relevantSet.has(sk.id)) {
          if ((slotMax[sk.id] || 0) < sk.level) slotMax[sk.id] = sk.level;
        }
      }
    }
    suffixMaxSlots[d] = suffixMaxSlots[d + 1] + maxSl;
    suffixMax[d] = { ...suffixMax[d + 1] };
    for (const [sk, lvl] of Object.entries(slotMax)) {
      suffixMax[d][sk] = (suffixMax[d][sk] || 0) + lvl;
    }
  }

  const bucketCaps = buildPerSlotBucketBounds(
    catalog, paretoBySlot, slotOrder, snapCache, weapon, mode, relevantSet, relevantDriftSkills, customConditions
  );
  const ubMemo = new Map();
  const heap = new MaxHeap();
  let incumbent = null;
  let lowerBound = 0;

  // Helper to reconstruct rawMap & armorIds from compact checkpoint node `[depth, ub, slots, ...indices]`
  function hydrateNodeFromCompact(tuple) {
    const depth = tuple[0];
    const ub = tuple[1];
    const slots = tuple[2];
    const armorIds = {};
    const rawMap = { ...weaponBaseMap };
    for (let d = 0; d < depth; d++) {
      const sl = slotOrder[d];
      const armor = paretoBySlot[sl][tuple[3 + d]];
      armorIds[sl] = armor.id;
      const snap = snapCache.get(armor.id);
      for (const sk of snap.skills) {
        if (relevantSet.has(sk.id)) rawMap[sk.id] = (rawMap[sk.id] || 0) + sk.level;
      }
    }
    return { depth, armorIds, rawMap, slots, ub };
  }

  function compactifyNode(node) {
    const tuple = [node.depth, node.ub, node.slots];
    for (let d = 0; d < node.depth; d++) {
      const sl = slotOrder[d];
      tuple.push(paretoIndexBySlot[sl].get(node.armorIds[sl]));
    }
    return tuple;
  }

  if (resumedFromCheckpoint) {
    const cp = options.resumeCheckpoint;
    priorDurationMs = cp.cumulativeDurationMs || 0;
    evaluatedCount = cp.evaluatedCount || 0;
    prunedByBoundCount = cp.prunedByBoundCount || 0;
    bnbNodesExpanded = cp.bnbNodesExpanded || 0;
    driftPrunedTotal = cp.prunedBreakdown?.byDriftBound || 0;

    // Restore bestPool incumbents cleanly
    for (const entry of cp.bestPool || []) {
      const ev = evaluateBuild(catalog, { ...baseEvalCfg, armorIds: entry.armorIds, driftsmelts: entry.driftsmelts || [] });
      recordCandidate({ armorIds: entry.armorIds, driftsmelts: entry.driftsmelts || [], score: objective(ev), evaluation: ev });
    }
    incumbent = [...bestPool.values()].sort(compareCandidatesDeterministic)[0] || null;
    lowerBound = incumbent ? incumbent.score : (cp.lowerBound || 0);

    // Idempotent fast-return if checkpoint is ALREADY provably optimal!
    if (cp.searchCompleted && cp.isProvablyOptimal && cp.openNodes.length === 0) {
      resumeCount = cp.resumeCount || 0;
      lastResumedAt = cp.lastResumedAt || null;
    } else {
      resumeCount = (cp.resumeCount || 0) + 1;
      lastResumedAt = new Date().toISOString();
      for (const tuple of cp.openNodes) {
        if (tuple[1] <= lowerBound + 1e-6) {
          prunedByBoundCount += suffixSubtreeSize[tuple[0]];
        } else {
          heap.push(hydrateNodeFromCompact(tuple));
        }
      }
    }
  } else {
    // 3. Fast Warm-Start Incumbent: Pareto Beam + Genuine 1-Slot & 2-Slot Pairwise Local Refinement!
    const BEAM_WIDTH = 75;
    const neutralBySlot = {};
    for (const slot of SLOT_ORDER) {
      const neutral = paretoBySlot[slot].find((a) => !snapCache.get(a.id).skills.some((sk) => relevantSet.has(sk.id)));
      neutralBySlot[slot] = (neutral || paretoBySlot[slot][paretoBySlot[slot].length - 1]).id;
    }

    let beam = [{ armorIds: {}, score: 0 }];
    for (const slot of slotOrder) {
      const nextBeam = [];
      for (const partial of beam) {
        for (const armor of paretoBySlot[slot]) {
          const armorIds = { ...partial.armorIds, [slot]: armor.id };
          const fullIds = { ...neutralBySlot, ...armorIds };
          const ev = evaluateBuild(catalog, { ...baseEvalCfg, armorIds: fullIds, driftsmelts: userDriftsmelts, _fast: true });
          evaluatedCount++;
          nextBeam.push({ armorIds, score: objective(ev) });
        }
      }
      nextBeam.sort((a, b) => b.score - a.score);
      beam = nextBeam.slice(0, BEAM_WIDTH);
    }

    for (const b of beam.slice(0, 12)) {
      recordCandidate(evalComplete(b.armorIds, autoDriftsmelt));
    }

    const sortedSeeds = [...bestPool.values()].sort(compareCandidatesDeterministic);
    if (sortedSeeds.length) {
      let cur = sortedSeeds[0];
      for (let pass = 0; pass < 2; pass++) {
        let improved = false;
        for (const slot of slotOrder) {
          if (!autoDriftsmelt) {
            for (const alt of paretoBySlot[slot]) {
              if (alt.id === cur.armorIds[slot]) continue;
              const cand = evalComplete({ ...cur.armorIds, [slot]: alt.id }, false);
              recordCandidate(cand);
              if (cand.score > cur.score + 1e-6) { cur = cand; improved = true; }
            }
          } else {
            const rankedAlts = paretoBySlot[slot]
              .filter((alt) => alt.id !== cur.armorIds[slot])
              .map((alt) => ({ alt, quick: evalComplete({ ...cur.armorIds, [slot]: alt.id }, false).score }))
              .sort((x, y) => y.quick - x.quick)
              .slice(0, 8);
            for (const { alt } of rankedAlts) {
              const cand = evalComplete({ ...cur.armorIds, [slot]: alt.id }, true);
              recordCandidate(cand);
              if (cand.score > cur.score + 1e-6) { cur = cand; improved = true; }
            }
          }
        }
        if (!improved) break;
      }
      const top6BySlot = {};
      for (const slot of slotOrder) {
        top6BySlot[slot] = [...paretoBySlot[slot]]
          .map((a) => ({ a, sc: evalComplete({ ...cur.armorIds, [slot]: a.id }, false).score }))
          .sort((x, y) => y.sc - x.sc)
          .slice(0, 6)
          .map((x) => x.a);
      }
      const twoSlotPromising = [];
      for (let s1 = 0; s1 < 5; s1++) {
        for (let s2 = s1 + 1; s2 < 5; s2++) {
          const slot1 = slotOrder[s1];
          const slot2 = slotOrder[s2];
          for (const a1 of top6BySlot[slot1]) {
            for (const a2 of top6BySlot[slot2]) {
              if (a1.id === cur.armorIds[slot1] && a2.id === cur.armorIds[slot2]) continue;
              const testIds = { ...cur.armorIds, [slot1]: a1.id, [slot2]: a2.id };
              const quick = evalComplete(testIds, false);
              if (!autoDriftsmelt) {
                recordCandidate(quick);
                if (quick.score > cur.score + 1e-6) cur = quick;
              } else {
                twoSlotPromising.push(quick);
              }
            }
          }
        }
      }
      if (autoDriftsmelt && twoSlotPromising.length) {
        twoSlotPromising.sort((a, b) => b.score - a.score);
        for (const p of twoSlotPromising.slice(0, 12)) {
          const full = evalComplete(p.armorIds, true);
          recordCandidate(full);
          if (full.score > cur.score + 1e-6) cur = full;
        }
      }
    }

    incumbent = [...bestPool.values()].sort(compareCandidatesDeterministic)[0];
    lowerBound = incumbent ? incumbent.score : 0;

    if (onProgress) {
      onProgress({
        phase: 'warm_start',
        evaluatedCount,
        prunedByBoundCount: 0,
        openNodeCount: 1,
        lowerBound: Math.round(lowerBound),
        upperBound: null,
        optimalityGapPct: null,
        elapsedMs: Math.round(performance.now() - t0),
        cumulativeDurationMs: Math.round(priorDurationMs + (performance.now() - t0)),
        resumeCount,
        interimTop3: [...bestPool.values()].sort(compareCandidatesDeterministic).slice(0, 3),
      });
    }

    const rootUb = computeArmorSuffixUpperBound(
      catalog, weapon, weaponSnap, baseEvalCfg, objective,
      weaponBaseMap, 0, 0, suffixMax, suffixMaxSlots, bucketCaps, autoDriftsmelt, relevantDriftSkills, ubMemo
    );
    heap.push({ depth: 0, armorIds: {}, rawMap: weaponBaseMap, slots: 0, ub: rootUb });
  }

  // 4. BEST-FIRST (MAX-UB) RESUMABLE EXACT BRANCH-AND-BOUND OVER ALL PARETO SLOTS!
  let nodesThisRun = 0;
  let terminationReason = TERMINATION_REASONS.PROVEN_OPTIMAL;
  const tBnb0 = performance.now();

  while (heap.size > 0) {
    const top = heap.peek();
    // Global termination condition: ALL remaining open nodes have UB <= LB!
    if (top.ub <= lowerBound + 1e-6) {
      while (heap.size > 0) {
        const rem = heap.pop();
        prunedByBoundCount += suffixSubtreeSize[rem.depth];
      }
      terminationReason = TERMINATION_REASONS.PROVEN_OPTIMAL;
      break;
    }

    if (shouldPause()) {
      terminationReason = TERMINATION_REASONS.PAUSED;
      break;
    }
    if (shouldCancel()) {
      terminationReason = TERMINATION_REASONS.CANCELLED;
      break;
    }
    if (nodesThisRun >= maxBnbNodes) {
      terminationReason = TERMINATION_REASONS.NODE_LIMIT;
      break;
    }
    if ((performance.now() - tBnb0) >= maxBnbMs) {
      terminationReason = TERMINATION_REASONS.TIME_LIMIT;
      break;
    }
    if (heap.size >= maxOpenNodes) {
      terminationReason = TERMINATION_REASONS.MEMORY_LIMIT;
      break;
    }

    const node = heap.pop();
    bnbNodesExpanded++;
    nodesThisRun++;

    if (node.depth === 5) {
      const cand = evalComplete(node.armorIds, autoDriftsmelt);
      recordCandidate(cand);
      if (cand.score > lowerBound + 1e-9) {
        lowerBound = cand.score;
        incumbent = cand;
      }
      continue;
    }

    const slot = slotOrder[node.depth];
    const nextDepth = node.depth + 1;

    for (const armor of paretoBySlot[slot]) {
      const snap = snapCache.get(armor.id);
      const nextIds = { ...node.armorIds, [slot]: armor.id };
      const nextSlots = node.slots + (snap.driftsmeltSlots || 0);

      if (nextDepth === 5) {
        const cand = evalComplete(nextIds, autoDriftsmelt);
        recordCandidate(cand);
        if (cand.score > lowerBound + 1e-9) {
          lowerBound = cand.score;
          incumbent = cand;
        }
      } else {
        const nextMap = { ...node.rawMap };
        for (const sk of snap.skills) {
          if (relevantSet.has(sk.id)) nextMap[sk.id] = (nextMap[sk.id] || 0) + sk.level;
        }
        const childUb = computeArmorSuffixUpperBound(
          catalog, weapon, weaponSnap, baseEvalCfg, objective,
          nextMap, nextSlots, nextDepth, suffixMax, suffixMaxSlots, bucketCaps, autoDriftsmelt, relevantDriftSkills, ubMemo
        );
        if (childUb <= lowerBound + 1e-6) {
          prunedByBoundCount += suffixSubtreeSize[nextDepth];
        } else {
          heap.push({ depth: nextDepth, armorIds: nextIds, rawMap: nextMap, slots: nextSlots, ub: childUb });
        }
      }
    }

    if (onProgress && nodesThisRun % 150 === 0) {
      const curUb = heap.size > 0 ? Math.max(lowerBound, heap.peek().ub) : lowerBound;
      const curGap = computeOptimalityGapPct(Math.round(lowerBound), Math.ceil(curUb));
      onProgress({
        phase: 'bnb_searching',
        evaluatedCount,
        prunedByBoundCount,
        openNodeCount: heap.size,
        lowerBound: Math.round(lowerBound),
        upperBound: Math.ceil(curUb),
        optimalityGapPct: curGap,
        elapsedMs: Math.round(performance.now() - t0),
        cumulativeDurationMs: Math.round(priorDurationMs + (performance.now() - t0)),
        resumeCount,
      });
    }
  }

  // Final mathematically rigorous Upper Bound, Completion Status & Optimality Gap:
  const roundedLB = Math.round(lowerBound);
  const roundedUB = heap.size > 0 ? Math.max(roundedLB, Math.ceil(heap.peek().ub)) : roundedLB;
  const searchCompleted = heap.size === 0 && terminationReason === TERMINATION_REASONS.PROVEN_OPTIMAL;
  const optimalityGapPct = searchCompleted ? 0 : computeOptimalityGapPct(roundedLB, roundedUB);
  const isProvablyOptimal = searchCompleted && roundedLB === roundedUB && optimalityGapPct === 0;
  const cancelled = !searchCompleted;
  const nowIsoFull = new Date().toISOString();

  const strategy = isProvablyOptimal ? 'PARETO_BNB_EXACT' : 'PARETO_BNB_RESUMABLE';

  const proofLabelDe = isProvablyOptimal
    ? 'Mathematisch optimal innerhalb des dokumentierten Suchraums und der verwendeten Berechnungsbedingungen.'
    : `Bestes bisher gefundenes Ergebnis – Optimalität noch nicht nachgewiesen (${terminationReason}, Lücke ≤ ${optimalityGapPct !== null ? optimalityGapPct.toFixed(2) : '?'} %).`;

  const top3 = [...bestPool.values()]
    .sort(compareCandidatesDeterministic)
    .slice(0, 3);

  const elapsedMs = Math.round(performance.now() - t0);
  const cumulativeDurationMs = priorDurationMs + elapsedMs;

  const searchMeta = {
    strategy,
    searchCompleted,
    terminationReason,
    isProvablyOptimal,
    proofLabelDe,
    rawSpace,
    paretoSpace,
    paretoCounts,
    slotOrder,
    evaluatedCount,
    prunedByBoundCount,
    bnbNodesExpanded,
    openNodeCount: heap.size,
    lowerBound: roundedLB,
    upperBound: roundedUB,
    optimalityGapPct,
    cancelled,
    elapsedMs,
    cumulativeDurationMs,
    resumeCount,
    resumedFromCheckpoint,
    checkpointRejectedReason,
    lastCheckpointAt: nowIsoFull,
    lastResumedAt,
  };

  // Serialize lossless resumable checkpoint (zero open nodes dropped!)
  let checkpoint = null;
  if (options.returnCheckpoint !== false) {
    const compactOpenNodes = heap.a.map(compactifyNode);
    checkpoint = createCheckpointPayload({
      buildId,
      weaponId: weapon.id,
      mode,
      catalogVersion: catalog.meta?.updatedAt || null,
      combatConditions: {
        weaponGrade,
        armorGrade,
        targetMonsterId,
        requiredSkills,
        autoDriftsmelt,
        driftsmelts: userDriftsmelts,
        styleAttackBonus: options.styleAttackBonus || 0,
        styleElementBonus: options.styleElementBonus || 0,
        styleAffinityBonus: options.styleAffinityBonus || 0,
        customConditions,
      },
      configHash,
      searchStrategy: strategy,
      slotOrder,
      paretoIdsBySlot,
      paretoCounts,
      rawSpace,
      paretoSpace,
      openNodes: compactOpenNodes,
      lowerBound: roundedLB,
      upperBound: roundedUB,
      optimalityGapPct,
      bestPool: top3.map((c) => ({
        armorIds: c.armorIds,
        driftsmelts: c.driftsmelts,
        score: c.score,
      })),
      evaluatedCount,
      prunedByBoundCount,
      prunedBreakdown: {
        byPareto: rawSpace - paretoSpace,
        byArmorBound: prunedByBoundCount,
        byDriftBound: driftPrunedTotal,
      },
      bnbNodesExpanded,
      cumulativeDurationMs,
      resumeCount,
      lastCheckpointAt: nowIsoFull,
      lastResumedAt,
      terminationReason,
      searchCompleted,
      isProvablyOptimal,
    });
  }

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
  results.checkpoint = checkpoint;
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
    .sort((a, b) => b.power - a.power || (a.weapon.id < b.weapon.id ? -1 : 1))
    .slice(0, 8);
}
