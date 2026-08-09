import { describe, expect, it, vi } from "vitest";
import { createProviderAdapters } from "./providerAdapters";

describe("createProviderAdapters", () => {
  it("constructs exactly one adapter for every supported provider type", () => {
    const adapters = createProviderAdapters({
      resolveCredential: vi.fn(async () => null)
    });

    expect(adapters.map((adapter) => adapter.providerType)).toEqual([
      "Codex",
      "ClaudeCode",
      "ThirdPartyAPI"
    ]);
  });
});
