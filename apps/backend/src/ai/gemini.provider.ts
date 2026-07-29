import 'dotenv/config';
import { Injectable } from '@nestjs/common';
import { GoogleGenAI, Type } from '@google/genai';
import {
  AiProvider,
  JobDescriptionInput,
  JobDescriptionSuggestion,
  MalformedAiResponseError,
} from './ai.types';

// Stable model id, verified against Google's model list on 2026-07-29. The mock
// frontend still pins gemini-2.5-flash-latest, which is outdated — don't copy it.
const MODEL = 'gemini-3.6-flash';

@Injectable()
export class GeminiProvider implements AiProvider {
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

    const text = response.text;
    if (!text) {
      throw new MalformedAiResponseError('The AI provider returned no content');
    }

    try {
      return JSON.parse(text) as JobDescriptionSuggestion;
    } catch {
      // Valid HTTP call, unusable body — the caller maps this to 502, not 503.
      throw new MalformedAiResponseError();
    }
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
