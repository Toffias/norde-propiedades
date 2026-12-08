import type {
  DescriptionPrompt,
  DescriptionWriterFailedError,
  PropertyDescriptionWriter,
} from '@norde/core/properties';
import { err, ok, type Result } from '@norde/core/shared';
import { z } from 'zod';

const CompletionSchema = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string().nullable() }) })).min(1),
});

const TIMEOUT_MS = 45_000;
/** Tope de la respuesta, con el razonamiento del modelo incluido: sobra para unas 250 palabras. */
const MAX_COMPLETION_TOKENS = 4_000;

export interface OpenAIDescriptionWriterOptions {
  readonly apiKey: string;
  /** Ej. `gpt-5-mini`. */
  readonly model: string;
  readonly baseUrl?: string;
  /** Se llama con la causa cuando la API falla: el caso de uso solo recibe `DescriptionWriterFailed`. */
  readonly onError: (error: unknown) => void;
  readonly fetch?: typeof fetch;
}

/**
 * Escribe el borrador de "Completar con IA" (#268) con la API de chat de OpenAI, sin SDK. Una
 * falla de la API (o una respuesta vacía) se informa por `onError` y vuelve como error esperado,
 * para que el formulario avise y se pueda escribir a mano.
 */
export class OpenAIDescriptionWriter implements PropertyDescriptionWriter {
  readonly #fetch: typeof fetch;

  constructor(private readonly options: OpenAIDescriptionWriterOptions) {
    this.#fetch = options.fetch ?? fetch;
  }

  async write(prompt: DescriptionPrompt): Promise<Result<string, DescriptionWriterFailedError>> {
    try {
      const response = await this.#fetch(
        `${this.options.baseUrl ?? 'https://api.openai.com/v1'}/chat/completions`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${this.options.apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            model: this.options.model,
            messages: [
              { role: 'system', content: prompt.instructions },
              { role: 'user', content: prompt.input },
            ],
            max_completion_tokens: MAX_COMPLETION_TOKENS,
          }),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        },
      );
      if (!response.ok) throw new Error(`OpenAI chat completions responded ${response.status}`);
      const parsed = CompletionSchema.parse(await response.json());
      const text = parsed.choices[0]?.message.content?.trim() ?? '';
      if (text === '') throw new Error('OpenAI chat completions returned an empty description');
      return ok(text);
    } catch (error) {
      this.options.onError(error);
      return err({ type: 'DescriptionWriterFailed' });
    }
  }
}
