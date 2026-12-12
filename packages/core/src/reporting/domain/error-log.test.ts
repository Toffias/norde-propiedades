import { describe, expect, it } from 'vitest';

import {
  MAX_ERROR_LOG_CONTEXT_KEYS,
  MAX_ERROR_LOG_STACK_LENGTH,
  redactErrorLog,
} from './error-log';

describe('redactErrorLog', () => {
  it('masks emails and phone numbers in every text', () => {
    const details = redactErrorLog({
      message: 'Could not notify ana@mail.com',
      errorType: 'Error',
      errorMessage: 'Invalid phone +54 9 11 4096-1746',
      stack: 'Error: Invalid phone +5491140961746\n    at send (mailer.ts:10:5)',
    });

    expect(details).toEqual({
      message: 'Could not notify [email]',
      errorType: 'Error',
      errorMessage: 'Invalid phone [número]',
      stack: 'Error: Invalid phone [número]\n    at send (mailer.ts:10:5)',
      context: undefined,
    });
  });

  it('keeps a long stack up to its own limit', () => {
    const stack = 'x'.repeat(MAX_ERROR_LOG_STACK_LENGTH + 10);

    const details = redactErrorLog({ message: 'boom', stack });

    expect(details.stack).toHaveLength(MAX_ERROR_LOG_STACK_LENGTH + 1);
    expect(details.stack?.endsWith('…')).toBe(true);
  });

  it('masks the context values and drops what cannot be stored', () => {
    const details = redactErrorLog({
      message: 'boom',
      context: {
        path: '/contactos',
        attempts: 3,
        retry: false,
        nested: { contact: 'ana@mail.com', deeper: { deepest: { gone: true } } },
        list: ['30123456', 2],
        callback: () => undefined,
        missing: undefined,
      },
    });

    expect(details.context).toEqual({
      path: '/contactos',
      attempts: 3,
      retry: false,
      nested: { contact: '[email]', deeper: { deepest: '[…]' } },
      list: ['[número]', 2],
    });
  });

  it('caps the number of context keys', () => {
    const context = Object.fromEntries(
      Array.from({ length: MAX_ERROR_LOG_CONTEXT_KEYS + 5 }, (_, i) => [`k${String(i)}`, i]),
    );

    const details = redactErrorLog({ message: 'boom', context });

    expect(Object.keys(details.context ?? {})).toHaveLength(MAX_ERROR_LOG_CONTEXT_KEYS);
  });

  it('leaves out an empty context and empty texts', () => {
    expect(redactErrorLog({ message: 'boom', errorMessage: '  ', context: {} })).toEqual({
      message: 'boom',
      errorType: undefined,
      errorMessage: undefined,
      stack: undefined,
      context: undefined,
    });
  });
});
