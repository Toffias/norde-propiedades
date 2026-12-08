'use client';

import {
  CURRENCIES,
  ListPanelPropertiesQuerySchema,
  type Currency,
} from '@norde/core/properties/contracts';
import { Button } from '@norde/ui/components/button';
import { Input } from '@norde/ui/components/input';
import { Label } from '@norde/ui/components/label';
import { Popover, PopoverContent, PopoverTrigger } from '@norde/ui/components/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@norde/ui/components/select';
import { cn } from '@norde/ui/lib/utils';
import { ChevronDownIcon } from 'lucide-react';
import { useId, useState } from 'react';

import { useListNavigation } from '../../shared/components/server-data-table';
import { CURRENCY_LABELS } from '../labels';

/** El filtro de precio tal como está en la URL. */
export interface PriceFilterValues {
  readonly currency: string;
  readonly minPrice: string;
  readonly maxPrice: string;
}

interface Draft {
  readonly currency: Currency | '';
  readonly minPrice: string;
  readonly maxPrice: string;
}

/** Sin moneda: `any` en el select, sin el param en la URL. */
const ANY_CURRENCY = 'any';

/** El símbolo corto de cada moneda, para que el botón no ocupe media fila. */
const CURRENCY_SYMBOLS: Readonly<Record<Currency, string>> = { USD: 'US$', ARS: '$' };

const AMOUNT_FORMAT = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 2 });

/** Sin precio aplicado, el borrador arranca en dólares: es la moneda con la que más se busca. */
function toDraft(filters: PriceFilterValues): Draft {
  const currency = CURRENCIES.find((value) => value === filters.currency);
  return {
    currency: currency ?? 'USD',
    minPrice: currency === undefined ? '' : filters.minPrice,
    maxPrice: currency === undefined ? '' : filters.maxPrice,
  };
}

