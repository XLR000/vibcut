const REDACTED = "[redacted]";
const UNSAFE_CONTEXT_ERROR = "模型分析上下文无法安全清洗";
const INVALID_TEXT = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u;
const UNPAIRED_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/u;
const QUOTED_FILE_URL = /(["'])file:\/\/[^"']+\1/giu;
const QUOTED_WINDOWS_PATH = /(["'])(?:[A-Za-z]:[\\/]|\\\\)[^"']+\1/gu;
const QUOTED_POSIX_PATH = /(["'])\/(?!\/)[^"']+\1/gu;
const FILE_URL = /\bfile:\/\/[^\s"'<>]+/giu;
const WINDOWS_UNC_PATH = /\\\\[^\s\\/"'<>]+\\[^\s"'<>]+/gu;
const WINDOWS_DRIVE_PATH = /\b[A-Za-z]:[\\/](?:[^\s\\/"'<>]+[\\/])*[^\s"'<>]*/gu;
const POSIX_ABSOLUTE_PATH = /(?<![:/\p{L}\p{N}_])\/(?!\/)(?:[^\s/"'<>]+\/)*[^\s"'<>]+/gu;
const AUTHORIZATION = /\bAuthorization\s*[:=]\s*(?:Bearer\s+)?(?:"[^"]*"|'[^']*'|[^\s,;}]+)/giu;
const BEARER = /\bBearer\s+(?:"[^"]*"|'[^']*'|[^\s,;}]+)/giu;
const CREDENTIAL_ASSIGNMENT = /\b(?:api[_-]?key|access[_-]?token|auth[_-]?token|token|password|secret)\b\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s,;}]+)/giu;
const COMMON_CREDENTIAL = /\b(?:sk|rk|pk)-[A-Za-z0-9_-]{4,}\b/gu;
const SENSITIVE_PATTERNS = [
  QUOTED_FILE_URL,
  QUOTED_WINDOWS_PATH,
  QUOTED_POSIX_PATH,
  FILE_URL,
  WINDOWS_UNC_PATH,
  WINDOWS_DRIVE_PATH,
  POSIX_ABSOLUTE_PATH,
  AUTHORIZATION,
  BEARER,
  CREDENTIAL_ASSIGNMENT,
  COMMON_CREDENTIAL
] as const;

export interface OutboundTranscriptText {
  startMs: number;
  endMs: number;
  text: string;
}

export interface OutboundContext {
  instruction: string;
  skillRules: string;
  transcript: readonly OutboundTranscriptText[];
}

export interface SanitizedOutboundContext {
  instruction: string;
  skillRules: string;
  transcript: OutboundTranscriptText[];
}

export function sanitizeOutboundContext(
  input: OutboundContext,
  privateValues: readonly string[] = []
): SanitizedOutboundContext {
  try {
    const sanitize = (value: string) => sanitizeText(value, privateValues);
    return {
      instruction: sanitize(input.instruction),
      skillRules: sanitize(input.skillRules),
      transcript: input.transcript.map(({ startMs, endMs, text }) => {
        if (!Number.isInteger(startMs) || !Number.isInteger(endMs) || startMs < 0 || endMs <= startMs) {
          throw new Error(UNSAFE_CONTEXT_ERROR);
        }
        return { startMs, endMs, text: sanitize(text) };
      })
    };
  } catch {
    throw new Error(UNSAFE_CONTEXT_ERROR);
  }
}

function sanitizeText(value: string, privateValues: readonly string[]): string {
  if (typeof value !== "string" || INVALID_TEXT.test(value) || UNPAIRED_SURROGATE.test(value)) {
    throw new Error(UNSAFE_CONTEXT_ERROR);
  }

  let sanitized = value;
  for (const privateValue of privateValues) {
    if (typeof privateValue !== "string" || !privateValue) throw new Error(UNSAFE_CONTEXT_ERROR);
    sanitized = sanitized.replaceAll(privateValue, REDACTED);
  }
  for (const pattern of SENSITIVE_PATTERNS) {
    sanitized = sanitized.replace(pattern, REDACTED);
  }
  if (SENSITIVE_PATTERNS.some((pattern) => contains(pattern, sanitized))) {
    throw new Error(UNSAFE_CONTEXT_ERROR);
  }
  return sanitized;
}

function contains(pattern: RegExp, value: string): boolean {
  pattern.lastIndex = 0;
  const found = pattern.test(value);
  pattern.lastIndex = 0;
  return found;
}
