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

export interface CandidateScoreInput {
  jobTitle: string;
  jobDescription: string | null;
  candidateName: string;
  candidateHeadline: string | null;
  candidateSkills: string[];
}

export interface CandidateScore {
  score: number; // integer 0-100
  reasoning: string;
}

// Dimensionality we store. gemini-embedding-2 emits 3072 by default and
// supports Matryoshka truncation; 768 keeps the column and HNSW index small,
// which matters far more at this scale than the last points of recall.
export const EMBEDDING_DIMS = 768;

export interface AiProvider {
  // Which model this provider speaks to. Persisted alongside AI output so a
  // stored result stays interpretable after the model id changes.
  readonly modelId: string;

  // Separate id: the embedding model versions independently of the chat model,
  // and a stored vector is only comparable to others from the same model.
  readonly embeddingModelId: string;

  // Returns exactly EMBEDDING_DIMS numbers. The column is vector(768) and will
  // reject anything else at insert time.
  embed(text: string): Promise<number[]>;

  generateJobDescription(
    input: JobDescriptionInput,
  ): Promise<JobDescriptionSuggestion>;

  scoreCandidate(input: CandidateScoreInput): Promise<CandidateScore>;
}

// `score: 150` and `score: 82.5` both type-check as `number`, so the range and
// integer-ness have to be checked at runtime or garbage reaches the database.
export const MIN_SCORE = 0;
export const MAX_SCORE = 100;

export function isCandidateScore(value: unknown): value is CandidateScore {
  if (typeof value !== 'object' || value === null) return false;
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.score === 'number' &&
    Number.isInteger(candidate.score) &&
    candidate.score >= MIN_SCORE &&
    candidate.score <= MAX_SCORE &&
    typeof candidate.reasoning === 'string' &&
    candidate.reasoning.trim().length > 0
  );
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
