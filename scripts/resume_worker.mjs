#!/usr/bin/env node
/**
 * Worker Thread for parallel, deterministic, resumable MHN build optimization (Phase 5).
 * Receives one build job at a time from `scripts/resume_builds.mjs`, validates & loads its
 * persistent checkpoint (if present), continues Best-First B&B, writes back the updated
 * checksummed checkpoint atomically, and returns the verified build record.
 */

import fs from 'node:fs';
import path from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';
import { ELEMENT_TYPES, STATUS_TYPES } from '../js/engine.js';
import { optimizeBuilds, OPTIMIZATION_MODES } from '../js/optimizer.js';
import { assessBuildVerification } from '../js/verification.js';

const catalog = JSON.parse(fs.readFileSync(workerData.catalogPath, 'utf8'));
const checkpointDir = workerData.checkpointDir;

function loadCheckpointSafe(filePath) {
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return { __corrupted: true };
  }
}

function saveCheckpointAtomic(filePath, cp) {
  const tmpPath = `${filePath}.tmp.${process.pid}`;
  fs.writeFileSync(tmpPath, JSON.stringify(cp), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

parentPort.on('message', (job) => {
  try {
    const { spec, budget, nowIso, skipOptimal } = job;
    const cpPath = path.join(checkpointDir, `${spec.id}.json`);
    const existingCp = loadCheckpointSafe(cpPath);

    // If skipOptimal and existing checkpoint is already valid & provably optimal, do an instant idempotent restore
    const effectiveBudget = (skipOptimal && existingCp?.searchCompleted && existingCp?.isProvablyOptimal)
      ? { maxBnbNodes: 0, maxBnbMs: 0 }
      : budget;

    const results = optimizeBuilds(catalog, {
      buildId: spec.id,
      weaponId: spec.weaponId,
      mode: spec.mode,
      weaponGrade: spec.weaponGrade,
      armorGrade: spec.armorGrade,
      autoDriftsmelt: spec.autoDriftsmelt,
      maxBnbNodes: effectiveBudget.maxBnbNodes,
      maxBnbMs: effectiveBudget.maxBnbMs,
      maxOpenNodes: effectiveBudget.maxOpenNodes || 250_000,
      resumeCheckpoint: existingCp && !existingCp.__corrupted ? existingCp : null,
      returnCheckpoint: true,
    });

    if (results.checkpoint) {
      saveCheckpointAtomic(cpPath, results.checkpoint);
    }

    const best = results[0];
    const ev = best.evaluation;
    const sm = best.searchMeta;
    const w = catalog.weapons[spec.weaponId];
    const modeMeta = OPTIMIZATION_MODES[spec.mode];

    const verification = assessBuildVerification({
      catalog,
      weaponId: w.id,
      armorIds: best.armorIds,
      driftsmelts: best.driftsmelts,
      mode: spec.mode,
      evaluation: ev,
      searchMeta: sm,
      externalValidations: [],
      communityReferences: [],
      verificationDate: nowIso,
    });

    const topSkillsDe = ev.skills.slice(0, 3).map((s) => `${catalog.skills[s.id]?.nameDe || s.id} St. ${s.level}`).join(' · ');
    const topSkillsEn = ev.skills.slice(0, 3).map((s) => `${catalog.skills[s.id]?.nameEn || s.id} Lv.${s.level}`).join(' · ');

    const buildRecord = {
      id: spec.id,
      titleDe: spec.titleDe,
      titleEn: spec.titleEn,
      tagDe: verification.tagDe,
      tagEn: verification.tagEn,
      categoryMode: spec.mode,
      playstyle: spec.mode === 'FARM' ? 'FARM' : spec.mode === 'COMFORT' ? 'COMFORT' : spec.mode === 'BEGINNER' ? 'BEGINNER' : ELEMENT_TYPES.includes(w.element) ? 'ELEMENT' : STATUS_TYPES.includes(w.element) ? 'STATUS' : 'RAW',
      focusDe: `${modeMeta.nameDe} · ${topSkillsDe}`,
      focusEn: `${modeMeta.nameEn} · ${topSkillsEn}`,
      weapon: w.id,
      category: w.category,
      element: w.element,
      weaponGrade: spec.weaponGrade,
      armorGrade: spec.armorGrade,
      armor: best.armorIds,
      driftsmelts: best.driftsmelts,
      computedSkills: ev.skills.map((s) => ({ id: s.id, level: s.level, rawLevel: s.rawLevel })),

      verificationStatus: verification.verificationStatus,
      verificationDate: verification.verificationDate,
      validationFlags: verification.validationFlags,
      catalogVersion: verification.catalogVersion,
      engineVersion: verification.engineVersion,
      optimizerVersion: verification.optimizerVersion,
      searchStrategy: verification.searchStrategy,
      searchCompleted: verification.searchCompleted,
      isProvablyOptimal: verification.isProvablyOptimal,
      optimalityGapPct: verification.optimalityGapPct,
      lowerBound: verification.lowerBound,
      upperBound: verification.upperBound,
      rawSpace: verification.rawSpace,
      paretoSpace: verification.paretoSpace,
      evaluatedCount: verification.evaluatedCount,
      prunedByBoundCount: verification.prunedByBoundCount,
      openNodeCount: verification.openNodeCount,
      searchDurationMs: verification.searchDurationMs,
      resumeCount: verification.resumeCount,
      lastCheckpointAt: verification.lastCheckpointAt,
      lastResumedAt: verification.lastResumedAt,
      terminationReason: verification.terminationReason,
      validationSources: verification.validationSources,
      validationNotes: verification.validationNotes,
      warnings: verification.warnings,
      buildQuality: verification.buildQuality,
      metaEvidence: verification.metaEvidence,
      certaintyStatementDe: verification.certaintyStatementDe,
      certaintyStatementEn: verification.certaintyStatementEn,

      verifiedAt: verification.verificationDate,
      searchMeta: {
        strategy: verification.searchStrategy,
        searchCompleted: verification.searchCompleted,
        terminationReason: verification.terminationReason,
        isProvablyOptimal: verification.isProvablyOptimal,
        proofLabelDe: sm.proofLabelDe,
        rawSpace: verification.rawSpace,
        paretoSpace: verification.paretoSpace,
        evaluatedCount: verification.evaluatedCount,
        prunedByBoundCount: verification.prunedByBoundCount,
        bnbNodesExpanded: sm.bnbNodesExpanded,
        openNodeCount: verification.openNodeCount,
        lowerBound: verification.lowerBound,
        upperBound: verification.upperBound,
        optimalityGapPct: verification.optimalityGapPct,
        elapsedMs: sm.elapsedMs,
        cumulativeDurationMs: sm.cumulativeDurationMs,
        resumeCount: verification.resumeCount,
        lastCheckpointAt: verification.lastCheckpointAt,
        lastResumedAt: verification.lastResumedAt,
      },
      metrics: {
        realDps: ev.realDps.totalDamage,
        maxDps: ev.maxDps.totalDamage,
        rawDamage: ev.realDps.rawDamage,
        elementDamage: ev.realDps.elementDamage,
        affinity: ev.realDps.affinity,
        comfortScore: ev.comfortScore,
        farmScore: ev.farmScore,
        statusValue: ev.statusValue,
        partbreakMultiplier: ev.partbreakMultiplier,
        inactiveSecretsCount: ev.inactiveSecrets.length,
        blockedSkillsCount: ev.blockedSkills.length,
        warningsCount: verification.warnings.length,
      },
      alternatives: results.slice(1).map((alt) => ({
        rank: alt.rank,
        armor: alt.armorIds,
        driftsmelts: alt.driftsmelts,
        realDps: alt.evaluation.realDps.totalDamage,
        maxDps: alt.evaluation.maxDps.totalDamage,
        diffRealPct: alt.diffRealPct,
      })),
      sources: spec.sources,
    };

    const checkpointMeta = results.checkpoint
      ? {
          buildId: spec.id,
          checksum: results.checkpoint.checksum,
          schemaVersion: results.checkpoint.schemaVersion,
          openNodeCount: results.checkpoint.openNodeCount,
          searchCompleted: results.checkpoint.searchCompleted,
          isProvablyOptimal: results.checkpoint.isProvablyOptimal,
          optimalityGapPct: results.checkpoint.optimalityGapPct,
          lowerBound: results.checkpoint.lowerBound,
          upperBound: results.checkpoint.upperBound,
          cumulativeDurationMs: results.checkpoint.cumulativeDurationMs,
          resumeCount: results.checkpoint.resumeCount,
          lastCheckpointAt: results.checkpoint.lastCheckpointAt,
          lastResumedAt: results.checkpoint.lastResumedAt,
          resumedThisPass: sm.resumedFromCheckpoint && !existingCp?.isProvablyOptimal,
          rejectedPreviousReason: sm.checkpointRejectedReason || (existingCp?.__corrupted ? 'JSON beschädigt' : null),
        }
      : null;

    parentPort.postMessage({ ok: true, id: spec.id, buildRecord, checkpointMeta });
  } catch (err) {
    parentPort.postMessage({ ok: false, id: job?.spec?.id, error: err?.stack || err?.message || String(err) });
  }
});
