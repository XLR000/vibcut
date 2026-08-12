import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("Skill script runner module boundaries", () => {
  it("keeps the public runner orchestration within 300 lines", () => {
    const source = fs.readFileSync(
      path.join(process.cwd(), "electron/services/skills/skillScriptRunner.ts"),
      "utf8"
    );

    expect(source.split(/\r?\n/u).length).toBeLessThanOrEqual(300);
  });
});
