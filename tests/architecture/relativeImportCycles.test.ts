import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import ts from "typescript";

describe("production relative import graph", () => {
  it("contains no cycles", () => {
    const files = productionSourceFiles();
    const graph = new Map(files.map((file) => [file, relativeDependencies(file, files)]));

    expect(findCycles(graph)).toEqual([]);
  });
});

function productionSourceFiles(): string[] {
  return ["electron", "src"]
    .flatMap((directory) => walk(path.join(process.cwd(), directory)))
    .filter((file) => /\.[cm]?tsx?$/u.test(file))
    .filter((file) => !/\.(?:test|spec)\.[cm]?tsx?$/u.test(file) && !file.endsWith(".d.ts"))
    .map((file) => path.resolve(file))
    .sort();
}

function walk(directory: string): string[] {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const target = path.join(directory, entry.name);
    return entry.isDirectory() ? walk(target) : [target];
  });
}

function relativeDependencies(file: string, files: readonly string[]): string[] {
  const source = ts.createSourceFile(
    file,
    fs.readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true
  );
  const available = new Set(files);
  const dependencies: string[] = [];
  source.forEachChild((node) => {
    if (!ts.isImportDeclaration(node) && !ts.isExportDeclaration(node)) return;
    const specifier = node.moduleSpecifier;
    if (!specifier || !ts.isStringLiteral(specifier) || !specifier.text.startsWith(".")) return;
    const dependency = resolveRelativeModule(file, specifier.text, available);
    if (dependency) dependencies.push(dependency);
  });
  return [...new Set(dependencies)].sort();
}

function resolveRelativeModule(file: string, specifier: string, files: ReadonlySet<string>): string | null {
  const base = path.resolve(path.dirname(file), specifier.replace(/\.[cm]?js$/u, ""));
  for (const candidate of [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    path.join(base, "index.ts"),
    path.join(base, "index.tsx")
  ]) {
    if (files.has(candidate)) return candidate;
  }
  return null;
}

function findCycles(graph: ReadonlyMap<string, readonly string[]>): string[][] {
  const visiting = new Set<string>();
  const visited = new Set<string>();
  const stack: string[] = [];
  const cycles: string[][] = [];

  const visit = (file: string) => {
    if (visited.has(file)) return;
    visiting.add(file);
    stack.push(file);
    for (const dependency of graph.get(file) ?? []) {
      if (visiting.has(dependency)) {
        const start = stack.indexOf(dependency);
        cycles.push([...stack.slice(start), dependency].map(relativeToWorkspace));
      } else {
        visit(dependency);
      }
    }
    stack.pop();
    visiting.delete(file);
    visited.add(file);
  };

  for (const file of graph.keys()) visit(file);
  return cycles;
}

function relativeToWorkspace(file: string): string {
  return path.relative(process.cwd(), file);
}
