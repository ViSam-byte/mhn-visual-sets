/**
 * MHN Visual Sets — Unified Verification Status & Honest Build Quality Engine (Phase 4)
 *
 * Single source of truth for:
 *   - Enforced verification status values (7 official statuses + independent validationFlags)
 *   - Strict separation of A) Calculation Quality, B) Build Quality, C) Independent META Evidence
 *   - Zero automatic S+ META / S META promotion without proven optimality + independent META proof
 */

import { SLOT_ORDER } from './engine.js';

export const ENGINE_VERSION = '5.0.0';
export const OPTIMIZER_VERSION = '5.0.0';

export const VALID_VERIFICATION_STATUSES = [
  'RECHNERISCH_OPTIMAL',
  'RECHNERISCH_GEPRUEFT',
  'TEILWEISE_GEPRUEFT',
  'EXTERN_VALIDIERT',
  'COMMUNITY_BESTAETIGT',
  'NICHT_GEPRUEFT',
  'VERALTET',
];

export const TERMINATION_REASONS = {
  PROVEN_OPTIMAL: 'PROVEN_OPTIMAL',
  EXHAUSTIVE_COMPLETE: 'EXHAUSTIVE_COMPLETE',
  TIME_LIMIT: 'TIME_LIMIT',
  NODE_LIMIT: 'NODE_LIMIT',
  MEMORY_LIMIT: 'MEMORY_LIMIT',
  PAUSED: 'PAUSED',
  CANCELLED: 'CANCELLED',
  FIXED_EVALUATION: 'FIXED_EVALUATION',
  NOT_RUN: 'NOT_RUN',
};

const MODE_SHORT_LABEL = {
  MAX_DPS: { de: 'Max DPS', en: 'Max DPS' },
  REAL_DPS: { de: 'Praxis-DPS', en: 'Practice DPS' },
  ELEMENT_META: { de: 'Element', en: 'Element' },
  RAW_META: { de: 'Rohschaden', en: 'Raw' },
  STATUS_META: { de: 'Status', en: 'Status' },
  COMFORT: { de: 'Komfort', en: 'Comfort' },
  FARM: { de: 'Farm', en: 'Farm' },
  BEGINNER: { de: 'Beginner', en: 'Beginner' },
  ENDGAME: { de: 'Endgame', en: 'Endgame' },
};

/**
 * Validate equipment & catalog consistency for a build.
 */
export function checkCatalogConsistency(catalog, buildInput) {
  const errors = [];
  const w = catalog.weapons?.[buildInput.weaponId];
  if (!w) {
    errors.push(`Waffe nicht im aktuellen Katalog: ${buildInput.weaponId}`);
    return { valid: false, errors };
  }
  for (const slot of SLOT_ORDER) {
    const aid = buildInput.armorIds?.[slot];
    const a = catalog.armors?.[aid];
    if (!a) errors.push(`Rüstungsteil (${slot}) nicht im Katalog: ${aid}`);
    else if (a.slot !== slot) errors.push(`Slot-Fehler bei ${aid}: erwartet ${slot}, erhalten ${a.slot}`);
  }
  for (const d of buildInput.driftsmelts || []) {
    if (!catalog.skills?.[d]) errors.push(`Unbekannter Driftsmelt-Skill: ${d}`);
  }
  return { valid: errors.length === 0, errors };
}

/**
 * Verify whether an external validation entry is genuinely concrete (not just a homepage URL).
 */
export function isConcreteExternalValidation(entry) {
  return Boolean(
    entry &&
    typeof entry.source === 'string' && entry.source.trim().length > 0 &&
    typeof entry.url === 'string' && /^https?:\/\//.test(entry.url) &&
    typeof entry.verifiedDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(entry.verifiedDate) &&
    entry.checkedValues && typeof entry.checkedValues === 'object' && Object.keys(entry.checkedValues).length > 0 &&
    typeof entry.checkedMechanic === 'string' && entry.checkedMechanic.trim().length > 0 &&
    typeof entry.scope === 'string' && entry.scope.trim().length > 0
  );
}

/**
 * Verify whether a community reference entry is concrete (specific build/guide reference, not generic link).
 */
