#!/usr/bin/env node
// Decides whether a pull request needs the app tests (OPS-15). It reads a file of changed paths, one per line, and prints
// `run=true` or `run=false` for the CI job to read. Only a change whose every file is on DOCS_ONLY skips the tests. Anything else,
// including a new path, a mix with code, or an empty or unreadable list, runs them.
import { readFileSync } from "node:fs";

/**
 * Documentation that no test, script or workflow reads. An exact list, never a pattern: a new document is not on it, so it runs the tests
 * until someone checks that nothing reads it. scripts/ci-needs-tests.test.mjs fails if anything starts to read one of these.
 */
export const DOCS_ONLY = [
  "ARCHITECTURE.md",
  "OBSERVABILITY.md",
  "SECURITY.md",
  "docs/backup-and-restore.md",
  "docs/cloudflare-access-setup.md",
  "docs/cloudflare-release-setup.md",
  "docs/multi-person-plan.md",
  "docs/setup.md",
  "docs/staging-setup.md",
  "docs/workers-limits.md",
];

/** True unless there is at least one changed path and every one is on the documentation list. */
export function needsAppTests(paths) {
  const changed = paths.map((p) => p.trim()).filter(Boolean);
  if (changed.length === 0) return true;
  return !changed.every((p) => DOCS_ONLY.includes(p));
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const file = process.argv[2];
  let paths = [];
  try {
    paths = readFileSync(file, "utf8").split("\n");
  } catch {
    // The list could not be read: run everything.
  }
  const run = needsAppTests(paths);
  console.log(`run=${run}`);
  console.error(run ? "The app tests run for this change." : `Only documentation that no test reads changed (${paths.filter(Boolean).length} file(s)), so the app tests are skipped.`);
}
