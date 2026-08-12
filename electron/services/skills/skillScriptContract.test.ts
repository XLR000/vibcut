import { describe, expect, it } from "vitest";
import {
  parseSkillScriptOutput,
  serializeSkillScriptInput,
  type SkillScriptInputV1
} from "./skillScriptContract";

describe("Skill script contract", () => {
  it("serializes the versioned input as one JSON document", () => {
    const input: SkillScriptInputV1 = {
      schemaVersion: 1,
      invocationId: "invocation-1",
      instruction: "压缩停顿",
      media: { fileName: "speech.mp4", workingCopyPath: "/tmp/speech.mp4" },
      transcript: {
        language: "zh",
        segments: [{ startMs: 0, endMs: 800, text: "今天我们来聊剪辑" }]
      },
      outputDirectory: null
    };

    expect(serializeSkillScriptInput(input)).toBe(JSON.stringify(input));
  });

  it("parses valid version one output", () => {
    expect(parseSkillScriptOutput('{"schemaVersion":1,"analysisContext":"压缩停顿"}'))
      .toEqual({ schemaVersion: 1, analysisContext: "压缩停顿" });
  });

  it("rejects output that is not JSON", () => {
    expect(() => parseSkillScriptOutput("not-json"))
      .toThrow("Skill 脚本输出不是有效 JSON");
  });

  it("rejects an unknown output schema version", () => {
    expect(() => parseSkillScriptOutput('{"schemaVersion":2,"analysisContext":"x"}'))
      .toThrow("Skill 脚本输出协议无效");
  });

  it("rejects empty output context", () => {
    expect(() => parseSkillScriptOutput('{"schemaVersion":1,"analysisContext":""}'))
      .toThrow("Skill 脚本输出协议无效");
  });

  it("rejects unknown output fields", () => {
    expect(() => parseSkillScriptOutput('{"schemaVersion":1,"analysisContext":"x","extra":true}'))
      .toThrow("Skill 脚本输出协议无效");
  });

  it("rejects output context larger than the UTF-8 byte limit", () => {
    expect(() => parseSkillScriptOutput(JSON.stringify({
      schemaVersion: 1,
      analysisContext: "你".repeat(21_846)
    }))).toThrow("Skill 脚本输出协议无效");
  });
});
