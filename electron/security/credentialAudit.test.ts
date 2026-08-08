import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { auditCredentialFiles } from "./credentialAudit";

let root: string;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "vibcut-credential-audit-"));
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

describe("auditCredentialFiles", () => {
  it("reports credential locations without returning the secret value", () => {
    fs.writeFileSync(path.join(root, "project.json"), JSON.stringify({
      provider: { apiKey: "sk-proj_1234567890abcdefghijklmnop" }
    }, null, 2));
    fs.writeFileSync(path.join(root, "notes.txt"), "token = ghp_abcdefghijklmnopqrstuvwxyz123456\n");

    const findings = auditCredentialFiles(root);

    expect(findings).toEqual([
      { relativePath: "notes.txt", line: 1, kind: "GitHub token" },
      { relativePath: "project.json", line: 3, kind: "OpenAI-style key" }
    ]);
    expect(JSON.stringify(findings)).not.toContain("abcdefghijklmnopqrstuvwxyz123456");
  });

  it("allows placeholders and skips dependencies, binaries and symbolic links", () => {
    fs.writeFileSync(path.join(root, ".env.example"), "OPENAI_API_KEY=your-api-key\nTOKEN=${TOKEN}\n");
    fs.writeFileSync(path.join(root, "video.mp4"), Buffer.from([0, 1, 2, 3]));
    fs.mkdirSync(path.join(root, "node_modules"));
    fs.writeFileSync(path.join(root, "node_modules", "secret.txt"), "token=ghp_abcdefghijklmnopqrstuvwxyz123456");
    const outside = path.join(os.tmpdir(), `vibcut-outside-${Date.now()}.txt`);
    fs.writeFileSync(outside, "apiKey=sk-proj_1234567890abcdefghijklmnop");
    fs.symlinkSync(outside, path.join(root, "outside.txt"));

    expect(auditCredentialFiles(root)).toEqual([]);
    fs.rmSync(outside, { force: true });
  });

  it("detects common provider tokens and authorization credentials", () => {
    const samples = [
      ["slack.env", "SLACK_TOKEN=xoxb-123456789012-123456789012-abcdefghijklmnopqrstuv", "Slack token"],
      ["npm.env", "NPM_TOKEN=npm_abcdefghijklmnopqrstuvwxyz123456", "npm token"],
      ["stripe.env", "STRIPE_KEY=sk_live_abcdefghijklmnopqrstuvwxyz", "Stripe live key"],
      ["huggingface.env", "HF_TOKEN=hf_abcdefghijklmnopqrstuvwxyz123456", "Hugging Face token"],
      ["authorization.txt", "Authorization: Bearer abcdefghijklmnopqrstuvwxyz.1234567890", "Bearer token"],
      ["session.txt", "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abcdefghijklmnopqrstuvwxyz", "JWT"],
      ["custom.env", "client_secret = \"a long custom provider credential\"", "Assigned credential"]
    ] as const;
    for (const [fileName, value] of samples) fs.writeFileSync(path.join(root, fileName), `${value}\n`);

    expect(auditCredentialFiles(root)).toEqual(samples
      .map(([fileName, , kind]) => ({ relativePath: fileName, line: 1, kind }))
      .sort((left, right) => left.relativePath.localeCompare(right.relativePath)));
  });

  it("continues scanning assignments after a placeholder on the same line", () => {
    fs.writeFileSync(
      path.join(root, "compact.json"),
      '{"apiKey":"your-api-key","token":"this-is-a-real-custom-token-123456"}\n'
    );

    expect(auditCredentialFiles(root)).toEqual([
      { relativePath: "compact.json", line: 1, kind: "Assigned credential" }
    ]);
  });

  it("scans test source files outside the credential audit fixture", () => {
    fs.writeFileSync(path.join(root, "provider.spec.ts"), "const token = 'a-real-provider-token-123456789';\n");

    expect(auditCredentialFiles(root)).toEqual([
      { relativePath: "provider.spec.ts", line: 1, kind: "Assigned credential" }
    ]);
  });
});
