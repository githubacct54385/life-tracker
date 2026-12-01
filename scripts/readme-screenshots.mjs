#!/usr/bin/env node
// Takes the README's screenshots (OPS-06): Home, Car and Health at phone and desktop width, from sample data only.
//
//   pnpm readme-screenshots              (needs E2E_ADMIN_DATABASE_URL, a local Postgres named lt_e2e, the same as the browser tests)
//   pnpm readme-screenshots --dry-run    (writes the images to web/test-results/readme-screenshots and uploads nothing)
//
// It migrates the throwaway database, serves the built app with `wrangler dev` behind a synthetic Cloudflare Access, opens the site once
// as the synthetic owner (which creates the person the data belongs to), fills the database with the staging sample data
// (api/src/db/stagingSeed.ts: made in code, plainly fake), waits until each page has really loaded, takes the images, and uploads them
// to the `readme-screenshots` release under fixed names, so the links in the README never change. GitHub Actions runs it
// (.github/workflows/readme-screenshots.yml). The repository is public, so only synthetic data may ever be on screen.

import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { README_MAX_HEIGHT, README_RELEASE_TAG, README_SCREENS, README_VIEWPORTS, readmeAssetName, waitForContent } from "./pr-screenshots-lib.mjs";
import { ACCESS_HEADER, startKeyServer, withSite } from "./screenshot-site-lib.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"], ...opts });
const dryRun = process.argv.includes("--dry-run");

function repoSlug() {
  const fromEnv = process.env.GITHUB_REPOSITORY || process.env.GH_REPO;
  if (fromEnv) return fromEnv;
  const match = /[:/]([^/:]+\/[^/]+?)(?:\.git)?$/.exec(run("git", ["remote", "get-url", "origin"]).trim());
  if (!match) throw new Error("Could not tell the repository from the origin remote. Set GH_REPO=owner/name.");
  return match[1];
}

async function main() {
  if (!process.env.E2E_ADMIN_DATABASE_URL) throw new Error("E2E_ADMIN_DATABASE_URL is not set (a local Postgres named lt_e2e).");
  const { chromium } = createRequire(path.join(root, "web/package.json"))("@playwright/test");
  const jose = createRequire(path.join(root, "web/package.json"))("jose");
  const outDir = mkdtempSync(path.join(tmpdir(), "readme-shots-"));

  console.log("Preparing the database...");
  run("node", ["web/e2e/support/prepareDatabase.mjs"]);
  console.log("Building the app...");
  run("pnpm", ["--filter", "web", "build"]);

  const keys = await startKeyServer(jose);
  const token = await keys.sign();
  const files = [];
  try {
    await withSite(root, 4283, async (baseUrl) => {
      // The first request by the owner creates their person row, which every sample row is attached to.
      const hello = await fetch(`${baseUrl}/api/odometer`, { headers: { [ACCESS_HEADER]: token } });
      if (!hello.ok) throw new Error(`The synthetic owner could not sign in (HTTP ${hello.status}).`);
      run("pnpm", ["--filter", "@life-tracker/api", "exec", "tsx", "../scripts/readme-seed.mjs"], { stdio: ["ignore", "inherit", "inherit"] });

      const browser = await chromium.launch(process.env.PR_SCREENSHOTS_CHROMIUM ? { executablePath: process.env.PR_SCREENSHOTS_CHROMIUM } : {});
      try {
        for (const screen of README_SCREENS) {
          for (const vp of README_VIEWPORTS) {
            const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, colorScheme: "light", reducedMotion: "reduce" });
            await context.setExtraHTTPHeaders({ [ACCESS_HEADER]: token });
            const page = await context.newPage();
            const response = await page.goto(baseUrl + screen.path, { waitUntil: "domcontentloaded" });
            if (!response || response.status() >= 400) throw new Error(`${screen.name} (${screen.path}) did not load (HTTP ${response?.status() ?? "none"}).`);
            const problems = await waitForContent(page);
            if (problems.length) throw new Error(`${screen.name} (${vp.key}) is not fully loaded: ${[...new Set(problems)].join("; ")}. Not taking a picture of a loading page.`);
            const file = readmeAssetName(screen.name, vp.key);
            // The "Local" build strip is for developers, not for the README. Then make the window as tall as the page (up to a limit), so the
            // phone's tab bar sits at the bottom of the picture where it really is, instead of in the middle of a long page.
            await page.addStyleTag({ content: '[aria-label="Environment"] { display: none !important; }' });
            const height = Math.min(Math.max(await page.evaluate(() => document.documentElement.scrollHeight), vp.height), README_MAX_HEIGHT);
            await page.setViewportSize({ width: vp.width, height });
            await waitForContent(page);
            await page.screenshot({ path: path.join(outDir, file) });
            files.push(file);
            await context.close();
          }
        }
      } finally {
        await browser.close();
      }
    });
  } finally {
    keys.close();
  }

  if (dryRun) {
    const keep = path.join(root, "web/test-results/readme-screenshots");
    mkdirSync(keep, { recursive: true });
    cpSync(outDir, keep, { recursive: true });
    console.log(`Dry run: ${files.length} images are in ${keep}. Nothing was uploaded.`);
  } else {
    const repo = repoSlug();
    try {
      run("gh", ["release", "view", README_RELEASE_TAG, "--repo", repo]);
    } catch {
      run("gh", ["release", "create", README_RELEASE_TAG, "--repo", repo, "--prerelease", "--latest=false", "--target", "main", "--title", "README screenshots", "--notes", "Images shown in the README. Rebuilt automatically when the app changes. Sample data only."]);
    }
    run("gh", ["release", "upload", README_RELEASE_TAG, "--repo", repo, "--clobber", ...files.map((f) => path.join(outDir, f))]);
    console.log(`Uploaded ${files.length} images to the ${README_RELEASE_TAG} release.`);
  }
  rmSync(outDir, { recursive: true, force: true });
}

main().catch((error) => {
  console.error(`readme-screenshots failed: ${error.message}`);
  process.exit(1);
});
