import fs from "node:fs";
import path from "node:path";
import type { Page } from "@playwright/test";

export function findPlaintextFiles(root: string, value: string): string[] {
  const matches: string[] = [];
  visit(root, root, Buffer.from(value), matches);
  return matches;
}

export async function rendererContains(page: Page, value: string): Promise<boolean> {
  return page.evaluate((candidate) => {
    const documentValues = [
      document.documentElement.textContent ?? "",
      document.documentElement.outerHTML,
      ...Array.from(document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(
        "input, textarea, select"
      )).map((element) => element.value)
    ];
    return documentValues.some((documentValue) => documentValue.includes(candidate));
  }, value);
}

export async function collectProviderLayoutIssues(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const issues: string[] = [];
    const root = document.querySelector<HTMLElement>(".provider-setup");
    if (!root) return ["provider setup missing"];
    if (document.documentElement.scrollWidth > document.documentElement.clientWidth + 1) {
      issues.push("document horizontal overflow");
    }
    const rootRect = root.getBoundingClientRect();
    for (const element of root.querySelectorAll<HTMLElement>("input, select, button, fieldset")) {
      const rect = element.getBoundingClientRect();
      if (rect.left < rootRect.left - 1 || rect.right > rootRect.right + 1) {
        issues.push(`${element.tagName.toLowerCase()} outside provider panel`);
      }
      if (element.scrollWidth > element.clientWidth + 1 && element.tagName !== "INPUT") {
        issues.push(`${element.tagName.toLowerCase()} content clipped`);
      }
    }
    return [...new Set(issues)];
  });
}

function visit(root: string, current: string, needle: Buffer, matches: string[]): void {
  for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) continue;
    const entryPath = path.join(current, entry.name);
    if (entry.isDirectory()) {
      visit(root, entryPath, needle, matches);
      continue;
    }
    if (!entry.isFile()) continue;
    if (fs.readFileSync(entryPath).indexOf(needle) >= 0) {
      matches.push(path.relative(root, entryPath));
    }
  }
}
