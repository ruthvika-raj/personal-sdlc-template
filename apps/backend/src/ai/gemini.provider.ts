import 'dotenv/config';
import { Injectable } from '@nestjs/common';
import { GoogleGenAI, Type } from '@google/genai';
import {
  AiProvider,
  CandidateScore,
  CandidateScoreInput,
  JobDescriptionInput,
  JobDescriptionSuggestion,
  MalformedAiResponseError,
  MAX_SCORE,
  MIN_SCORE,
  EMBEDDING_DIMS,
} from './ai.types';

// Stable model id, verified against Google's model list on 2026-07-29. The mock
// frontend still pins gemini-2.5-flash-latest, which is outdated — don't copy it.
const MODEL = 'gemini-3.6-flash';

// Verified against Google's embeddings docs on 2026-07-31 (not recalled — a
// model id on this project has already gone stale once).
const EMBEDDING_MODEL = 'gemini-embedding-2';

@Injectable()
export class GeminiProvider implements AiProvider {
  readonly modelId = MODEL;
  readonly embeddingModelId = EMBEDDING_MODEL;
  private client?: GoogleGenAI;

  // Built on first use, not at boot: the app must start without a key so that
  // every other route (and every other e2e suite) still works. Only this one
  // endpoint degrades, and it degrades to a 503.
  private getClient(): GoogleGenAI {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error('GEMINI_API_KEY is not configured');
    }
    this.client ??= new GoogleGenAI({ apiKey });
    return this.client;
  }

  async generateJobDescription(
    input: JobDescriptionInput,
  ): Promise<JobDescriptionSuggestion> {
    const response = await this.getClient().models.generateContent({
      model: MODEL,
      contents: buildPrompt(input),
      // Ask for structured output so the reply is parseable by construction
      // rather than by scraping prose.
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            enhancedDescription: { type: Type.STRING },
            keywords: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: ['enhancedDescription', 'keywords'],
        },
      },
    });

    return parseJson<JobDescriptionSuggestion>(response.text);
  }

  async scoreCandidate(input: CandidateScoreInput): Promise<CandidateScore> {
    const response = await this.getClient().models.generateContent({
      model: MODEL,
      contents: buildScorePrompt(input),
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            score: { type: Type.INTEGER },
            reasoning: { type: Type.STRING },
          },
          required: ['score', 'reasoning'],
        },
      },
    });

    return parseJson<CandidateScore>(response.text);
  }

  async embed(text: string): Promise<number[]> {
    const response = await this.getClient().models.embedContent({
      model: EMBEDDING_MODEL,
      contents: text,
      // Pinned: the column is vector(768) and rejects any other length, so a
      // silent change to the model's default would break every write.
      config: { outputDimensionality: EMBEDDING_DIMS },
    });

    const values = response.embeddings?.[0]?.values;
    if (!values || values.length !== EMBEDDING_DIMS) {
      throw new MalformedAiResponseError(
        `Expected a ${EMBEDDING_DIMS}-dimension embedding, got ${values?.length ?? 'none'}`,
      );
    }
    return values;
  }
}

// Shared by both calls above: a reply we cannot parse means the upstream
// answered but broke its own contract → 502, never 503.
function parseJson<T>(text: string | undefined): T {
  if (!text) {
    throw new MalformedAiResponseError('The AI provider returned no content');
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new MalformedAiResponseError();
  }
}

function buildPrompt(input: JobDescriptionInput): string {
  return [
    'You are an expert HR copywriter. Write a job description.',
    '',
    `Title: ${input.title}`,
    `Current description: ${input.description ?? '(none yet — write one from scratch)'}`,
    `Goal: ${input.goal}`,
    '',
    'Return a JSON object with:',
    '- enhancedDescription (string): the polished description, about 3-4 short paragraphs, minimal formatting.',
    '- keywords (array of strings): 5-8 relevant skills or keywords, extracted or inferred.',
    '',
    'Do not invent salary, location, or benefits that were not provided.',
  ].join('\n');
}

function buildScorePrompt(input: CandidateScoreInput): string {
  return [
    'You are an experienced technical recruiter scoring how well a candidate matches a job.',
    '',
    '--- JOB ---',
    `Title: ${input.jobTitle}`,
    `Description: ${input.jobDescription ?? '(no description provided)'}`,
    '',
    '--- CANDIDATE ---',
    `Name: ${input.candidateName}`,
    `Headline: ${input.candidateHeadline ?? '(none)'}`,
    `Skills: ${input.candidateSkills.length ? input.candidateSkills.join(', ') : '(none listed)'}`,
    '',
    `Return an integer score from ${MIN_SCORE} to ${MAX_SCORE}, using the full range:`,
    '- 85-100: strong match — the core required skills are clearly present.',
    '- 60-84:  good match — most requirements met, some gaps.',
    '- 35-59:  partial match — adjacent experience, key requirements missing.',
    '- 10-34:  weak match — little overlap with what the job needs.',
    '- 0-9:    no meaningful relationship to the role.',
    '',
    'Be decisive and discriminate between candidates: do not cluster everything in the middle.',
    'Judge only on the evidence given; missing information is a gap, not a strength.',
    'Also return `reasoning`: 1-2 sentences naming the specific overlaps and gaps that drove the score.',
  ].join('\n');
}
