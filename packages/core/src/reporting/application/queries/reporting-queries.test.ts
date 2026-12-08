import { describe, expect, it } from 'vitest';

import type { PropertyInterestProfile } from '../../../clients';
import { Actor } from '../../../shared';
import { FixedClock, unwrap, unwrapErr } from '../../../shared/testing';
import { InMemoryReportingProfiles, StubPropertyStatisticsQuery } from '../../testing';
import { lastMonths, monthOf, shiftMonth } from '../months';
import { GetOwnerReport } from './get-owner-report';
import { GetPropertyStatistics } from './get-property-statistics';

const PROPERTY = '00000000-0000-7000-8000-0000000000c1';
const READER = Actor.user('00000000-0000-7000-8000-0000000000a1', ['properties:read']);
const PROFILE: PropertyInterestProfile = {
  propertyId: PROPERTY,
  propertyType: 'apartment',
  operations: [],
  locationIds: [],
  rooms: undefined,
};

describe('months of Buenos Aires', () => {
  it('uses the local month at midnight UTC', () => {
    // 1 de octubre, 01:00 UTC: todavía es 30 de septiembre en Buenos Aires.
    expect(monthOf(new Date('2026-10-01T01:00:00Z'))).toBe('2026-09');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(lastMonths(new Date('2026-03-15T12:00:00Z'), 4)).toEqual([
      '2025-12',
      '2026-01',
      '2026-02',
      '2026-03',
    ]);
  });
});

describe('GetPropertyStatistics', () => {
  it('fills every month of the chart and sums the totals', async () => {
    const statistics = new StubPropertyStatisticsQuery();
    statistics.monthlyRows = [
      { month: '2026-08', emailSends: 2, whatsappSends: 1, inquiries: 3 },
      { month: '2026-10', emailSends: 0, whatsappSends: 4, inquiries: 1 },
    ];
    statistics.interested = 7;
    statistics.tags = Array.from({ length: 12 }, (_, i) => ({
      tagId: `t${i.toString()}`,
      name: `Etiqueta ${i.toString()}`,
      clients: 12 - i,
    }));
    statistics.portals = [
      {
        portal: 'zonaprop',
        operation: 'sale',
        permalink: 'https://www.zonaprop.com.ar/propiedades/1.html',
        status: 'published',
        publishedAt: undefined,
        views: 120,
        contacts: 4,
        favorites: 9,
      },
      {
        portal: 'argenprop',
        operation: undefined,
        permalink: undefined,
        status: 'paused',
        publishedAt: undefined,
        views: 0,
        contacts: 0,
        favorites: 0,
      },
    ];
    const result = unwrap(
      await new GetPropertyStatistics({
        profiles: new InMemoryReportingProfiles([PROFILE]),
        statistics,
        clock: new FixedClock('2026-10-15T12:00:00Z'),
      }).execute({ propertyId: PROPERTY, months: 3 }, READER),
    );
    expect(result.monthly).toEqual([
      { month: '2026-08', emailSends: 2, whatsappSends: 1, inquiries: 3 },
      { month: '2026-09', emailSends: 0, whatsappSends: 0, inquiries: 0 },
      { month: '2026-10', emailSends: 0, whatsappSends: 4, inquiries: 1 },
    ]);
    expect(result.totals).toEqual({
      emailSends: 2,
      whatsappSends: 5,
      interested: 7,
      inquiries: 4,
      activePublications: 1,
    });
    expect(result.interestedProfile).toHaveLength(10);
    expect(statistics.ranges[0]).toEqual({
      from: new Date('2026-08-01T03:00:00Z'),
      to: new Date('2026-11-01T03:00:00Z'),
    });
  });

  it('needs to see the property', async () => {
    const query = new GetPropertyStatistics({
      profiles: new InMemoryReportingProfiles([PROFILE]),
      statistics: new StubPropertyStatisticsQuery(),
      clock: new FixedClock(),
    });
    expect(unwrapErr(await query.execute({ propertyId: PROPERTY }, Actor.user('x', [])))).toEqual({
      type: 'Forbidden',
    });
    expect(
      unwrapErr(
        await query.execute({ propertyId: '00000000-0000-7000-8000-0000000000ff' }, READER),
      ),
    ).toEqual({ type: 'PropertyNotFound' });
  });
});

