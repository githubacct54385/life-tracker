import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import { DOCS_ONLY, needsAppTests } from "./ci-needs-tests.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

describe("which changes need the app tests (OPS-15)", () => {
  it("[AC-OPS-15.1] a change to only listed documentation skips the tests, however many files", () => {
    expect(needsAppTests(["ARCHITECTURE.md"])).toBe(false);
    expect(needsAppTests(["docs/setup.md", "docs/staging-setup.md", "SECURITY.md"])).toBe(false);
  });

  it("[AC-OPS-15.2] any other change runs the tests: code, tests, dependencies, CI, build files, a mix, and paths that are new or unknown", () => {
    for (const file of ["web/src/App.tsx", "api/src/app.ts", "pnpm-lock.yaml", "package.json", ".github/workflows/ci.yml", "lighthouse.config.json", "db/migrations/0021_x.sql", "scripts/check-hygiene.sh", "docs/brand-new-document.md", "docs/ac-ids.txt", "README.md", "DECISIONS.md", "docs/privacy.md", "docs/manual-checks.md", "docs/what-the-browser-tests-check.md"]) {
      expect(needsAppTests([file]), file).toBe(true);
    }
    expect(needsAppTests(["docs/setup.md", "web/src/App.tsx"])).toBe(true); // documentation with code
    expect(needsAppTests(["docs/setup.md", "docs/new-name.md"])).toBe(true); // a rename to a path that is not listed
  });

  it("[AC-OPS-15.5] an empty list of changed files runs the tests, and so does a file that cannot be read", () => {
    expect(needsAppTests([])).toBe(true);
    expect(needsAppTests(["", "  "])).toBe(true);
    expect(execFileSync("node", [path.join(root, "scripts/ci-needs-tests.mjs"), path.join(root, "does-not-exist.txt")], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim()).toBe("run=true");
  });

  it("[AC-OPS-15.1] prints run=false for a list of only documentation, for the CI job to read", () => {
    const file = path.join(root, "node_modules", ".ci-needs-tests-sample.txt");
    execFileSync("node", ["-e", `require("node:fs").writeFileSync(${JSON.stringify(file)}, "docs/setup.md\\nSECURITY.md\\n")`]);
    expect(execFileSync("node", [path.join(root, "scripts/ci-needs-tests.mjs"), file], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim()).toBe("run=false");
  });
});

describe("the documentation list stays true (OPS-15)", () => {
  const tracked = execFileSync("git", ["ls-files"], { cwd: root, encoding: "utf8" }).split("\n").filter(Boolean);
  const code = tracked.filter((f) => /\.(ts|tsx|mjs|cjs|js|sh|yml|yaml|json)$/.test(f) && !f.endsWith("ci-needs-tests.mjs") && !f.endsWith("ci-needs-tests.test.mjs") && f !== "pnpm-lock.yaml");

  it("[AC-OPS-15.3] every listed file exists", () => {
    for (const file of DOCS_ONLY) expect(tracked, file).toContain(file);
  });

  it("[AC-OPS-15.3] no test, script or workflow reads a listed file (a comment that only mentions it is fine)", () => {
    const reads = /readFile|\?raw|existsSync|statSync|createReadStream|join\(|resolve\(|\bcat\b|\bgrep\b|\bsed\b|\bawk\b|import\(/;
    const problems = [];
    for (const source of code) {
      for (const [index, line] of readFileSync(path.join(root, source), "utf8").split("\n").entries()) {
        if (!reads.test(line) || /^\s*(\/\/|#|\*)/.test(line)) continue;
        for (const doc of DOCS_ONLY) if (line.includes(doc) || line.includes(path.basename(doc))) problems.push(`${source}:${index + 1} reads ${doc}`);
      }
    }
    expect(problems).toEqual([]);
  });
});

describe("the CI job uses it (OPS-15)", () => {
  const ci = parse(readFileSync(path.join(root, ".github/workflows/ci.yml"), "utf8"));
  const steps = ci.jobs.checks.steps;
  const gate = steps.find((s) => s.id === "gate");
  const heavy = (re) => steps.filter((s) => re.test(s.run ?? s.name ?? ""));

  it("[AC-OPS-15.1][AC-OPS-15.4] a gate step decides, and it only looks at pull requests: a push to main or the weekly run always runs everything", () => {
    expect(gate, "gate step").toBeDefined();
    expect(gate.run).toContain("ci-needs-tests.mjs");
    expect(gate.run).toMatch(/PR_NUMBER/);
    expect(gate.run).toMatch(/run=true/); // when there is no pull request number, or the list cannot be read
  });

  it("[AC-OPS-15.1] the unit, integration, build, browser, Lighthouse and coverage steps wait for the gate, and lint, type check and the checks that gate merging do not", () => {
    for (const name of [/coverage:unit/, /coverage:int/, /pnpm build/, /test:e2e/, /playwright install chromium/, /lighthouse\.mjs/, /coverage-summary\.mjs/]) {
      for (const step of heavy(name)) expect(step.if, step.name).toContain("steps.gate.outputs.run == 'true'");
    }
    for (const name of [/pnpm lint/, /pnpm typecheck/, /pnpm install/]) for (const step of heavy(name)) expect(step.if ?? "", step.name).not.toContain("steps.gate");
    expect(ci.jobs.hygiene.steps.every((s) => !(s.if ?? "").includes("gate"))).toBe(true);
  });
});