/** El monto como se escribió ("150000,5"), con separador de miles para el botón. */
function shown(amount: string): string {
  const value = Number(amount.replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(value) ? AMOUNT_FORMAT.format(value) : amount;
}

/** Lo que dice el botón: "Precio en US$", "US$ 100.000 – 200.000", "Desde US$ 100.000"… */
function priceSummary(filters: PriceFilterValues): string | undefined {
  const currency = CURRENCIES.find((value) => value === filters.currency);
  if (currency === undefined) return undefined;
  const label = CURRENCY_SYMBOLS[currency];
  const { minPrice, maxPrice } = filters;
  if (minPrice !== '' && maxPrice !== '') {
    return `${label} ${shown(minPrice)} – ${shown(maxPrice)}`;
  }
  if (minPrice !== '') return `Desde ${label} ${shown(minPrice)}`;
  if (maxPrice !== '') return `Hasta ${label} ${shown(maxPrice)}`;
  return `Precio en ${label}`;
}

/** Errores del rango de precio, validados con el mismo contract que la página. */
function priceErrors(draft: Draft): { readonly minPrice?: string; readonly maxPrice?: string } {
  const parsed = ListPanelPropertiesQuerySchema.safeParse({
    currency: draft.currency === '' ? undefined : draft.currency,
    minPrice: draft.minPrice.trim() === '' ? undefined : draft.minPrice.trim(),
    maxPrice: draft.maxPrice.trim() === '' ? undefined : draft.maxPrice.trim(),
  });
  if (parsed.success) return {};
  const errors: { minPrice?: string; maxPrice?: string } = {};
  for (const issue of parsed.error.issues) {
    const [key] = issue.path;
    if ((key === 'minPrice' || key === 'maxPrice') && errors[key] === undefined) {
      // El monto acepta texto o centavos ya parseados: Zod informa la unión con un mensaje genérico.
      errors[key] =
        issue.code === 'invalid_union'
          ? 'Escribí el monto sin puntos de miles, con hasta dos decimales.'
          : issue.message;
    }
  }
  return errors;
}

/**
 * Filtro de precio del buscador (#267): moneda y rango, a la vista junto a los filtros rápidos. Se
 * arma en el popover y se aplica con "Aplicar". Sin moneda no hay rango ni orden por precio.
 */
export function PropertyPriceFilter({
  filters,
  sortsByPrice,
}: {
  readonly filters: PriceFilterValues;
  /** Sin moneda no se ordena por precio: al quitarla, el orden vuelve al de siempre. */
  readonly sortsByPrice: boolean;
}) {
  const { setParams } = useListNavigation();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>(() => toDraft(filters));
  const id = useId();
  const errors = priceErrors(draft);
  const invalid = errors.minPrice !== undefined || errors.maxPrice !== undefined;
  const hasCurrency = draft.currency !== '';
  const summary = priceSummary(filters);

  function change(patch: Partial<Draft>) {
    setDraft((current) => ({ ...current, ...patch }));
  }

  function apply(next: Draft) {
    const withPrice = next.currency !== '';
    setParams({
      currency: withPrice ? next.currency : undefined,
      minPrice: withPrice ? next.minPrice.trim() : undefined,
      maxPrice: withPrice ? next.maxPrice.trim() : undefined,
      ...(sortsByPrice && !withPrice ? { sort: undefined } : {}),
    });
    setOpen(false);
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        // Al abrir, el borrador arranca de lo que está aplicado.
        if (next) setDraft(toDraft(filters));
        setOpen(next);
      }}
    >
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={summary === undefined ? 'Precio' : `Precio: ${summary}`}
          className={cn(
            'flex h-9 w-full items-center justify-between gap-2 rounded-lg border border-input bg-card px-3 py-2 text-base whitespace-nowrap transition-[color,box-shadow] outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 sm:w-auto sm:min-w-[130px] sm:max-w-[260px] md:text-sm dark:bg-input/30 dark:hover:bg-input/50',
            summary === undefined && 'text-muted-foreground',
          )}
        >
          <span className="truncate">{summary ?? 'Precio'}</span>
          <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground opacity-50" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        collisionPadding={16}
        className="w-[min(320px,calc(100vw-2rem))] p-0"
      >
        <form
          className="flex flex-col"
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (!invalid) apply(draft);
          }}
        >
          <div className="flex flex-col gap-4 p-4">
            <p className="text-sm font-semibold">Precio</p>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-currency`}>Moneda</Label>
              <Select
                value={draft.currency === '' ? ANY_CURRENCY : draft.currency}
                onValueChange={(next) => {
                  const currency = CURRENCIES.find((value) => value === next) ?? '';
                  change(currency === '' ? { currency, minPrice: '', maxPrice: '' } : { currency });
                }}
              >
                <SelectTrigger id={`${id}-currency`} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ANY_CURRENCY}>Cualquier moneda</SelectItem>
                  {CURRENCIES.map((value) => (
                    <SelectItem key={value} value={value}>
                      {CURRENCY_LABELS[value]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {(['minPrice', 'maxPrice'] as const).map((key) => (
                <div key={key} className="flex flex-col gap-1.5">
                  <Label htmlFor={`${id}-${key}`}>{key === 'minPrice' ? 'Desde' : 'Hasta'}</Label>
                  <Input
                    id={`${id}-${key}`}
                    inputMode="decimal"
                    disabled={!hasCurrency}
                    placeholder={hasCurrency ? 'Monto' : 'Elegí moneda'}
                    value={draft[key]}
                    aria-invalid={errors[key] !== undefined}
                    onChange={(event) => {
                      change({ [key]: event.target.value });
                    }}
                  />
                </div>
              ))}
              {invalid && (
                <p className="col-span-2 text-xs text-destructive">
                  {errors.minPrice ?? errors.maxPrice}
                </p>
              )}
            </div>
          </div>

          <div className="flex justify-between gap-2 border-t border-border px-4 py-3">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                apply({ currency: '', minPrice: '', maxPrice: '' });
              }}
            >
              Limpiar
            </Button>
            <Button type="submit" size="sm" disabled={invalid}>
              Aplicar
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}
