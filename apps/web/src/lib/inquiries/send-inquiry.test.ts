import { beforeEach, describe, expect, it, vi } from 'vitest';

import { INQUIRY_FIELDS as F } from './inquiry-form';

const guard = vi.hoisted(() => ({ hit: vi.fn() }));
const send = vi.hoisted(() => vi.fn());

vi.mock('../client-ip', () => ({
  clientRateKey: () => Promise.resolve('203.0.113.7'),
  hitIpGuard: guard.hit,
}));
vi.mock('../../container', () => ({ getContainer: () => ({ inquiries: { send } }) }));
vi.mock('../../config/logger', () => ({
  getLogger: () => ({ child: () => ({ info: vi.fn(), error: vi.fn() }) }),
}));

const { sendInquiry } = await import('./send-inquiry');

function form(values: { readonly name?: string; readonly honeypot?: string } = {}): FormData {
  const data = new FormData();
  data.set(F.name, values.name ?? 'Ana Pérez');
  data.set(F.email, '');
  data.set(F.phone, '11 6689-9124');
  data.set(F.message, 'Quiero visitarla');
  data.set(F.honeypot, values.honeypot ?? '');
  return data;
}

const BLOCKED = { allowed: false, retryAfterSeconds: 3600 } as const;

describe('sendInquiry and the IP guard', () => {
  beforeEach(() => {
    guard.hit.mockReset().mockResolvedValue({ allowed: true });
    send.mockReset().mockResolvedValue({ kind: 'received' });
  });

  it('counts a valid submission in the forms group and sends it', async () => {
    expect(await sendInquiry({ status: 'idle' }, form())).toEqual({ status: 'sent' });
    expect(guard.hit).toHaveBeenCalledWith('forms');
    expect(send).toHaveBeenCalledOnce();
  });

  it('does not send from a blocked IP and keeps what the person wrote', async () => {
    guard.hit.mockResolvedValue(BLOCKED);
    const state = await sendInquiry({ status: 'idle' }, form());

    expect(state).toMatchObject({ status: 'error', values: { name: 'Ana Pérez' } });
    expect(state.status === 'error' && state.message).toContain('demasiados pedidos');
    expect(send).not.toHaveBeenCalled();
  });

  it('counts a bot but still answers as if it was sent', async () => {
    guard.hit.mockResolvedValue(BLOCKED);
    expect(await sendInquiry({ status: 'idle' }, form({ honeypot: 'spam' }))).toEqual({
      status: 'sent',
    });
    expect(guard.hit).toHaveBeenCalledWith('forms');
    expect(send).not.toHaveBeenCalled();
  });

  it('does not count a form with errors', async () => {
    const state = await sendInquiry({ status: 'idle' }, form({ name: '' }));
    expect(state).toMatchObject({ status: 'error' });
    expect(guard.hit).not.toHaveBeenCalled();
  });
});
