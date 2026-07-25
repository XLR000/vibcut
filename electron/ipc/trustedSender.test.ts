import { describe, expect, it } from "vitest";
import { isTrustedRendererUrl } from "./trustedSender";

describe("isTrustedRendererUrl", () => {
  it("allows the configured development renderer and packaged index", () => {
    expect(isTrustedRendererUrl("http://127.0.0.1:5173/")).toBe(true);
    const packagedPath = "/Applications/VibCut.app/Contents/Resources/dist/index.html";
    expect(isTrustedRendererUrl(`file://${packagedPath}`, packagedPath)).toBe(true);
  });

  it("rejects external pages and unrelated local files", () => {
    expect(isTrustedRendererUrl("https://example.com/")).toBe(false);
    expect(isTrustedRendererUrl("http://127.0.0.1:5173/evil.html")).toBe(false);
    expect(isTrustedRendererUrl("http://127.0.0.1:5173/src/main.tsx")).toBe(false);
    expect(isTrustedRendererUrl("http://127.0.0.1:5173/?x=1")).toBe(false);
    expect(isTrustedRendererUrl("file:///tmp/untrusted.html")).toBe(false);
    expect(
      isTrustedRendererUrl(
        "file:///tmp/dist/index.html",
        "/Applications/VibCut.app/Contents/Resources/dist/index.html"
      )
    ).toBe(false);
    expect(isTrustedRendererUrl("not-a-url")).toBe(false);
  });
});
