import { Module } from '@nestjs/common';
import { AI_PROVIDER } from './ai.types';
import { GeminiProvider } from './gemini.provider';

/**
 * The single owner of the AI_PROVIDER token.
 *
 * Both AiModule and EmbeddingsModule need a provider, and binding it in each
 * of them would create two instances — which also means a test calling
 * `overrideProvider(AI_PROVIDER)` would only replace one of them and quietly
 * hit the real API through the other. One module, one binding, one instance.
 */
@Module({
  providers: [{ provide: AI_PROVIDER, useClass: GeminiProvider }],
  exports: [AI_PROVIDER],
})
export class AiProviderModule {}
