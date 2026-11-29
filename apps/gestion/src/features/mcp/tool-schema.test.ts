import { AmountSchema } from '@norde/core/properties/contracts';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { inputJsonSchema, toolInputSchema } from './tool-schema';

const WithAmount = z.object({
  propertyId: z.uuid(),
  price: AmountSchema.optional(),
  expenses: z.array(AmountSchema).default([]),
});

describe('inputJsonSchema', () => {
  it('publishes amounts as the text the user types, without the bigint branch', () => {
    const json = inputJsonSchema(WithAmount);
    const properties = json.properties as Record<string, Record<string, unknown>>;

    expect(properties.price).toMatchObject({ type: 'string' });
    expect(properties.price).not.toHaveProperty('anyOf');
    expect(properties.expenses?.items).toMatchObject({ type: 'string' });
    expect(JSON.stringify(json)).not.toContain('"not"');
  });

  it('keeps unions that have more than one representable branch', () => {
    const json = inputJsonSchema(
      z.object({ value: z.union([z.string(), z.object({ amount: z.number() })]) }),
    );
    const properties = json.properties as Record<string, Record<string, unknown>>;

    expect(properties.value?.anyOf).toHaveLength(2);
  });
});

describe('toolInputSchema', () => {
  it('validates with the core contract and returns cents', async () => {
    const schema = toolInputSchema(WithAmount);

    const result = await schema['~standard'].validate({
      propertyId: '0199c3a0-0000-7000-8000-000000000001',
      price: '150000',
    });

    expect(result).toEqual({
      value: {
        propertyId: '0199c3a0-0000-7000-8000-000000000001',
        price: 15_000_000n,
        expenses: [],
      },
    });
  });

  it('reports the contract issues', async () => {
    const result = await toolInputSchema(WithAmount)['~standard'].validate({
      propertyId: 'not-a-uuid',
      price: '1.500.000',
    });

    expect(result.issues?.length).toBeGreaterThanOrEqual(2);
  });
});
