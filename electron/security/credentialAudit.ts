import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

export interface CredentialFinding {
  relativePath: string;
  line: number;
  kind: string;
}

const IGNORED_DIRECTORIES = new Set([
  ".git", ".vibcut-dev-data", "coverage", "dist", "dist-electron",
  "node_modules", "out", "release"
]);
const TEXT_EXTENSIONS = new Set([
  "", ".cjs", ".css", ".env", ".html", ".js", ".json", ".md", ".mjs",
  ".sql", ".toml", ".ts", ".tsx", ".txt", ".yaml", ".yml"
]);
const MAX_TEXT_FILE_BYTES = 1_000_000;
const AUDIT_FIXTURE_PATH = "electron/security/credentialAudit.test.ts";
const CREDENTIAL_PATTERNS: Array<{ kind: string; pattern: RegExp }> = [
  { kind: "Anthropic key", pattern: /\bsk-ant-[A-Za-z0-9_-]{20,}\b/ },
  { kind: "OpenAI-style key", pattern: /\bsk-(?:proj[_-])?[A-Za-z0-9_-]{20,}\b/ },
  { kind: "GitHub token", pattern: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/ },
  { kind: "Google API key", pattern: /\bAIza[A-Za-z0-9_-]{30,}\b/ },
  { kind: "AWS access key", pattern: /\bAKIA[0-9A-Z]{16}\b/ },
  { kind: "Slack token", pattern: /\bxox[baprs]-[A-Za-z0-9-]{20,}\b/ },
  { kind: "npm token", pattern: /\bnpm_[A-Za-z0-9]{20,}\b/ },
  { kind: "Stripe live key", pattern: /\b(?:sk|rk)_live_[A-Za-z0-9]{16,}\b/ },
  { kind: "Hugging Face token", pattern: /\bhf_[A-Za-z0-9]{20,}\b/ },
  { kind: "Bearer token", pattern: /\bBearer\s+[A-Za-z0-9._~+\/-]{20,}/i },
  { kind: "JWT", pattern: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/ }
];
const ASSIGNMENT_PATTERN = /(?:api[_-]?key|access[_-]?token|auth[_-]?token|token|client[_-]?secret|secret|password)["']?\s*[:=]\s*(?:"([^"]+)"|'([^']+)'|([^\s,;}]+))/gi;

export function auditCredentialFiles(rootPath: string): CredentialFinding[] {
  const root = path.resolve(rootPath);
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    throw new Error("凭证审计目录不存在");
  }
  const findings: CredentialFinding[] = [];
  for (const filePath of listTextFiles(root)) {
    const relativePath = path.relative(root, filePath).split(path.sep).join("/");
    const lines = fs.readFileSync(filePath, "utf8").split(/\r?\n/);
    lines.forEach((lineText, index) => {
      const known = CREDENTIAL_PATTERNS.find(({ pattern }) => pattern.test(lineText));
      if (known) {
        findings.push({ relativePath, line: index + 1, kind: known.kind });
        return;
      }
      const hasAssignedCredential = Array.from(lineText.matchAll(ASSIGNMENT_PATTERN)).some((assignment) => {
        const assigned = assignment.slice(1).find((value) => value !== undefined);
        return assigned !== undefined && !isPlaceholder(assigned);
      });
      if (hasAssignedCredential) {
        findings.push({ relativePath, line: index + 1, kind: "Assigned credential" });
      }
    });
  }
  return findings.sort((left, right) =>
    left.relativePath.localeCompare(right.relativePath) || left.line - right.line
  );
}

function listTextFiles(root: string): string[] {
  const files: string[] = [];
  const visit = (directory: string): void => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue;
      const entryPath = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (!IGNORED_DIRECTORIES.has(entry.name)) visit(entryPath);
        continue;
      }
      if (!entry.isFile()) continue;
      const relativePath = path.relative(root, entryPath).split(path.sep).join("/");
      if (relativePath === AUDIT_FIXTURE_PATH) continue;
      const stats = fs.statSync(entryPath);
      if (stats.size > MAX_TEXT_FILE_BYTES || !isTextFile(entry.name)) continue;
      files.push(entryPath);
    }
  };
  visit(root);
  return files.sort();
}

function isTextFile(fileName: string): boolean {
  if (fileName.startsWith(".env")) return true;
  return TEXT_EXTENSIONS.has(path.extname(fileName).toLowerCase());
}

function isPlaceholder(value: string): boolean {
  const normalized = value.replace(/^['"]|['"]$/g, "").toLowerCase();
  return normalized.length < 12 || normalized.includes("${") || normalized.includes("<")
    || /^(?:your|example|sample|placeholder|replace|changeme|not-configured|none|null)/.test(normalized);
}

function main(): void {
  const root = path.resolve(process.argv[2] ?? ".");
  const findings = auditCredentialFiles(root);
  if (findings.length === 0) {
    console.log(`PASS 未发现明文 API Key / Token：${root}`);
    return;
  }
  findings.forEach((finding) => console.error(`FAIL ${finding.relativePath}:${finding.line} ${finding.kind}`));
  process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) main();
