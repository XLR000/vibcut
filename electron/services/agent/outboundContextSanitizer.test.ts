import { describe, expect, it } from "vitest";
import { sanitizeOutboundContext } from "./outboundContextSanitizer";

describe("sanitizeOutboundContext", () => {
  it("rebuilds only allowed fields after removing paths and credentials from every text field", () => {
    const values = sensitiveValues();
    const sanitized = sanitizeOutboundContext({
      instruction: `剪紧 ${values.posixPath} ${values.fileUrl} ${values.assignment}`,
      skillRules: `规则 ${values.windowsPath} ${values.uncPath} ${values.authorization}`,
      transcript: [{
        startMs: 1_000,
        endMs: 2_000,
        text: `字幕 ${values.linuxPath} ${values.bearer} ${values.commonCredential}`,
        ignored: values.posixPath
      }]
    } as unknown as Parameters<typeof sanitizeOutboundContext>[0], [values.vaultCredential]);

    expect(sanitized).toEqual({
      instruction: "剪紧 [redacted] [redacted] [redacted]",
      skillRules: "规则 [redacted] [redacted] [redacted]",
      transcript: [{
        startMs: 1_000,
        endMs: 2_000,
        text: "字幕 [redacted] [redacted] [redacted]"
      }]
    });
    for (const value of Object.values(values)) {
      expect(JSON.stringify(sanitized)).not.toContain(value);
    }
  });

  it("fails closed on malformed text with a stable serialized error", () => {
    const privateValue = sensitiveValues().vaultCredential;
    const error = (() => {
      try {
        sanitizeOutboundContext({
          instruction: `bad\ud800${privateValue}`,
          skillRules: "",
          transcript: []
        }, [privateValue]);
      } catch (reason) {
        return reason;
      }
      throw new Error("Expected sanitization to fail");
    })();

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toBe("模型分析上下文无法安全清洗");
    expect(JSON.stringify(error)).not.toContain(privateValue);
  });
});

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
