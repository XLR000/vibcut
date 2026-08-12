import { describe, expect, it } from "vitest";
import { sanitizeOutboundContext } from "./outboundContextSanitizer";

describe("sanitizeOutboundContext", () => {
  it("rebuilds only allowed fields after fully removing credentials from every text field", () => {
    const values = sensitiveValues();
    const sanitized = sanitizeOutboundContext({
      instruction: `剪紧 ${values.vaultCredential}`,
      skillRules: `规则 ${values.vaultCredential}`,
      transcript: [{
        startMs: 1_000,
        endMs: 2_000,
        text: `字幕 ${values.vaultCredential}`,
        ignored: values.vaultCredential
      }],
      localCandidates: []
    } as unknown as Parameters<typeof sanitizeOutboundContext>[0], [values.vaultCredential]);

    expect(sanitized).toEqual({
      instruction: "剪紧 [redacted]",
      skillRules: "规则 [redacted]",
      transcript: [{
        startMs: 1_000,
        endMs: 2_000,
        text: "字幕 [redacted]"
      }],
      localCandidates: []
    });
    for (const value of credentialValues(values)) {
      expect(JSON.stringify(sanitized)).not.toContain(value);
    }
  });

  it.each([
    ["Authorization", ["Authorization", ": Bearer unknown credential value"].join("")],
    ["Bearer", ["Bear", "er unknown credential value"].join("")],
    ["credential assignment", ["api", "_key=unknown credential value"].join("")],
    ["common credential", ["sk", "unknownCredentialValue"].join("-")]
  ])("fails closed on an unknown %s start marker", (_label, credentialMarker) => {
    const error = captureError(() => sanitizeOutboundContext({
      instruction: `剪紧 ${credentialMarker}`,
      skillRules: "保留事实",
      transcript: [],
      localCandidates: []
    }));

    expect(error.message).toBe("模型分析上下文无法安全清洗");
    expectErrorSurfaceNotToContain(error, [credentialMarker]);
  });

  it.each([
    ["Unix user path", "/Users/reviewer/Secret Project/视频.mov"],
    ["Linux home path", "/home/reviewer/Secret Project/视频.mov"],
    ["Unix system path", "/usr/local/bin/private tool"],
    ["macOS library path", "/Library/Application Support/private.mov"],
    ["custom root path", "/custom-root/private file.mov"],
    ["Windows drive path", "C:\\Users\\reviewer\\Secret Project\\视频.mov"],
    ["Windows UNC path", "\\\\review server\\Secret Project\\视频.mov"],
    ["file URL", "file:///Users/reviewer/Secret Project/视频.mov"]
  ])("fails closed on an unquoted %s start marker", (_label, unsafePath) => {
    const credential = sensitiveValues().vaultCredential;
    const instruction = _label === "Unix system path"
      ? `${unsafePath} ${credential}`
      : `剪紧 ${unsafePath} ${credential}`;
    const error = captureError(() => sanitizeOutboundContext({
      instruction,
      skillRules: "保留事实",
      transcript: [{ startMs: 1_000, endMs: 2_000, text: "第一句" }],
      localCandidates: []
    }, [credential]));

    expect(error.message).toBe("模型分析上下文无法安全清洗");
    expectErrorSurfaceNotToContain(error, [unsafePath, credential]);
  });

  it("preserves legal URLs, prose slashes, educational bearer text, and JSON slash escapes", () => {
    const input = {
      instruction: "参考 https://example.com/video/path?next=/Users/public 和抖音/小红书",
      skillRules: String.raw`JSON {"url":"https:\/\/example.com\/v1"}`,
      transcript: [{ startMs: 1_000, endMs: 2_000, text: "保留 A/B test 和 Bearer authentication" }],
      localCandidates: []
    };

    expect(sanitizeOutboundContext(input)).toEqual(input);
  });

  it.each([
    ["文件在/Users/alice/Secret Project/video.mov", "/Users/alice/Secret Project/video.mov"],
    ["路径是/usr/local/private tool", "/usr/local/private tool"],
    ["请看/custom-root/private file.mov", "/custom-root/private file.mov"],
    ["路径:/srv/private file.mov", "/srv/private file.mov"]
  ])("fails closed on a POSIX path adjacent to Chinese text: %s", (instruction, unsafePath) => {
    const error = captureError(() => sanitizeOutboundContext({
      instruction,
      skillRules: "保留事实",
      transcript: [],
      localCandidates: []
    }));

    expect(error.message).toBe("模型分析上下文无法安全清洗");
    expectErrorSurfaceNotToContain(error, [unsafePath]);
  });

  it("fails closed on malformed text with a stable serialized error", () => {
    const privateValue = sensitiveValues().vaultCredential;
    const error = (() => {
      try {
        sanitizeOutboundContext({
          instruction: `bad\ud800${privateValue}`,
          skillRules: "",
          transcript: [],
          localCandidates: []
        }, [privateValue]);
      } catch (reason) {
        return reason;
      }
      throw new Error("Expected sanitization to fail");
    })();

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe("模型分析上下文无法安全清洗");
    expectErrorSurfaceNotToContain(error as Error, [privateValue]);
  });
});

function captureError(operation: () => unknown): Error {
  try {
    operation();
  } catch (reason) {
    if (reason instanceof Error) return reason;
    throw new Error("Expected an Error instance");
  }
  throw new Error("Expected operation to fail");
}

function expectErrorSurfaceNotToContain(error: Error, values: readonly string[]): void {
  const surface = Object.getOwnPropertyNames(error).map((name) => String(
    (error as unknown as Record<string, unknown>)[name]
  ));
  expect(surface).toContain(error.message);
  expect(surface).toContain(error.stack ?? "");
  for (const value of values) {
    expect(error.message).not.toContain(value);
    expect(error.stack ?? "").not.toContain(value);
    expect(surface.join("\n")).not.toContain(value);
  }
}

function credentialValues(values: ReturnType<typeof sensitiveValues>): string[] {
  return [values.vaultCredential];
}

function sensitiveValues() {
  const vaultCredential = ["vault", "credential", "review", "sentinel"].join("-");
  const commonCredential = ["sk", "demo"].join("-");
  return {
    posixPath: '"/Users/reviewer/Secret Project/video.mov"',
    linuxPath: "/workspace/private/transcript.txt",
    fileUrl: "file:///Users/reviewer/secret.txt",
    windowsPath: "C:\\Users\\reviewer\\secret.txt",
    uncPath: "\\\\server\\private\\secret.txt",
    assignment: ["api", "_key=", commonCredential].join(""),
    authorization: ["Authorization: ", "Bearer ", vaultCredential].join(""),
    bearer: ["Bearer ", vaultCredential].join(""),
    commonCredential,
    vaultCredential
  };
}
