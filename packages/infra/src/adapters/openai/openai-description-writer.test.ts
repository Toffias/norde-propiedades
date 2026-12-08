import { describe, expect, it } from 'vitest';

import { OpenAIDescriptionWriter } from './openai-description-writer';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

const PROMPT = { instructions: 'Escribí la descripción.', input: 'Tipo: Casa' };

function writer(response: Response | Error) {
  const errors: unknown[] = [];
  const requests: { url: string; auth: string | null; body: unknown }[] = [];
  const instance = new OpenAIDescriptionWriter({
    apiKey: 'openai-key',
    model: 'gpt-5-mini',
    onError: (error) => errors.push(error),
    fetch: (input, init) => {
      requests.push({
        url: input instanceof Request ? input.url : input.toString(),
        auth: new Headers(init?.headers).get('authorization'),
        body: JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as unknown,
      });
      return response instanceof Error ? Promise.reject(response) : Promise.resolve(response);
    },
  });
  return { instance, errors, requests };
}

describe('OpenAIDescriptionWriter', () => {
  it('sends the instructions as the system message and returns the text', async () => {
    const { instance, requests } = writer(
      json({ choices: [{ message: { content: '  Una casa linda.\n\nEn Pilar.  ' } }] }),
    );

    expect((await instance.write(PROMPT)).unwrapOr('')).toBe('Una casa linda.\n\nEn Pilar.');
    expect(requests).toEqual([
      {
        url: 'https://api.openai.com/v1/chat/completions',
        auth: 'Bearer openai-key',
        body: {
          model: 'gpt-5-mini',
          messages: [
            { role: 'system', content: 'Escribí la descripción.' },
            { role: 'user', content: 'Tipo: Casa' },
          ],
          max_completion_tokens: 4000,
        },
      },
    ]);
  });

  it('reports the error and fails when the API answers with an error', async () => {
    const { instance, errors } = writer(json({ error: { message: 'quota' } }, 429));

    const result = await instance.write(PROMPT);
    expect(result.isErr() && result.error).toEqual({ type: 'DescriptionWriterFailed' });
    expect(errors).toHaveLength(1);
  });

  it('fails on an empty answer or a network error', async () => {
    const empty = writer(json({ choices: [{ message: { content: null } }] }));
    expect((await empty.instance.write(PROMPT)).isErr()).toBe(true);
    expect(empty.errors).toHaveLength(1);

    const down = writer(new Error('ECONNRESET'));
    expect((await down.instance.write(PROMPT)).isErr()).toBe(true);
    expect(down.errors).toHaveLength(1);
  });
});
