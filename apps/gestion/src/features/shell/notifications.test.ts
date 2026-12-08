import type { NotificationRow } from '@norde/core/notifications/contracts';
import { describe, expect, it } from 'vitest';

import {
  badgeCount,
  buenosAiresDay,
  notificationHref,
  notificationText,
  shouldAutoOpenNotices,
} from './notifications';

const CLIENT_ID = '00000000-0000-7000-8000-0000000000c1';
const row: NotificationRow = {
  id: '00000000-0000-7000-8000-000000000001',
  type: 'client.assigned',
  entityId: CLIENT_ID,
  client: { id: CLIENT_ID, name: 'Ana Pérez' },
  read: false,
  createdAt: new Date('2026-03-01T10:00:00Z'),
};

describe('notificationText', () => {
  it('says what was assigned, with the current name of the contact', () => {
    expect(notificationText(row)).toBe('Te asignaron el contacto Ana Pérez');
    expect(notificationText({ ...row, type: 'opportunity.assigned' })).toBe(
      'Te asignaron una oportunidad de Ana Pérez',
    );
    expect(notificationText({ ...row, type: 'inquiry.assigned' })).toBe(
      'Te asignaron una consulta de Ana Pérez',
    );
  });

  it('covers a contact without a name and one that no longer exists', () => {
    const unnamed = { id: CLIENT_ID, name: undefined };
    expect(notificationText({ ...row, client: unnamed })).toBe(
      'Te asignaron un contacto sin nombre',
    );
    expect(notificationText({ ...row, client: undefined })).toBe(
      'Te asignaron un contacto que ya no existe',
    );
    expect(notificationText({ ...row, type: 'opportunity.assigned', client: unnamed })).toBe(
      'Te asignaron una oportunidad de un contacto sin nombre',
    );
    expect(notificationText({ ...row, type: 'inquiry.assigned', client: undefined })).toBe(
      'Te asignaron una consulta de un contacto que ya no existe',
    );
  });
});

describe('notificationHref', () => {
  it('opens the contact, on its opportunities tab for opportunities and inquiries', () => {
    expect(notificationHref(row)).toBe(`/contactos/${CLIENT_ID}`);
    expect(notificationHref({ ...row, type: 'opportunity.assigned' })).toBe(
      `/contactos/${CLIENT_ID}?tab=oportunidades`,
    );
    expect(notificationHref({ ...row, type: 'inquiry.assigned' })).toBe(
      `/contactos/${CLIENT_ID}?tab=oportunidades`,
    );
    expect(notificationHref({ ...row, client: undefined })).toBeUndefined();
  });
});

describe('badgeCount', () => {
  it('caps the badge at 99+', () => {
    expect(badgeCount(7)).toBe('7');
    expect(badgeCount(100)).toBe('99+');
  });
});

describe('overdue opportunity notice', () => {
  it('asks to move the opportunity and goes to the opportunities tab of the contact', () => {
    const overdue = { ...row, type: 'opportunity.overdue' as const };
    expect(notificationText(overdue)).toBe(
      'Venció el plazo de la oportunidad de Ana Pérez: movela de estado',
    );
    expect(notificationText({ ...overdue, client: undefined })).toBe(
      'Venció el plazo de la oportunidad de un contacto que ya no existe: movela de estado',
    );
    expect(notificationHref(overdue)).toBe(`/contactos/${CLIENT_ID}?tab=oportunidades`);
  });
});

describe('shouldAutoOpenNotices', () => {
  it('opens once a day, only with unread notices', () => {
    expect(shouldAutoOpenNotices({ unread: 2, lastShownDay: null, today: '2026-12-07' })).toBe(
      true,
    );
    expect(
      shouldAutoOpenNotices({ unread: 2, lastShownDay: '2026-12-06', today: '2026-12-07' }),
    ).toBe(true);
    expect(
      shouldAutoOpenNotices({ unread: 2, lastShownDay: '2026-12-07', today: '2026-12-07' }),
    ).toBe(false);
    expect(shouldAutoOpenNotices({ unread: 0, lastShownDay: null, today: '2026-12-07' })).toBe(
      false,
    );
  });

  it('counts the day in Buenos Aires', () => {
    // 01:30 UTC del 8 es todavía el 7 en Buenos Aires (UTC-3).
    expect(buenosAiresDay(new Date('2026-12-08T01:30:00Z'))).toBe('2026-12-07');
    expect(buenosAiresDay(new Date('2026-12-08T03:30:00Z'))).toBe('2026-12-08');
  });
});
