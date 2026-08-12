export interface DecodedSkillScriptOutput {
  stdout: string;
  stderr: string;
}

export function decodeSkillScriptOutputBytes(
  stdoutChunks: readonly Buffer[],
  stderrChunks: readonly Buffer[]
): DecodedSkillScriptOutput {
  return {
    stdout: new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(stdoutChunks)),
    stderr: Buffer.concat(stderrChunks).toString("utf8")
  };
}
