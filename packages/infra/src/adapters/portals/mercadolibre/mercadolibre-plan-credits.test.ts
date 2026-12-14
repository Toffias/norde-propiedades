import { describe, expect, it } from 'vitest';

import { planCredits } from './mercadolibre-account-reader';

describe('planCredits', () => {
  it('lists silver, gold and gold premium with what is left in publications and upgrades', () => {
    expect(
      planCredits([
        {
          id: '31156650',
          package_content: 'publications',
          package_type: 'rotary',
          status: 'active',
          listing_details: [
            { listing_type_id: 'silver', available_listings: 60, remaining_listings: 59 },
          ],
        },
        {
          id: '31098888',
          package_content: 'upgrades',
          package_type: 'rotary',
          status: 'active',
          listing_details: [
            { listing_type_id: 'gold', available_listings: 1, remaining_listings: 1 },
          ],
        },
        // Los paquetes de emprendimientos son de la otra cuenta: no cuentan.
        {
          id: '1',
          package_content: 'developments',
          status: 'active',
          listing_details: [
            { listing_type_id: 'gold_premium', available_listings: 5, remaining_listings: 5 },
          ],
        },
      ]),
    ).toEqual([
      { plan: 'silver', available: 59, unlimited: false, contracted: 60, publishes: 'property' },
      { plan: 'gold', available: 1, unlimited: false, contracted: 1, publishes: 'property' },
      {
        plan: 'gold_premium',
        available: 0,
        unlimited: false,
        contracted: 0,
        publishes: 'property',
      },
    ]);
  });

  it('marks a plan without counts, or of an unlimited package, as unlimited', () => {
    const [silver] = planCredits([
      {
        id: '2',
        package_content: 'publications',
        package_type: 'unlimited',
        status: 'active',
        listing_details: [{ listing_type_id: 'silver', available_listings: null }],
      },
    ]);
    expect(silver).toMatchObject({ plan: 'silver', unlimited: true });
  });
});
