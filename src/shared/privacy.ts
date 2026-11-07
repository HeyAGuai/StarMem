const sensitivePatterns: Array<[string, RegExp]> = [
  ["private_content", /<\/?private\b/i],
  ["secret_detected", /\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{16,}|github_pat_[A-Za-z0-9_]{16,}|AKIA[A-Z0-9]{16})\b/],
  ["secret_detected", /\b(?:starmem_[A-Za-z0-9_-]{20,}|eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,})\b/],
  ["secret_detected", /(?:authorization\s*:\s*(?:bearer|basic)|(?:api[_-]?key|password|passwd|secret|token|access[_-]?token|refresh[_-]?token|cookie)\s*[:=])\s*["']?(?!\[REDACTED\])[^\s"'<>，。；,;]+/i],
  ["secret_detected", /["'](?:authorization|api[_-]?key|password|passwd|secret|token|access[_-]?token|refresh[_-]?token|cookie)["']\s*:\s*["'](?!\[REDACTED\])[^"']+["']/i],
  ["secret_detected", /(?:密码|口令|密钥|令牌|身份证(?:号码|号)?|银行卡号)\s*(?:为|是|[:：=])\s*["']?(?!\[REDACTED\])[^\s"'<>，。；,;]+/],
  ["secret_detected", /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
  ["secret_detected", /(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?|redis):\/\/[^\s/]+:[^\s@]+@/i],
  ["env_content", /(?:^|[\/\\\s"'`])\.env(?:[.\s/\\"'`]|$)|(?:^|\n)\s*[A-Z][A-Z0-9_]{2,}\s*=\s*[^\n]+/m],
  ["personal_information", /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i],
  ["personal_information", /(?:\+?86[- ]?)?1[3-9]\d{9}\b|\b\d{3}[- ]\d{3}[- ]\d{4}\b|\b\d{17}[\dXx]\b/],
  ["personal_information", /\b\d{3}-\d{2}-\d{4}\b/],
  ["absolute_path", /(?:\/(?:Users|home|root|var|tmp|etc|opt|private|Volumes)\/|[A-Za-z]:\\|\\\\[A-Za-z0-9])[^\s"'`<>|,;)}\]]*/],
  ["raw_content", /"(?:tool_output|tool_response|raw_prompt|transcript|terminal_log)"\s*:|<(?:tool_output|user_prompt|transcript)>/i],
];

function detect(value: unknown, patterns: typeof sensitivePatterns): string | null {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  const reason = patterns.find(([, pattern]) => pattern.test(text))?.[0];
  if (reason) return reason;
  if (value && typeof value === "object") {
    for (const child of Object.values(value)) {
      const nested = detect(child, patterns);
      if (nested) return nested;
    }
  }
  return null;
}

export function privacyReason(value: unknown): string | null {
  return detect(value, sensitivePatterns);
}

export function blockingPrivacyReason(value: unknown): string | null {
  return detect(value, sensitivePatterns.filter(([reason]) => reason === "raw_content"));
}

export function safeFile(file: string): boolean {
  return !!file && !file.startsWith("/") && !/^[A-Za-z]:/.test(file) &&
    !file.split(/[\/\\]/).includes("..") && !privacyReason(file);
}

export function redactCapture(text: string): { text: string; blocked: boolean } {
  let clean = text;
  if (/^\s*[\[{]/.test(text)) {
    try {
      const value = JSON.parse(text);
      if (value && typeof value === "object") clean = JSON.stringify(redactValue(value));
    } catch { /* Non-JSON text is still redacted below. */ }
  }
  clean = clean.replace(/<\/?private\b[^>]*>/gi, "");
  clean = clean.replace(/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----[\s\S]*?(?:-----END [^-]+-----|$)/g, "[REDACTED]");
  for (const [reason, pattern] of sensitivePatterns) {
    if (reason !== "private_content" && reason !== "raw_content") {
      clean = clean.replace(new RegExp(pattern.source, pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`), "[REDACTED]");
    }
  }
  return { text: clean.slice(0, 24000), blocked: blockingPrivacyReason(clean) !== null };
}

export function redactValue<T>(value: T): T {
  if (typeof value === "string") return redactCapture(value).text as T;
  if (Array.isArray(value)) return value.map(redactValue) as T;
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, child]) =>
    [key, /(?:password|passwd|secret|token|api[_-]?key|authorization|cookie|密码|口令|密钥|令牌|身份证(?:号码|号)?|银行卡(?:号)?)$/i.test(key) ? "[REDACTED]" : redactValue(child)])) as T;
  return value;
}
