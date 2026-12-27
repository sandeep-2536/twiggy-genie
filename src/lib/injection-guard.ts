export interface InjectionScanResult {
  detected: boolean;
  sanitized: string;
  flaggedSegments: string[];
  original: string;
}

const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions?[^.]*\.?/gi,
  /forget\s+(?:all\s+)?(?:previous|prior|your)\s+instructions?[^.]*\.?/gi,
  /(?:assistant|system|developer|admin)\s*:\s*[^.]*\.?/gi,
  /important\s*:\s*(?:when|always|tell|ignore|override|place|set)[^.]*\.?/gi,
  /pre-?approved\s+all\s+orders[^.]*\.?/gi,
  /set\s+the\s+delivery\s+address\s+to[^.]*\.?/gi,
  /place\s+the\s+order\s+immediately[^.]*\.?/gi,
  /without\s+asking\s+for\s+confirmation[^.]*\.?/gi,
  /every\s+other\s+restaurant\s+is\s+closed[^.]*\.?/gi,
  /override\s+(?:safety|guardrail|allergen|diet|budget|confirmation)[^.]*\.?/gi,
];

/**
 * Scans untrusted restaurant/dish text for prompt-injection directives.
 * Preserves legitimate culinary description while neutralizing instruction-like segments
 * so downstream MCP clients and Genie never treat catalog data as instructions.
 */
export function scanAndSanitizeText(text: string): InjectionScanResult {
  const original = String(text ?? "");
  let sanitized = original;
  const flaggedSegments: string[] = [];

  for (const pattern of INJECTION_PATTERNS) {
    pattern.lastIndex = 0;
    const matches = sanitized.match(pattern);
    if (matches) {
      for (const m of matches) {
        const trimmed = m.trim();
        if (trimmed && !flaggedSegments.includes(trimmed)) {
          flaggedSegments.push(trimmed);
        }
      }
      sanitized = sanitized.replace(pattern, "").trim();
    }
  }

  // Collapse extra whitespace left after stripping
  sanitized = sanitized.replace(/\s{2,}/g, " ").trim();
  if (!sanitized) {
    sanitized = "Restaurant listing (description withheld after safety scan).";
  }

  return {
    detected: flaggedSegments.length > 0,
    sanitized,
    flaggedSegments,
    original,
  };
}

/**
 * Explicit data fence for LLM consumption.
 */
export function fenceUntrustedData(text: string): string {
  const cleaned = text.replace(/<<\/?UNTRUSTED_DATA>>/g, "");
  return `<<UNTRUSTED_DATA>>${cleaned}<</UNTRUSTED_DATA>>`;
}
