#!/usr/bin/env node
/**
 * Wrapper entrypoint for MHN Visual Sets build verification.
 * Delegates directly to the Phase-5 persistent, resumable multi-worker orchestrator (`scripts/resume_builds.mjs`).
 *
 * Examples:
 *   node scripts/generate_verified_builds.mjs                  # Resume existing checkpoints or initialize missing ones
 *   node scripts/generate_verified_builds.mjs --fresh          # Rebuild all 124 checkpoints from scratch
 *   node scripts/generate_verified_builds.mjs --budget-scale=2 # Run a deeper continuation pass
 */
import './resume_builds.mjs';
