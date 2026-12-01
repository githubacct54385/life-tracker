import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { PERSON_TABLES } from "./personTables.js";

const src = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

describe("what the Admin can read (SET-08)", () => {
  it("[AC-SET-08.7] the code the Admin uses never names a table that holds a person's data, so it cannot read one", () => {
    for (const file of ["repositories/userRepository.ts", "repositories/inviteRepository.ts", "repositories/auditRepository.ts", "services/adminService.ts", "handlers/adminHandler.ts"]) {
      const source = readFileSync(path.join(src, file), "utf8");
      for (const table of PERSON_TABLES) expect(source, `${file} mentions ${table}`).not.toMatch(new RegExp(`\\b${table}\\b`));
    }
  });
});
