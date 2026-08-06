import type { AiProvider } from './../src/ai/ai.types';
import { EMBEDDING_DIMS } from './../src/ai/ai.types';

/**
 * Minimal stand-in for the LLM, for suites that don't test AI behaviour but
 * now touch it indirectly.
 *
 * Since Phase 18 creating or updating a candidate enqueues an embedding, so
 * ANY suite that creates a candidate would otherwise make a real (slow, paid,
 * non-deterministic) API call. Every suite must therefore bind this.
 */
export class FakeAiProvider implements AiProvider {
  readonly modelId = 'fake-model-v1';
  readonly embeddingModelId = 'fake-embedding-v1';

  generateJobDescription() {
    return Promise.resolve({
      enhancedDescription: 'fake description',
      keywords: ['fake'],
    });
  }

  scoreCandidate() {
    return Promise.resolve({ score: 50, reasoning: 'fake reasoning' });
  }

  embed() {
    return Promise.resolve(new Array<number>(EMBEDDING_DIMS).fill(0.01));
  }
}