export function isConcreteCommunityReference(entry) {
  return Boolean(
    entry &&
    typeof entry.source === 'string' && entry.source.trim().length > 0 &&
    typeof entry.referenceTitle === 'string' && entry.referenceTitle.trim().length > 0 &&
    typeof entry.url === 'string' && /^https?:\/\//.test(entry.url) &&
    typeof entry.verifiedDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(entry.verifiedDate)
  );
}

/**
 * Compute exact relative optimality gap from lower and upper bounds.
 * Returns null if bounds are missing or invalid.
 */
export function computeOptimalityGapPct(lowerBound, upperBound) {
  if (typeof lowerBound !== 'number' || typeof upperBound !== 'number' || !Number.isFinite(lowerBound) || !Number.isFinite(upperBound)) {
    return null;
  }
  if (upperBound <= 0) return lowerBound === upperBound ? 0 : null;
  if (upperBound <= lowerBound) return 0;
  return Math.round(((upperBound - lowerBound) / upperBound) * 10000) / 100;
}

/**
 * Strictly derive the primary `verificationStatus`, independent `validationFlags`,
 * separated `buildQuality`, `metaEvidence`, and honest display label (`tagDe` / `tagEn`).
 *
 * Enforces all Phase-4 invariants:
 *   - Never RECHNERISCH_OPTIMAL if gap > 0, searchCompleted !== true, or LB !== UB
 *   - Automatically TEILWEISE_GEPRUEFT if search terminated early (TIME_LIMIT / NODE_LIMIT / CANCELLED)
 *   - Never EXTERN_VALIDIERT without concrete external validation records
 *   - Never COMMUNITY_BESTAETIGT without concrete community build references
 *   - Never S+ META or S META without proven quality AND independent META evidence
 */
