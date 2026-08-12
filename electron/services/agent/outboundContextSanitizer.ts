const REDACTED = "[redacted]";
const UNSAFE_CONTEXT_ERROR = "模型分析上下文无法安全清洗";
const INVALID_TEXT = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u;
const UNPAIRED_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/u;
const NON_POSIX_PATH_START_MARKERS = [
  /file:\/\//iu,
  /(?:^|[^\p{L}\p{N}_])[A-Za-z]:[\\/]/u,
  /\\\\/u
] as const;
const HTTP_URL_SPAN = /\bhttps?:\/\/[A-Za-z0-9\-._~:/?#\[\]@!$&'()*+,;=%]+/giu;
const SECRET_ASSIGNMENT = /\b(?:authorization|api[\s_-]*key|access[\s_-]*token|auth[\s_-]*token|token|password|secret)\b\s*[:=]\s*\S+/iu;
const BEARER_VALUE = /\bBearer\s+(?!authentication\b)\S+/iu;
const COMMON_PROVIDER_CREDENTIAL = [
  /\b(?:sk|rk|pk)-[A-Za-z0-9_-]{4,}\b/u,
  /\bgh(?:p|o|u|s|r)_[A-Za-z0-9]{20,}\b/u,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/u,
  /\bAKIA[0-9A-Z]{16}\b/u,
  /\bxox(?:b|p|a|r|s)-[A-Za-z0-9-]{20,}\b/u,
  /\b[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/u
] as const;

export class OutboundContextPrivacyError extends Error {
  constructor() {
    super(UNSAFE_CONTEXT_ERROR);
    this.name = "OutboundContextPrivacyError";
  }
}

export interface OutboundTranscriptText {
  startMs: number;
  endMs: number;
  text: string;
}

export interface OutboundContext {
  instruction: string;
  skillRules: string;
  transcript: readonly OutboundTranscriptText[];
  localCandidates: readonly OutboundLocalCandidate[];
}

export interface OutboundLocalCandidate {
  startMs: number;
  endMs: number;
  action: string;
  risk: string;
  text?: string;
  reason?: string;
}

export interface SanitizedOutboundContext {
  instruction: string;
  skillRules: string;
  transcript: OutboundTranscriptText[];
  localCandidates: SanitizedOutboundLocalCandidate[];
}

export interface SanitizedOutboundLocalCandidate {
  startMs: number;
  endMs: number;
  action: string;
  risk: string;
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
        assertValidRange(startMs, endMs);
        return { startMs, endMs, text: sanitize(text) };
      }),
      localCandidates: input.localCandidates.map(({ startMs, endMs, action, risk, text, reason }) => {
        assertValidRange(startMs, endMs);
        const sanitizedAction = sanitize(action);
        const sanitizedRisk = sanitize(risk);
        if (text !== undefined) sanitize(text);
        if (reason !== undefined) sanitize(reason);
        if (
          !["remove_pause", "remove_repetition", "remove_filler", "remove_phrase"].includes(sanitizedAction)
          || !["low", "medium", "high"].includes(sanitizedRisk)
        ) {
          throw new Error(UNSAFE_CONTEXT_ERROR);
        }
        return { startMs, endMs, action: sanitizedAction, risk: sanitizedRisk };
      })
    };
  } catch {
    throw new OutboundContextPrivacyError();
  }
}

function sanitizeText(value: string, privateValues: readonly string[]): string {
  assertValidText(value);
  assertNoPathMarkers(value);

  let sanitized = value;
  for (const privateValue of privateValues) {
    if (typeof privateValue !== "string" || privateValue.length < 4) throw new Error(UNSAFE_CONTEXT_ERROR);
    sanitized = sanitized.replaceAll(privateValue, REDACTED);
  }
  assertOutboundTextSafe(sanitized, privateValues);
  return sanitized;
}

export function assertOutboundTextSafe(
  value: string,
  privateValues: readonly string[] = []
): void {
  try {
    assertValidText(value);
    assertNoPathMarkers(value);
    if (containsCredentialMarker(value)) throw new Error(UNSAFE_CONTEXT_ERROR);
    if (privateValues.some((privateValue) => !privateValue || value.includes(privateValue))) {
      throw new Error(UNSAFE_CONTEXT_ERROR);
    }
  } catch {
    throw new OutboundContextPrivacyError();
  }
}

export function containsCredentialMarker(value: string): boolean {
  return containsSecret(value);
}

export function containsSecret(value: string): boolean {
  return SECRET_ASSIGNMENT.test(value)
    || BEARER_VALUE.test(value)
    || COMMON_PROVIDER_CREDENTIAL.some((pattern) => pattern.test(value));
}

function assertValidText(value: string): void {
  if (typeof value !== "string" || INVALID_TEXT.test(value) || UNPAIRED_SURROGATE.test(value)) {
    throw new Error(UNSAFE_CONTEXT_ERROR);
  }
}

function assertNoMarkers(value: string, patterns: readonly RegExp[]): void {
  if (patterns.some((pattern) => pattern.test(value))) throw new Error(UNSAFE_CONTEXT_ERROR);
}

function assertNoPathMarkers(value: string): void {
  assertNoMarkers(value, NON_POSIX_PATH_START_MARKERS);
  if (value.includes("~/") || value.includes("~\\")) throw new Error(UNSAFE_CONTEXT_ERROR);
  const withoutHttpUrls = value.replace(HTTP_URL_SPAN, (url) => {
    const parsed = new URL(url);
    if (parsed.username || parsed.password) throw new Error(UNSAFE_CONTEXT_ERROR);
    return " ".repeat(url.length);
  });
  if (containsPosixPathCandidate(withoutHttpUrls)) throw new Error(UNSAFE_CONTEXT_ERROR);
}

function containsPosixPathCandidate(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    if (value[index] !== "/" || !isPathCandidateBoundary(value, index)) continue;
    const candidate = readPathCandidate(value, index);
    if (hasFilesystemEvidence(candidate)) return true;
  }
  return false;
}

function isPathCandidateBoundary(value: string, index: number): boolean {
  if (value[index - 1] === "\\" || value[index + 1] === "/") return false;
  if (index === 0) return true;
  const previous = value[index - 1] ?? "";
  return /[\s\p{P}\p{S}]/u.test(previous) || /\p{Script=Han}/u.test(previous);
}

function readPathCandidate(value: string, start: number): string {
  let end = start + 1;
  const asciiRoot = /^[A-Za-z0-9._~-]/u.test(value[start + 1] ?? "");
  while (end < value.length && !/[\r\n，。；：！？!?"'<>()[\]{}]/u.test(value[end] ?? "")) {
    if (!asciiRoot && /\s/u.test(value[end] ?? "")) break;
    end += 1;
  }
  return value.slice(start, end);
}

function hasFilesystemEvidence(candidate: string): boolean {
  const firstSegment = candidate.match(/^\/([^\s/\\]*)/u)?.[1] ?? "";
  return candidate.slice(1).includes("/")
    || /^(?:\.{1,2}|\.[^./\\\s]+)/u.test(firstSegment)
    || /\.[\p{L}\p{N}]{1,16}$/u.test(firstSegment);
}

function assertValidRange(startMs: number, endMs: number): void {
  if (!Number.isInteger(startMs) || !Number.isInteger(endMs) || startMs < 0 || endMs <= startMs) {
    throw new Error(UNSAFE_CONTEXT_ERROR);
  }
}
