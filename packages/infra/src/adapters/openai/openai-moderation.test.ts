import { describe, expect, it } from 'vitest';

import { openAIModeration } from './openai-moderation';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const result = (categories: Record<string, boolean>) => ({
  results: [{ flagged: Object.values(categories).some(Boolean), categories }],
});

function moderation(response: Response) {
  const errors: unknown[] = [];
  const blocked: (readonly string[])[] = [];
  const requests: { url: string; body: unknown }[] = [];
  const moderate = openAIModeration({
    apiKey: 'openai-key',
    onError: (error) => errors.push(error),
    onBlocked: (categories) => blocked.push(categories),
    fetch: (input, init) => {
      requests.push({
        url: input instanceof Request ? input.url : input.toString(),
        body: JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as unknown,
      });
      return Promise.resolve(response);
    },
  });
  return { moderate, errors, blocked, requests };
}

describe('openAIModeration', () => {
  it('blocks a message flagged in a blocking category and reports the categories', async () => {
    const { moderate, requests, blocked } = moderation(
      json(result({ sexual: true, violence: true, hate: false })),
    );

    expect(await moderate('texto')).toBe(true);
    expect(blocked).toEqual([['sexual']]);
    expect(requests).toEqual([
      {
        url: 'https://api.openai.com/v1/moderations',
        body: { model: 'omni-moderation-latest', input: 'texto' },
      },
    ]);
  });

  it('lets through a neighborhood name flagged only as violence (Mataderos)', async () => {
    const { moderate, blocked } = moderation(
      json(result({ violence: true, 'violence/graphic': true, sexual: false })),
    );

    expect(await moderate('mataderos')).toBe(false);
    expect(blocked).toEqual([]);
  });

  it('lets through harassment, illicit and self-harm flags that are not blocking', async () => {
    const { moderate } = moderation(
      json(result({ harassment: true, illicit: true, 'self-harm': true })),
    );

    expect(await moderate('un precio que mata')).toBe(false);
  });

  it('lets the message through when OpenAI does not flag it', async () => {
    expect(await moderation(json({ results: [{ flagged: false }] })).moderate('hola')).toBe(false);
  });

  it('lets the message through and reports the error when the API fails', async () => {
    const { moderate, errors } = moderation(json({}, 500));

    expect(await moderate('hola')).toBe(false);
    expect(errors).toHaveLength(1);
  });
});
