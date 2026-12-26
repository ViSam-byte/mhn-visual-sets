/**
 * MHN Visual Sets — Persistent, Checksummed, Version-Checked Resumable Search Checkpoint System (Phase 5)
 *
 * Works identically in Node.js CLI (`scripts/resume_builds.mjs`) and Browser (`js/app.js` + `js/optimizer.worker.js`)
 * with zero external dependencies.
 *
 * Guarantees:
 *  - Deterministic canonical JSON & 64-bit dual FNV-1a integrity checksum (rejects corrupted/truncated files)
 *  - Strict version & config compatibility check (catalogVersion, engineVersion, optimizerVersion, schemaVersion, configHash)
 *  - Compact lossless open-node encoding `[depth, ub, slots, ...paretoIndices]` (zero open nodes dropped!)
 */

import { ENGINE_VERSION, OPTIMIZER_VERSION } from './verification.js';

export const CHECKPOINT_SCHEMA_VERSION = '5.0.0';

/**
 * Deterministic canonical stringify (sorts object keys recursively so hashes/checksums are 100% reproducible).
 */
export function canonicalStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return '[' + value.map(canonicalStringify).join(',') + ']';
  const keys = Object.keys(value).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + canonicalStringify(value[k])).join(',') + '}';
}

/**
 * Fast, deterministic 64-bit dual FNV-1a hex checksum (works identically in Browser & Node without crypto async).
 */
export function computeChecksum(obj) {
  const str = typeof obj === 'string' ? obj : canonicalStringify(obj);
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193) >>> 0;
    h2 ^= (c + (i & 255));
    h2 = Math.imul(h2, 0x85ebca6b) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

/**
 * Canonical configuration fingerprint for a build optimization task.
 * Any change in weapon, mode, grades, target monster, required skills, driftsmelts, owned armors,
 * style bonuses, or custom combat conditions produces a different configHash so stale checkpoints are never reused!
 */
export function computeConfigHash(options) {
  const norm = {
    weaponId: options.weaponId || null,
    mode: options.mode || 'REAL_DPS',
    weaponGrade: options.weaponGrade ?? null,
    armorGrade: options.armorGrade ?? null,
    targetMonsterId: options.targetMonsterId || null,
    requiredSkills: options.requiredSkills || {},
    autoDriftsmelt: Boolean(options.autoDriftsmelt),
    driftsmelts: [...(options.driftsmelts || [])].filter(Boolean).sort(),
    ownedArmorIds: options.ownedArmorIds ? [...options.ownedArmorIds].sort() : null,
    styleAttackBonus: Number(options.styleAttackBonus) || 0,
    styleElementBonus: Number(options.styleElementBonus) || 0,
    styleAffinityBonus: Number(options.styleAffinityBonus) || 0,
    customConditions: options.customConditions || null,
  };
  return computeChecksum(norm);
}

/**
 * Build a complete, self-verifying checkpoint object ready for JSON serialization.
 */
export function createCheckpointPayload({
  buildId = null,
  weaponId,
  mode,
  catalogVersion,
  combatConditions,
  configHash,
  searchStrategy,
  slotOrder,
  paretoIdsBySlot,
  paretoCounts,
  rawSpace,
  paretoSpace,
  openNodes,
  lowerBound,
  upperBound,
  optimalityGapPct,
  bestPool,
  evaluatedCount,
  prunedByBoundCount,
  prunedBreakdown,
  bnbNodesExpanded,
  cumulativeDurationMs,
  resumeCount,
  lastCheckpointAt,
  lastResumedAt,
  terminationReason,
  searchCompleted,
  isProvablyOptimal,
}) {
  const body = {
    schemaVersion: CHECKPOINT_SCHEMA_VERSION,
    buildId,
    weaponId,
    mode,
    catalogVersion: catalogVersion || null,
    engineVersion: ENGINE_VERSION,
    optimizerVersion: OPTIMIZER_VERSION,
    configHash,
    combatConditions,
    searchStrategy,
    slotOrder,
    paretoIdsBySlot,
    paretoCounts,
    rawSpace,
    paretoSpace,
    openNodes,
    openNodeCount: openNodes.length,
    lowerBound,
    upperBound,
    optimalityGapPct,
    bestPool,
    evaluatedCount,
    prunedByBoundCount,
    prunedBreakdown: prunedBreakdown || { byPareto: rawSpace - paretoSpace, byArmorBound: prunedByBoundCount, byDriftBound: 0 },
    bnbNodesExpanded,
    cumulativeDurationMs,
    resumeCount,
    lastCheckpointAt,
    lastResumedAt,
    terminationReason,
    searchCompleted,
    isProvablyOptimal,
  };
  return {
    ...body,
    checksum: computeChecksum(body),
  };
}

