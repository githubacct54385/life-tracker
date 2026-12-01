import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "yaml";
import { describe, expect, it } from "vitest";
import { README_MAX_HEIGHT, README_RELEASE_TAG, README_SCREENS, README_VIEWPORTS, readmeAssetName, readmeAssetUrl } from "./pr-screenshots-lib.mjs";

// OPS-06: the README's screenshots are taken from sample data by a workflow and kept as release assets. These check the names, the
// workflow's text and the script's safety rules. That the images really come out is proven by looking at them (docs/manual-checks.md).
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (file) => readFileSync(path.join(root, file), "utf8");

describe("README screenshot names", () => {
  it("[AC-OPS-06.2] shows Home, Car and Health at phone and desktop width only, under names that never change", () => {
    expect(README_SCREENS.map((s) => s.name)).toEqual(["Home", "Car", "Health"]);
    expect(README_VIEWPORTS.map((v) => v.key)).toEqual(["mobile", "desktop"]);
    expect(readmeAssetName("Home", "mobile")).toBe("readme-home-mobile.png");
    expect(readmeAssetUrl("owner/repo", "readme-car-desktop.png")).toBe(`https://github.com/owner/repo/releases/download/${README_RELEASE_TAG}/readme-car-desktop.png`);
    expect(README_MAX_HEIGHT).toBeGreaterThan(800);
  });

  it("[AC-OPS-06.2] the Car picture is the Maintenance page, because the Car landing page is only a menu with no data on it", () => {
    expect(README_SCREENS.find((s) => s.name === "Car").path).toBe("/car/maintenance");
  });
});

describe("readme-screenshots workflow", () => {
  const workflow = parse(read(".github/workflows/readme-screenshots.yml"));
  const job = workflow.jobs.screenshots;
  const text = read(".github/workflows/readme-screenshots.yml");

  it("[AC-OPS-06.2] runs when the app changes on main, and by hand, and never for a pull request", () => {
    expect(workflow.on.push.branches).toEqual(["main"]);
    expect(workflow.on).toHaveProperty("workflow_dispatch");
    expect(workflow.on).not.toHaveProperty("pull_request");
    expect(workflow.on.push.paths).toEqual(expect.arrayContaining(["web/src/**", "shared/src/**"]));
  });

  it("[AC-OPS-06.2] uses only the built-in token with write access to the release, and no secret", () => {
    expect(workflow.permissions).toEqual({ contents: "write" });
    expect(text).not.toMatch(/secrets\./);
    expect(job.env.GH_TOKEN).toBe("${{ github.token }}");
  });

  it("[AC-OPS-06.2] runs against a throwaway Postgres named for the browser tests, installs the browser, and runs the script", () => {
    expect(job.services.postgres.env.POSTGRES_DB).toBe("lt_e2e");
    expect(job.env.E2E_ADMIN_DATABASE_URL).toContain("127.0.0.1");
    const run = job.steps.map((s) => s.run ?? "").join("\n");
    expect(run).toContain("playwright install chromium");
    expect(run).toContain("pnpm readme-screenshots");
  });

  it("[AC-OPS-06.2] one run at a time, the newest replacing an older one", () => {
    expect(workflow.concurrency["cancel-in-progress"]).toBe(true);
  });
});

describe("readme-screenshots script", () => {
  const script = read("scripts/readme-screenshots.mjs");
  const seed = read("scripts/readme-seed.mjs");

  it("[AC-OPS-06.7] never takes a picture of a loading page, and fails instead", () => {
    expect(script).toContain("waitForContent");
    expect(script).toContain("Not taking a picture of a loading page");
  });

  it("[AC-OPS-06.7] seeds only a throwaway local database named for the browser tests, never a real one", () => {
    expect(seed).toContain('["127.0.0.1", "localhost"');
    expect(seed).toMatch(/\/e2e\/i\.test\(database\)/);
    expect(script).toContain("E2E_ADMIN_DATABASE_URL");
    expect(script).not.toMatch(/DATABASE_URL\s*=\s*["'`]postgres/);
  });

  it("[AC-OPS-06.2] never uses GraphQL, and uploads under fixed names so the README links never change", () => {
    expect(script).not.toMatch(/"repo", "view"/);
    expect(script).toContain('"--clobber"');
    expect(script).toContain("README_RELEASE_TAG");
  });
});
