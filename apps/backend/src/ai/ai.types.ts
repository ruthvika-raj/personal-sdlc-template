// The seam between our domain code and whichever LLM we happen to use.
// Everything above this line is testable offline; everything below it is a
// network call we do not control. Later AI flows add methods here.

// Injection token. An interface cannot be a DI token in TypeScript (interfaces
// vanish at runtime), so the provider is registered under this string instead.
export const AI_PROVIDER = 'AI_PROVIDER';

// The default when the caller does not say what they want improved.
export const DEFAULT_GOAL = 'Improve readability and tone';

export interface JobDescriptionInput {
  title: string;
  description: string | null;
  goal: string;
}

export interface JobDescriptionSuggestion {
  enhancedDescription: string;
  keywords: string[];
}

export interface AiProvider {
  generateJobDescription(
    input: JobDescriptionInput,
  ): Promise<JobDescriptionSuggestion>;
}

// Thrown when the model replies with something we cannot use (unparseable, or
// valid JSON in the wrong shape). Distinct from "the provider is unreachable":
// this one means the upstream answered but broke its own contract, so callers
// map it to 502 rather than 503.
export class MalformedAiResponseError extends Error {
  constructor(message = 'The AI provider returned an unusable response') {
    super(message);
    this.name = 'MalformedAiResponseError';
  }
}

// The compiler cannot police an LLM, so we re-check the shape at runtime.
export function isJobDescriptionSuggestion(
  value: unknown,
): value is JobDescriptionSuggestion {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.enhancedDescription === 'string' &&
    candidate.enhancedDescription.trim().length > 0 &&
    Array.isArray(candidate.keywords) &&
    candidate.keywords.every((k) => typeof k === 'string')
  );
}