describe('GetOwnerReport', () => {
  it('reports the period of Buenos Aires, inclusive', async () => {
    const statistics = new StubPropertyStatisticsQuery();
    statistics.monthlyRows = [{ month: '2026-09', emailSends: 1, whatsappSends: 2, inquiries: 3 }];
    statistics.byChannel = [
      { channel: 'web_form', inquiries: 2 },
      { channel: 'mercadolibre', inquiries: 1 },
    ];
    statistics.interested = 2;
    const report = unwrap(
      await new GetOwnerReport({
        profiles: new InMemoryReportingProfiles([PROFILE]),
        statistics,
      }).execute({ propertyId: PROPERTY, from: '2026-09-01', to: '2026-09-30' }, READER),
    );
    expect(report).toEqual({
      from: '2026-09-01',
      to: '2026-09-30',
      publications: [],
      emailSends: 1,
      whatsappSends: 2,
      inquiries: 3,
      inquiriesByChannel: [
        { channel: 'web_form', inquiries: 2 },
        { channel: 'mercadolibre', inquiries: 1 },
      ],
      interested: 2,
      portalViews: 0,
      portalContacts: 0,
      monthly: [{ month: '2026-09', emailSends: 1, whatsappSends: 2, inquiries: 3 }],
      windows: {
        last15Days: { emailSends: 1, whatsappSends: 2, inquiries: 3 },
        last30Days: { emailSends: 1, whatsappSends: 2, inquiries: 3 },
        // Sin el alta, desde el inicio del período.
        sinceCreation: { emailSends: 1, whatsappSends: 2, inquiries: 3, from: '2026-09-01' },
      },
    });
    const period = {
      from: new Date('2026-09-01T03:00:00Z'),
      to: new Date('2026-10-01T03:00:00Z'),
    };
    expect(statistics.ranges[0]).toEqual(period);
    // Las consultas por medio son las del período, no las de los tramos para comparar.
    expect(statistics.channelRanges).toEqual([period]);
  });

  it('fills every month of the period and sums the portal activity', async () => {
    const statistics = new StubPropertyStatisticsQuery();
    statistics.monthlyRows = [{ month: '2026-09', emailSends: 1, whatsappSends: 0, inquiries: 2 }];
    statistics.portals = [
      {
        portal: 'zonaprop',
        operation: 'sale',
        permalink: 'https://www.zonaprop.com.ar/propiedades/1.html',
        status: 'published',
        publishedAt: undefined,
        views: 120,
        contacts: 4,
        favorites: 9,
      },
      {
        portal: 'mercadolibre',
        operation: undefined,
        permalink: undefined,
        status: 'paused',
        publishedAt: undefined,
        views: 30,
        contacts: 1,
        favorites: 0,
      },
    ];
    const report = unwrap(
      await new GetOwnerReport({
        profiles: new InMemoryReportingProfiles([PROFILE]),
        statistics,
      }).execute({ propertyId: PROPERTY, from: '2026-07-15', to: '2026-10-02' }, READER),
    );
    expect(report.monthly.map((row) => row.month)).toEqual([
      '2026-07',
      '2026-08',
      '2026-09',
      '2026-10',
    ]);
    expect(report.monthly[2]).toEqual({
      month: '2026-09',
      emailSends: 1,
      whatsappSends: 0,
      inquiries: 2,
    });
    expect(report).toMatchObject({ portalViews: 150, portalContacts: 5, inquiries: 2 });
  });

  it('compares the last 15 and 30 days and since the property was listed, up to the end of the period', async () => {
    const statistics = new StubPropertyStatisticsQuery();
    const day = (date: string) => new Date(`${date}T03:00:00Z`).getTime();
    // Un envío por email cada vez que el tramo empieza antes de cada fecha.
    statistics.monthlyFor = (range) => [
      {
        month: '2026-09',
        emailSends: ['2026-09-16', '2026-09-01', '2026-03-10'].filter(
          (date) => range.from.getTime() <= day(date),
        ).length,
        whatsappSends: 0,
        inquiries: 0,
      },
    ];
    const report = unwrap(
      await new GetOwnerReport({
        profiles: new InMemoryReportingProfiles([PROFILE]),
        statistics,
      }).execute(
        {
          propertyId: PROPERTY,
          from: '2026-09-25',
          to: '2026-09-30',
          since: new Date('2026-03-10T15:00:00Z'),
        },
        READER,
      ),
    );
    expect(report.windows).toEqual({
      last15Days: { emailSends: 1, whatsappSends: 0, inquiries: 0 },
      last30Days: { emailSends: 2, whatsappSends: 0, inquiries: 0 },
      sinceCreation: { emailSends: 3, whatsappSends: 0, inquiries: 0, from: '2026-03-10' },
    });
    // Todos los tramos terminan con el período.
    expect(new Set(statistics.ranges.map((range) => range.to.toISOString()))).toEqual(
      new Set(['2026-10-01T03:00:00.000Z']),
    );
    expect(statistics.ranges.map((range) => range.from.toISOString())).toEqual(
      expect.arrayContaining([
        '2026-09-16T03:00:00.000Z',
        '2026-09-01T03:00:00.000Z',
        '2026-03-10T03:00:00.000Z',
      ]),
    );
  });

  it('covers at most a year', async () => {
    const result = await new GetOwnerReport({
      profiles: new InMemoryReportingProfiles([PROFILE]),
      statistics: new StubPropertyStatisticsQuery(),
    }).execute({ propertyId: PROPERTY, from: '2025-01-01', to: '2026-09-30' }, READER);
    expect(unwrapErr(result)).toEqual({ type: 'ReportPeriodTooLong', maxDays: 366 });
  });
});
