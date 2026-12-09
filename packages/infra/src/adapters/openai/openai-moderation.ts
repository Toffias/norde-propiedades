import { z } from 'zod';

/** `InputModeration` de `@norde/agent-kit`: `true` si el mensaje se frena. */
type InputModeration = (text: string) => Promise<boolean>;

/**
 * Categorías de OpenAI que frenan el mensaje. Las demás (`violence`, `violence/graphic`,
 * `harassment`, `illicit`, `self-harm`, `self-harm/intent`) dan falsos positivos con mensajes
 * comunes del rubro: el barrio "Mataderos", "un precio que mata". Esos llegan al agente, que tiene
 * sus límites en el prompt.
 */
export const BLOCKING_MODERATION_CATEGORIES: readonly string[] = [
  'sexual',
  'sexual/minors',
  'hate',
  'hate/threatening',
  'harassment/threatening',
  'illicit/violent',
  'self-harm/instructions',
];

const ModerationResponseSchema = z.object({
  results: z.array(
    z.object({
      flagged: z.boolean(),
      categories: z.record(z.string(), z.boolean().nullable()).default({}),
    }),
  ),
});

/**
 * Moderación de OpenAI (`omni-moderation-latest`, sin costo). Frena solo si alguna categoría de
 * `BLOCKING_MODERATION_CATEGORIES` sale marcada, y avisa por `onBlocked` cuáles (sin el texto, que
 * puede traer datos personales). Si la API falla, deja pasar el mensaje y avisa por `onError`.
 */
export function openAIModeration(options: {
  readonly apiKey: string;
  readonly onError: (error: unknown) => void;
  readonly onBlocked?: (categories: readonly string[]) => void;
  readonly model?: string;
  readonly baseUrl?: string;
  readonly fetch?: typeof fetch;
}): InputModeration {
  const fetchImpl = options.fetch ?? fetch;
  return async (text) => {
    try {
      const response = await fetchImpl(
        `${options.baseUrl ?? 'https://api.openai.com/v1'}/moderations`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${options.apiKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ model: options.model ?? 'omni-moderation-latest', input: text }),
          signal: AbortSignal.timeout(10_000),
        },
      );
      if (!response.ok) throw new Error(`OpenAI moderation responded ${response.status}`);
      const parsed = ModerationResponseSchema.parse(await response.json());
      const blocked = BLOCKING_MODERATION_CATEGORIES.filter((category) =>
        parsed.results.some((result) => result.categories[category] === true),
      );
      if (blocked.length === 0) return false;
      options.onBlocked?.(blocked);
      return true;
    } catch (error) {
      options.onError(error);
      return false;
    }
  };
}