/**
 * Strictly validate checkpoint integrity and exact version/config compatibility before resuming.
 * NEVER allows silent resumption of corrupted or incompatible checkpoints!
 */
export function validateCheckpoint(checkpoint, expected) {
  if (!checkpoint || typeof checkpoint !== 'object') {
    return { valid: false, reason: 'Checkpoint fehlt oder ist kein gültiges Objekt.' };
  }
  if (checkpoint.schemaVersion !== CHECKPOINT_SCHEMA_VERSION) {
    return { valid: false, reason: `Inkompatible Schema-Version: ${checkpoint.schemaVersion} (erwartet ${CHECKPOINT_SCHEMA_VERSION})` };
  }
  if (typeof checkpoint.checksum !== 'string' || checkpoint.checksum.length !== 16) {
    return { valid: false, reason: 'Checkpoint-Checksumme fehlt oder hat ungültiges Format.' };
  }

  const { checksum, ...body } = checkpoint;
  const computed = computeChecksum(body);
  if (computed !== checksum) {
    return { valid: false, reason: `Checkpoint beschädigt (Checksumme ${checksum} != berechnet ${computed}).` };
  }

  if (checkpoint.engineVersion !== ENGINE_VERSION) {
    return { valid: false, reason: `Inkompatible Engine-Version: ${checkpoint.engineVersion} != ${ENGINE_VERSION}` };
  }
  if (checkpoint.optimizerVersion !== OPTIMIZER_VERSION) {
    return { valid: false, reason: `Inkompatible Optimizer-Version: ${checkpoint.optimizerVersion} != ${OPTIMIZER_VERSION}` };
  }
  if (expected.catalogVersion && checkpoint.catalogVersion !== expected.catalogVersion) {
    return { valid: false, reason: `Inkompatible Katalog-Version: ${checkpoint.catalogVersion} != ${expected.catalogVersion}` };
  }
  if (expected.weaponId && checkpoint.weaponId !== expected.weaponId) {
    return { valid: false, reason: `Waffen-ID stimmt nicht überein: ${checkpoint.weaponId} != ${expected.weaponId}` };
  }
  if (expected.mode && checkpoint.mode !== expected.mode) {
    return { valid: false, reason: `Modus stimmt nicht überein: ${checkpoint.mode} != ${expected.mode}` };
  }
  if (expected.configHash && checkpoint.configHash !== expected.configHash) {
    return { valid: false, reason: `Konfigurations-Hash inkompatibel (Kampfbedingungen oder Parameter geändert).` };
  }
  if (!Array.isArray(checkpoint.openNodes) || !Array.isArray(checkpoint.slotOrder) || checkpoint.slotOrder.length !== 5) {
    return { valid: false, reason: 'Unvollständige Suchknoten- oder Slot-Struktur im Checkpoint.' };
  }
  if (expected.paretoIdsBySlot) {
    for (const slot of checkpoint.slotOrder) {
      const a = checkpoint.paretoIdsBySlot?.[slot];
      const b = expected.paretoIdsBySlot?.[slot];
      if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length || a.some((id, idx) => id !== b[idx])) {
        return { valid: false, reason: `Pareto-Frontier für Slot ${slot} stimmt nicht mehr überein.` };
      }
    }
  }
  if (checkpoint.buildId && expected.buildId && checkpoint.buildId !== expected.buildId) {
    return { valid: false, reason: `Build-ID stimmt nicht überein: ${checkpoint.buildId} != ${expected.buildId}` };
  }

  return { valid: true, reason: 'OK' };
}
