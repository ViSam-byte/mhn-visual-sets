import fs from 'node:fs';
import { evaluateBuild } from '../js/engine.js';
import { optimizeBuilds } from '../js/optimizer.js';

const catalog = JSON.parse(fs.readFileSync('data/mhn-catalog.json', 'utf8'));
const oldBuilds = JSON.parse(fs.readFileSync('data/meta-builds.json', 'utf8'));

console.log(`=== AUDITING ALL ${oldBuilds.length} EXISTING BUILDS ===\n`);

let inactiveCount = 0;
let warningCount = 0;
const t0 = performance.now();

for (const b of oldBuilds) {
  const ev = evaluateBuild(catalog, {
    weaponId: b.weapon,
    armorIds: b.armor,
    weaponGrade: 10,
    armorGrade: 8,
  });

  const optMode = b.playstyle === 'FARM' ? 'FARM' : 'REAL_DPS';
  const opt = optimizeBuilds(catalog, {
    weaponId: b.weapon,
    mode: optMode,
    weaponGrade: 10,
    armorGrade: 8,
    autoDriftsmelt: false,
  })[0];

  const ratio = Math.round((ev.realDps.totalDamage / opt.evaluation.realDps.totalDamage) * 1000) / 10;
  const issues = [];
  if (ev.inactiveSecrets.length) {
    inactiveCount++;
    issues.push('INAKTIVES GEHEIMNIS: ' + ev.inactiveSecrets.map(x => `${x.skillId} braucht ${x.requiresSkillId} 5 (hat ${x.actualLevel})`).join('; '));
  }
  if (ev.realDps.warnings.length) {
    warningCount++;
    issues.push(...ev.realDps.warnings);
  }
  if (ratio < 88) {
    issues.push(`Unter Optimizer (${ratio}% von Real-DPS Optimum ${opt.evaluation.realDps.totalDamage} vs ${ev.realDps.totalDamage})`);
  }

  console.log(
    `${b.id.padEnd(28)} | Real:${String(ev.realDps.totalDamage).padStart(5)} | Max:${String(ev.maxDps.totalDamage).padStart(5)} | OptRatio:${String(ratio).padStart(5)}% | ${issues.length ? '⚠ ' + issues.join(' | ') : '✓ OK'}`
  );
}

const elapsed = Math.round(performance.now() - t0);
console.log(`\nAudit finished in ${elapsed} ms (${Math.round(elapsed / oldBuilds.length)} ms/build full-catalog optimization!)`);
console.log(`Builds with inactive Secret skills: ${inactiveCount} / ${oldBuilds.length}`);
console.log(`Builds with mechanical warnings:    ${warningCount} / ${oldBuilds.length}`);
