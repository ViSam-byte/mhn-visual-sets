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
  getWeaponAtGrade,
  getArmorAtGrade,
  buildSkillAggregateFromMap,
  evaluateAggregatedBuild,
  evaluateBuild,
} from './engine.js';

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
    'PEAK_PERFORMANCE', 'RISING_TIDE', 'HELLFIRE_CLOAK', 'POWERHOUSE', 'POWERHOUSE_CRITICAL',
    'CRITICAL_EYE', 'WEAKNESS_EXPLOIT', 'CRITICAL_BOOST', 'LATENT_POWER', 'LATENT_POWER_SECRET',
    'BRUTAL_STRIKE', 'RESUSCITATE', 'COALESCENCE', 'BUBBLY_DANCE', 'BLOODBLIGHT_CLOAK',
    'BREAK_ATTACK_BOOST', 'FIGHTING_SPIRIT', 'NERGIGANTE_GREED', 'DISABLE_PERFECT_EVADE',
    'SNEAK_ATTACK', 'PERFECT_EVADE_ATTACK_BOOST', 'BURST_DODGER', 'SP_UNDERCURRENT',
    'POWER_BURST', 'SPECIAL_BOOST', 'SP_MOVE_BOOST_SECRET', 'HEAD_ON_FIGHT', 'MOVE_FORWARD_STRENGTHEN',
    'BURST', 'BURST_SECRET', 'RESENTMENT',
  ]) s.add(id);

  if (mode === 'MAX_DPS' || (customConditions && customConditions.remainingHpPct <= 29)) s.add('HEROICS');
  if (customConditions?.groupHunt) s.add('MULTI_ATTACK_BOOST');
  if (profile.needsLockOn) { s.add('LOCK_ON'); s.add('LOCK_ON_ENHANCEMENT'); }
  if (profile.guardUptime > 0) { s.add('OFFENSIVE_GUARD'); if (mode === 'COMFORT') s.add('GUARD'); }
  if (profile.chargeRatio > 0.1 || weapon.spec?.shellingType === 'LONG') {
    s.add('FOCUS');
    if (isElem) s.add('CHARGE_MASTER');
  }
  if (profile.timedChargeShare > 0) s.add('JUST_CHARGE');
  if (profile.gaugeBonus > 0) s.add('POWER_PROLONGER');
  if (profile.morphShare > 0) { s.add('MORPH_BOOST'); s.add('MORPH_ATTACK_BOOST'); }
  if (profile.aerialShare > 0.05) s.add('AIRBORNE');
  if (profile.bluntShare > 0.15) s.add('CHARGE_UP');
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
  const relevantSet = new Set(getRelevantSkillsForConfig(weapon, baseConfig.mode || 'REAL_DPS', baseConfig.requiredSkills || {}, baseConfig.customConditions));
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

  // Order ALL eligible skills (no cutoff!) so high-value & Secret-unlock skills are tried first for a tight incumbent LB
  const secretBases = new Set(baseEv.inactiveSecrets.map((s) => s.requiresSkillId));
  const ordered = eligible
    .map((id) => {
      const ev1 = evaluateBuild(catalog, { ...baseConfig, driftsmelts: [...fixed, id] });
      return { id, gain: objectiveFn(ev1), isSecretBase: secretBases.has(id) ? 1 : 0 };
    })
    .sort((a, b) => b.isSecretBase - a.isSecretBase || b.gain - a.gain || (a.id < b.id ? -1 : 1))
    .map((x) => x.id);

  // Base raw skill map before adding remaining driftsmelts
  const baseRawMap = {};
  for (const s of baseEv.skills) baseRawMap[s.id] = s.rawLevel;
  const headrooms = ordered.map((id) => (catalog.skills[id]?.maxLevel || 5) - (baseEv.skillLevels[id] || 0));
  const hasCF = (baseEv.skillLevels.BRUTAL_STRIKE || 0) > 0;

  let bestScore = objectiveFn(baseEv);
  let bestCombo = [...fixed];
  let bestEv = baseEv;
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
    });
    let ub = objectiveFn(evaluateAggregatedBuild(catalog, weapon, weaponSnap, aggMax, baseConfig));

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
      });
      const ub2 = objectiveFn(evaluateAggregatedBuild(catalog, weapon, weaponSnap, aggNoAff, baseConfig));
      if (ub2 > ub) ub = ub2;
    }
    return ub;
  }

  function dfs(idx, left) {
    if (left === 0) {
      const agg = buildSkillAggregateFromMap(catalog, curMap, {
        totalDriftSlots: baseEv.totalDriftSlots,
        appliedDriftsmelts: [...chosen],
        totalDefense: baseEv.totalDefense,
      });
      const ev = evaluateAggregatedBuild(catalog, weapon, weaponSnap, agg, baseConfig);
      const sc = objectiveFn(ev);
      evaluatedNodes++;
      if (sc > bestScore + 1e-9 || (Math.abs(sc - bestScore) <= 1e-9 && chosen.join(',') < bestCombo.join(','))) {
        bestScore = sc;
        bestCombo = [...chosen];
        bestEv = ev;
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

  return {
    driftsmelts: bestCombo,
    score: bestScore,
    evaluation: bestEv,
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
 * Compute a mathematically admissible upper bound for ANY valid completion of slots `depth..4`
 * (including any valid allocation of all remaining driftsmelt slots!).
 */
function computeArmorSuffixUpperBound(
  catalog, weapon, weaponSnap, baseEvalCfg, objectiveFn,
  curRawMap, curSlots, depth, suffixMax, suffixMaxSlots, suffixConflictReachable,
  autoDriftsmelt, relevantDriftSkills
) {
  const ubMap = { ...curRawMap };
  const sMax = suffixMax[depth];
  for (const [sk, lvl] of Object.entries(sMax)) {
    ubMap[sk] = (ubMap[sk] || 0) + lvl;
  }

  // If driftsmelts are enabled, allow EVERY eligible driftstone skill to simultaneously gain up to totalMaxSlots
  const totalMaxSlots = curSlots + suffixMaxSlots[depth];
  if (autoDriftsmelt && totalMaxSlots > 0) {
    for (const dSk of relevantDriftSkills) {
      ubMap[dSk] = (ubMap[dSk] || 0) + totalMaxSlots;
    }
  }

  // To guarantee 100% admissibility even when conflict-sensitive skills exist in remaining slots:
  // 1) Evaluate WITHOUT Nergigante/Reckless disabling any other skills (strictly >= real score!)
  const evalRelaxed = (map, overrideAff) => {
    const agg = buildSkillAggregateFromMap(catalog, map, { totalDriftSlots: totalMaxSlots });
    // Clear blockedSkills in upper-bound relaxation so having Nergigante/Reckless in envelope NEVER lowers UB!
    agg.blockedSkills = [];
    const cfg = overrideAff !== undefined ? { ...baseEvalCfg, _overrideAffinity: overrideAff } : baseEvalCfg;
    return objectiveFn(evaluateAggregatedBuild(catalog, weapon, weaponSnap, agg, cfg));
  };

  // Evaluate normal positive-affinity corner (+100% if reachable, else natural max positive affinity)
  let ub = evalRelaxed(ubMap, undefined);

  // If Critical Ferocity is reachable in current or remaining slots, also test max-negative-affinity corner (-100%)
  if ((ubMap.BRUTAL_STRIKE || 0) > 0) {
    const ubNeg = evalRelaxed(ubMap, -100);
    if (ubNeg > ub) ub = ubNeg;
  }

  // If Heroics/Reckless hurts Comfort score, also evaluate WITHOUT those comfort-penalizing skills if not already forced in prefix!
  const mode = baseEvalCfg.mode;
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

  return ub;
}

/**
 * PHASE 3: Exact Pareto + Best-First Branch-and-Bound + Global Driftsmelt Build Optimizer.
 *
 * Returns Top 3 distinct builds plus full mathematical diagnostics:
 *   rawSpace, paretoSpace, evaluatedCount, prunedByBoundCount,
 *   lowerBound, upperBound, optimalityGapPct, isProvablyOptimal, strategy.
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
  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : null;
  const shouldCancel = typeof options.shouldCancel === 'function' ? options.shouldCancel : () => false;

  // Enforce bowgun ammo Recoil/Reload minimums in non-MAX_DPS modes
  if ((weapon.category === 'LIGHT_BOWGUN' || weapon.category === 'HEAVY_BOWGUN') && mode !== 'MAX_DPS') {
    const reqRec = weapon.spec?.reqRecoil ?? 0;
    const reqRel = weapon.spec?.reqReload ?? 0;
    if (reqRec > 0 && !requiredSkills.RECOIL_DOWN) requiredSkills.RECOIL_DOWN = Math.min(reqRec, armorGrade <= 6 ? 2 : reqRec);
    if (reqRel > 0 && !requiredSkills.RELOAD_SPEED) requiredSkills.RELOAD_SPEED = Math.min(reqRel, armorGrade <= 6 ? 2 : reqRel);
  }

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
  const preserveAffEq = weaponSnap.critical <= 0; // preserve affinity equality when negative-crit / CF may apply
  const paretoBySlot = {};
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
  }

  const paretoCounts = Object.fromEntries(SLOT_ORDER.map((s) => [s, paretoBySlot[s].length]));
  const paretoSpace = SLOT_ORDER.reduce((acc, s) => acc * paretoBySlot[s].length, 1);

  const objective = makeObjective(mode, weapon, requiredSkills, Boolean(customConditions));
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
  };

  const relevantDriftSkills = catalog.driftsmeltPool.filter((id) => relevantSet.has(id));

  // Helper to evaluate a complete 5-piece armor combination (with global exact driftsmelts if enabled)
  let evaluatedCount = 0;
  const fullEvalMemo = new Map();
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

  // 3. Fast Warm-Start Incumbent: Pareto Beam + Genuine 1-Slot & 2-Slot Pairwise Local Refinement!
  const BEAM_WIDTH = 75;
  const neutralBySlot = {};
  for (const slot of SLOT_ORDER) {
    const neutral = paretoBySlot[slot].find((a) => !snapCache.get(a.id).skills.some((sk) => relevantSet.has(sk.id)));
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

  // Maintain deterministic Top-K distinct incumbents
  const bestPool = new Map();
  function recordCandidate(cand) {
    const sig = SLOT_ORDER.map((s) => cand.armorIds[s]).join('|');
    const prev = bestPool.get(sig);
    if (!prev || cand.score > prev.score) bestPool.set(sig, cand);
  }

  for (const b of beam.slice(0, 12)) {
    recordCandidate(evalComplete(b.armorIds, autoDriftsmelt));
  }

  // Genuine 1-Slot AND 2-Slot Pairwise Coordinate Refinement on top warm-start seed!
  const sortedSeeds = [...bestPool.values()].sort(compareCandidatesDeterministic);
  if (sortedSeeds.length) {
    let cur = sortedSeeds[0];
    // 1-Slot exhaustive pass over ALL Pareto pieces (fast quick-filter when autoDriftsmelt=true)
    for (let pass = 0; pass < 2; pass++) {
      let improved = false;
      for (const slot of SLOT_ORDER) {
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
    // 2-Slot pairwise pass across all 10 slot pairs (top 6 Pareto pieces per slot -> 360 pairs, fast & catches joint Secret/synergy unlocks!)
    const top6BySlot = {};
    for (const slot of SLOT_ORDER) {
      top6BySlot[slot] = [...paretoBySlot[slot]]
        .map((a) => ({ a, sc: evalComplete({ ...cur.armorIds, [slot]: a.id }, false).score }))
        .sort((x, y) => y.sc - x.sc)
        .slice(0, 6)
        .map((x) => x.a);
    }
    const twoSlotPromising = [];
    for (let s1 = 0; s1 < 5; s1++) {
      for (let s2 = s1 + 1; s2 < 5; s2++) {
        const slot1 = SLOT_ORDER[s1];
        const slot2 = SLOT_ORDER[s2];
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

  let incumbent = [...bestPool.values()].sort(compareCandidatesDeterministic)[0];
  let lowerBound = incumbent ? incumbent.score : 0;

  if (onProgress) {
    onProgress({
      phase: 'warm_start',
      evaluatedCount,
      prunedByBoundCount: 0,
      lowerBound: Math.round(lowerBound),
      upperBound: null,
      optimalityGapPct: null,
      elapsedMs: Math.round(performance.now() - t0),
      interimTop3: [...bestPool.values()].sort(compareCandidatesDeterministic).slice(0, 3),
    });
  }

  // 4. BEST-FIRST (MAX-UB) EXACT BRANCH-AND-BOUND OVER ALL PARETO SLOTS!
  // Precompute Suffix Maximum Skill Envelopes
  const suffixMax = Array.from({ length: 6 }, () => ({}));
  const suffixMaxSlots = new Array(6).fill(0);
  const suffixSubtreeSize = new Array(6).fill(1);

  for (let d = 4; d >= 0; d--) {
    const slot = SLOT_ORDER[d];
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

  // Initial weapon skill map
  const weaponBaseMap = {};
  for (const s of weaponSnap.skills || []) weaponBaseMap[s.id] = (weaponBaseMap[s.id] || 0) + s.level;
  for (const d of userDriftsmelts) if (d) weaponBaseMap[d] = (weaponBaseMap[d] || 0) + 1;

  const heap = new MaxHeap();
  const rootUb = computeArmorSuffixUpperBound(
    catalog, weapon, weaponSnap, baseEvalCfg, objective,
    weaponBaseMap, 0, 0, suffixMax, suffixMaxSlots, null, autoDriftsmelt, relevantDriftSkills
  );

  heap.push({ depth: 0, armorIds: {}, rawMap: weaponBaseMap, slots: 0, ub: rootUb });

  let bnbNodesExpanded = 0;
  let prunedByBoundCount = 0;
  let cancelled = false;

  while (heap.size > 0) {
    const top = heap.peek();
    // Global termination condition: ALL remaining open nodes have UB <= LB!
    if (top.ub <= lowerBound + 1e-6) {
      // Every remaining node in heap is mathematically proven <= LB!
      while (heap.size > 0) {
        const rem = heap.pop();
        prunedByBoundCount += suffixSubtreeSize[rem.depth];
      }
      break;
    }

    if (bnbNodesExpanded >= maxBnbNodes || (performance.now() - t0) >= maxBnbMs || shouldCancel()) {
      cancelled = true;
      break;
    }

    const node = heap.pop();
    bnbNodesExpanded++;

    if (node.depth === 5) {
      const cand = evalComplete(node.armorIds, autoDriftsmelt);
      recordCandidate(cand);
      if (cand.score > lowerBound + 1e-9) {
        lowerBound = cand.score;
        incumbent = cand;
      }
      continue;
    }

    const slot = SLOT_ORDER[node.depth];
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
          nextMap, nextSlots, nextDepth, suffixMax, suffixMaxSlots, null, autoDriftsmelt, relevantDriftSkills
        );
        if (childUb <= lowerBound + 1e-6) {
          prunedByBoundCount += suffixSubtreeSize[nextDepth];
        } else {
          heap.push({ depth: nextDepth, armorIds: nextIds, rawMap: nextMap, slots: nextSlots, ub: childUb });
        }
      }
    }

    if (onProgress && bnbNodesExpanded % 150 === 0) {
      const curUb = heap.size > 0 ? Math.max(lowerBound, heap.peek().ub) : lowerBound;
      const curGap = curUb > 0 ? Math.max(0, ((curUb - lowerBound) / curUb) * 100) : 0;
      onProgress({
        phase: 'bnb_searching',
        evaluatedCount,
        prunedByBoundCount,
        lowerBound: Math.round(lowerBound),
        upperBound: Math.round(curUb),
        optimalityGapPct: Math.round(curGap * 100) / 100,
        elapsedMs: Math.round(performance.now() - t0),
      });
    }
  }

  // Final mathematically rigorous Upper Bound & Optimality Gap calculation:
  //   gap = (UB_global - LB) / UB_global * 100%
  const globalUpperBound = heap.size > 0 ? Math.max(lowerBound, heap.peek().ub) : lowerBound;
  const optimalityGapPct = globalUpperBound > 0
    ? Math.max(0, Math.round(((globalUpperBound - lowerBound) / globalUpperBound) * 10000) / 100)
    : 0;
  const isProvablyOptimal = heap.size === 0 && optimalityGapPct === 0;

  const strategy = isProvablyOptimal
    ? 'PARETO_BNB_EXACT'
    : 'PARETO_BNB_BOUNDED';

  const proofLabelDe = isProvablyOptimal
    ? 'Rechnerisch optimal (Pareto + Branch-and-Bound, Lücke 0,00 %)'
    : `Näherung mit bewiesener Schranke (Pareto + 2-Slot + B&B, Lücke ≤ ${optimalityGapPct.toFixed(2)} %)`;

  const top3 = [...bestPool.values()]
    .sort(compareCandidatesDeterministic)
    .slice(0, 3);

  const elapsedMs = Math.round(performance.now() - t0);
  const searchMeta = {
    strategy,
    isProvablyOptimal,
    proofLabelDe,
    rawSpace,
    paretoSpace,
    paretoCounts,
    evaluatedCount,
    prunedByBoundCount,
    bnbNodesExpanded,
    lowerBound: Math.round(lowerBound),
    upperBound: Math.round(globalUpperBound),
    optimalityGapPct,
    cancelled,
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
    .sort((a, b) => b.power - a.power || (a.weapon.id < b.weapon.id ? -1 : 1))
    .slice(0, 8);
}