export function assessBuildVerification({
  catalog,
  weaponId,
  armorIds,
  driftsmelts = [],
  mode = 'REAL_DPS',
  evaluation,
  searchMeta = null,
  externalValidations = [],
  communityReferences = [],
  comparisonNoteDe = null,
  verificationDate = new Date().toISOString().slice(0, 10),
}) {
  const catCheck = checkCatalogConsistency(catalog, { weaponId, armorIds, driftsmelts });
  const concreteExternal = (externalValidations || []).filter(isConcreteExternalValidation);
  const concreteCommunity = (communityReferences || []).filter(isConcreteCommunityReference);

  const hasEval = Boolean(evaluation && evaluation.realDps && evaluation.maxDps);
  const hasSearch = Boolean(searchMeta && typeof searchMeta.rawSpace === 'number' && typeof searchMeta.evaluatedCount === 'number');

  const lowerBound = hasSearch && typeof searchMeta.lowerBound === 'number' ? searchMeta.lowerBound : null;
  const upperBound = hasSearch && typeof searchMeta.upperBound === 'number' ? searchMeta.upperBound : null;
  const optimalityGapPct = hasSearch ? computeOptimalityGapPct(lowerBound, upperBound) : null;
  const terminationReason = hasSearch
    ? (searchMeta.terminationReason || (searchMeta.isProvablyOptimal ? TERMINATION_REASONS.PROVEN_OPTIMAL : TERMINATION_REASONS.TIME_LIMIT))
    : (hasEval ? TERMINATION_REASONS.FIXED_EVALUATION : TERMINATION_REASONS.NOT_RUN);

  const searchCompleted = hasSearch
    ? Boolean(
        searchMeta.searchCompleted === true &&
        (terminationReason === TERMINATION_REASONS.PROVEN_OPTIMAL || terminationReason === TERMINATION_REASONS.EXHAUSTIVE_COMPLETE)
      )
    : false;

  const isProvablyOptimal = Boolean(
    catCheck.valid &&
    hasEval &&
    hasSearch &&
    searchCompleted &&
    searchMeta.isProvablyOptimal === true &&
    lowerBound !== null &&
    upperBound !== null &&
    lowerBound === upperBound &&
    optimalityGapPct === 0
  );

  const hasBlocked = hasEval ? (evaluation.blockedSkills?.length || 0) > 0 : false;
  const hasInactiveSecrets = hasEval ? (evaluation.inactiveSecrets?.length || 0) > 0 : false;
  const warnings = [
    ...catCheck.errors,
    ...(evaluation?.realDps?.warnings || []),
    ...(evaluation?.inactiveSecrets || []).map(
      (s) => `Inaktives Geheimnis: ${s.skillId} benötigt ${s.requiresSkillId} St. ${s.requiredLevel} (aktuell St. ${s.actualLevel})`
    ),
  ];

  // 1. Primary verificationStatus (strictly enforced!)
  let verificationStatus = 'NICHT_GEPRUEFT';
  if (!catCheck.valid) {
    verificationStatus = 'VERALTET';
  } else if (!hasEval) {
    verificationStatus = 'NICHT_GEPRUEFT';
  } else if (isProvablyOptimal && !hasBlocked) {
    verificationStatus = 'RECHNERISCH_OPTIMAL';
  } else if (hasSearch && !searchCompleted) {
    // Search hit time/node/cancel limit or did not prove optimality -> strictly TEILWEISE_GEPRUEFT!
    verificationStatus = 'TEILWEISE_GEPRUEFT';
  } else if (!hasBlocked && hasEval) {
    // Complete direct evaluation (no aborted search) with valid data & zero conflicts
    verificationStatus = 'RECHNERISCH_GEPRUEFT';
  } else {
    verificationStatus = 'TEILWEISE_GEPRUEFT';
  }

  // Independent multi-dimensional flags (allows e.g. optimal + externally validated simultaneously!)
  const validationFlags = {
    mathematicallyOptimal: isProvablyOptimal && !hasBlocked,
    calculationVerified: catCheck.valid && hasEval && !hasBlocked && (isProvablyOptimal || terminationReason === TERMINATION_REASONS.FIXED_EVALUATION),
    partiallySearched: hasSearch && !searchCompleted,
    externallyValidated: concreteExternal.length > 0,
    communityConfirmed: concreteCommunity.length > 0,
    outdated: !catCheck.valid,
  };

  // 2. Build Quality (Category B — strictly separate from calculation optimality & META proof!)
  const modeFit =
    mode === 'COMFORT' ? (evaluation?.comfortScore >= 45 ? 'hoch' : 'mittel')
    : mode === 'FARM' ? ((evaluation?.partbreakMultiplier || 1) >= 1.35 ? 'hoch' : 'mittel')
    : mode === 'BEGINNER' ? 'einsteigerfreundlich'
    : (!hasBlocked && !hasInactiveSecrets ? 'hoch' : 'mit Hinweisen');

  const buildQuality = {
    modeFit,
    hasInactiveSecrets,
    hasBlockedSkills: hasBlocked,
    warningsCount: warnings.length,
    driftsmeltSlotsUsed: evaluation?.appliedDriftsmelts?.length || 0,
    driftsmeltSlotsTotal: evaluation?.totalDriftSlots || 0,
    summaryDe: hasBlocked
      ? 'Enthält blockierte Skill-Konflikte'
      : hasInactiveSecrets
        ? 'Mechanisch nutzbar, enthält inaktive Geheimfähigkeiten'
        : 'Keine Skill-Konflikte; alle aktiven Effekte korrekt berücksichtigt',
  };

  // 3. Independent META Evidence (Category C — NEVER fabricated!)
  const hasMetaProof = concreteExternal.length > 0 && concreteCommunity.length > 0;
  const metaEvidence = {
    status: hasMetaProof ? 'BESTAETIGT' : (concreteExternal.length > 0 || concreteCommunity.length > 0) ? 'TEILWEISE' : 'NICHT_NACHGEWIESEN',
    hasIndependentComparison: Boolean(comparisonNoteDe),
    externalValidations: concreteExternal,
    communityReferences: concreteCommunity,
    notesDe: hasMetaProof
      ? 'Durch konkrete externe Berechnung und Community-Referenz belegt.'
      : 'Kein unabhängiger externer Build- oder Community-META-Nachweis hinterlegt (rein interne Optimizer-Bewertung).',
  };

  // 4. Honest Display Label (ZERO automatic S+ META or S META without independent META proof!)
  const modeLabel = MODE_SHORT_LABEL[mode] || { de: mode, en: mode };
  let tagDe;
  let tagEn;
  let certaintyStatementDe;
  let certaintyStatementEn;

  if (!catCheck.valid) {
    tagDe = 'VERALTET';
    tagEn = 'OUTDATED';
    certaintyStatementDe = 'Ausrüstungsdaten stimmen nicht mehr mit dem aktuellen Katalog überein.';
    certaintyStatementEn = 'Equipment data no longer matches the current catalog.';
  } else if (isProvablyOptimal && !hasBlocked) {
    if (hasMetaProof && !hasInactiveSecrets && warnings.length === 0) {
      tagDe = 'S+ META';
      tagEn = 'S+ META';
    } else {
      tagDe = `OPTIMAL · ${modeLabel.de.toUpperCase()}`;
      tagEn = `OPTIMAL · ${modeLabel.en.toUpperCase()}`;
    }
    certaintyStatementDe = 'Mathematisch optimal innerhalb des dokumentierten Suchraums und der verwendeten Berechnungsbedingungen.';
    certaintyStatementEn = 'Mathematically optimal within the documented search space and calculation conditions.';
  } else if (verificationStatus === 'TEILWEISE_GEPRUEFT') {
    tagDe = `KANDIDAT · ${modeLabel.de.toUpperCase()}`;
    tagEn = `CANDIDATE · ${modeLabel.en.toUpperCase()}`;
    certaintyStatementDe = 'Bestes bisher gefundenes Ergebnis – Optimalität noch nicht nachgewiesen.';
    certaintyStatementEn = 'Best result found so far – optimality not yet proven.';
  } else {
    tagDe = `GEPRÜFT · ${modeLabel.de.toUpperCase()}`;
    tagEn = `CHECKED · ${modeLabel.en.toUpperCase()}`;
    certaintyStatementDe = 'Intern berechnet und geprüft – globale Optimalität über alle Kombinationen nicht nachgewiesen.';
    certaintyStatementEn = 'Internally evaluated and checked – global optimality not proven.';
  }

  const validationNotes = [certaintyStatementDe];
  if (metaEvidence.status === 'NICHT_NACHGEWIESEN') {
    validationNotes.push('META-Nachweis: nicht extern belegt (kein automatisches S-/S+-Rating).');
  }
  if (hasSearch && !searchCompleted) {
    validationNotes.push(`Suche beendet wegen ${terminationReason} (Optimalitätslücke ≤ ${optimalityGapPct !== null ? `${optimalityGapPct.toFixed(2)} %` : 'offen'}).`);
  }

  return {
    verificationStatus,
    verificationDate,
    validationFlags,
    catalogVersion: catalog.meta?.updatedAt || null,
    engineVersion: ENGINE_VERSION,
    optimizerVersion: OPTIMIZER_VERSION,
    searchStrategy: hasSearch ? searchMeta.strategy : 'DIRECT_EVALUATION',
    searchCompleted,
    isProvablyOptimal,
    optimalityGapPct,
    lowerBound,
    upperBound,
    rawSpace: hasSearch ? searchMeta.rawSpace : null,
    paretoSpace: hasSearch ? searchMeta.paretoSpace : null,
    evaluatedCount: hasSearch ? searchMeta.evaluatedCount : (hasEval ? 1 : 0),
    prunedByBoundCount: hasSearch ? (searchMeta.prunedByBoundCount ?? 0) : 0,
    openNodeCount: hasSearch ? (searchMeta.openNodeCount ?? 0) : 0,
    searchDurationMs: hasSearch ? (searchMeta.cumulativeDurationMs ?? searchMeta.elapsedMs ?? null) : null,
    resumeCount: hasSearch ? (searchMeta.resumeCount ?? 0) : 0,
    lastCheckpointAt: hasSearch ? (searchMeta.lastCheckpointAt ?? null) : null,
    lastResumedAt: hasSearch ? (searchMeta.lastResumedAt ?? null) : null,
    terminationReason,
    validationSources: concreteExternal,
    validationNotes,
    warnings,
    buildQuality,
    metaEvidence,
    tagDe,
    tagEn,
    certaintyStatementDe,
    certaintyStatementEn,
  };
}
