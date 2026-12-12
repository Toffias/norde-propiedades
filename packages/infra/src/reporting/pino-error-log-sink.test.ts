import type { RecordErrorLogInput } from '@norde/core/reporting/contracts';
import { describe, expect, it, vi } from 'vitest';

import { createPinoErrorLogSink, parsePinoErrorLine } from './pino-error-log-sink';

const line = (values: object) => JSON.stringify({ time: 1, pid: 2, hostname: 'h', ...values });

describe('parsePinoErrorLine', () => {
  it('maps an error line with its serialized error and context', () => {
    const input = parsePinoErrorLine(
      'gestion',
      line({
        level: 50,
        service: 'norde-gestion',
        component: 'jobs',
        path: '/contactos',
        err: { type: 'TypeError', message: 'fetch failed', stack: 'TypeError: fetch failed' },
        msg: 'Unexpected error while handling a request',
      }),
    );

    expect(input).toEqual({
      app: 'gestion',
      level: 'error',
      message: 'Unexpected error while handling a request',
      errorType: 'TypeError',
      errorMessage: 'fetch failed',
      stack: 'TypeError: fetch failed',
      context: { component: 'jobs', path: '/contactos' },
    });
  });

  it('marks fatal lines and falls back to the error message', () => {
    expect(
      parsePinoErrorLine('agent', line({ level: 60, err: { message: 'out of memory' } })),
    ).toEqual({
      app: 'agent',
      level: 'fatal',
      message: 'out of memory',
      errorMessage: 'out of memory',
    });
  });

  it('ignores lower levels and lines that are not JSON', () => {
    expect(parsePinoErrorLine('web', line({ level: 40, msg: 'careful' }))).toBeUndefined();
    expect(parsePinoErrorLine('web', 'not json')).toBeUndefined();
    expect(parsePinoErrorLine('web', line({ msg: 'no level' }))).toBeUndefined();
  });
});

describe('createPinoErrorLogSink', () => {
  function setup(record = vi.fn(() => Promise.resolve({ ok: true }))) {
    let time = 0;
    const onFailure = vi.fn();
    const onThrottled = vi.fn();
    const sink = createPinoErrorLogSink({
      app: 'gestion',
      record,
      onFailure,
      onThrottled,
      maxPerMinute: 2,
      now: () => time,
    });
    return {
      sink,
      record,
      onFailure,
      onThrottled,
      advance: (ms: number) => {
        time += ms;
      },
    };
  }

  it('records error lines only', () => {
    const ctx = setup();

    ctx.sink.write(line({ level: 30, msg: 'info' }));
    ctx.sink.write(line({ level: 50, msg: 'boom' }));

    expect(ctx.record).toHaveBeenCalledTimes(1);
    expect(ctx.record.mock.calls[0]).toEqual([
      { app: 'gestion', level: 'error', message: 'boom' } satisfies RecordErrorLogInput,
    ]);
  });

  it('keeps at most the limit per minute and reports what it dropped', () => {
    const ctx = setup();

    for (let i = 0; i < 5; i += 1) ctx.sink.write(line({ level: 50, msg: `boom ${String(i)}` }));
    ctx.advance(60_000);
    ctx.sink.write(line({ level: 50, msg: 'after' }));

    expect(ctx.record).toHaveBeenCalledTimes(3);
    expect(ctx.onThrottled).toHaveBeenCalledWith(3);
  });

  it('reports a failed write without throwing', async () => {
    const failure = new Error('database down');
    const ctx = setup(vi.fn(() => Promise.reject(failure)));

    expect(() => {
      ctx.sink.write(line({ level: 50, msg: 'boom' }));
    }).not.toThrow();
    await vi.waitFor(() => {
      expect(ctx.onFailure).toHaveBeenCalledWith(failure);
    });
  });

  it('reports a rejected record result', async () => {
    const ctx = setup(vi.fn(() => Promise.resolve({ ok: false })));

    ctx.sink.write(line({ level: 50, msg: 'boom' }));

    await vi.waitFor(() => {
      expect(ctx.onFailure).toHaveBeenCalledWith({ ok: false });
    });
  });
});
