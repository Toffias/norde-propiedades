'use client';

import {
  PROPERTY_SCOPE_VALUES,
  type PropertyScopeValue,
  type PropertyViewValue,
} from '@norde/core/properties/contracts';
import { Button } from '@norde/ui/components/button';
import { Label } from '@norde/ui/components/label';
import { Popover, PopoverContent, PopoverTrigger } from '@norde/ui/components/popover';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@norde/ui/components/select';
import { SlidersHorizontalIcon } from 'lucide-react';
import { useId, useState } from 'react';

import { useListNavigation } from '../../shared/components/server-data-table';
import { SCOPE_LABELS } from '../labels';

/** Los filtros del popover tal como están en la URL. */
export interface AdvancedFilterValues {
  readonly scope: string;
  readonly view: PropertyViewValue;
}

interface Draft {
  readonly scope: PropertyScopeValue;
  readonly view: PropertyViewValue;
}

const EMPTY_DRAFT: Draft = {
  scope: 'all',
  view: 'active',
};

function toDraft(filters: AdvancedFilterValues): Draft {
  return {
    scope: PROPERTY_SCOPE_VALUES.find((value) => value === filters.scope) ?? 'all',
    view: filters.view,
  };
}

/** Cuántos filtros del popover están aplicados: el número del badge. */
function activeCount(filters: AdvancedFilterValues): number {
  return [filters.scope !== '' && filters.scope !== 'all', filters.view === 'trash'].filter(Boolean)
    .length;
}

/**
 * Más filtros del buscador (alcance y papelera) en un popover: se arman y se aplican juntos con
 * "Aplicar". El badge cuenta los que están aplicados. El precio está a la vista, en su propio botón.
 */
export function PropertyFiltersPopover({
  filters,
  canSeeTrash,
}: {
  readonly filters: AdvancedFilterValues;
  readonly canSeeTrash: boolean;
}) {
  const { setParams } = useListNavigation();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>(() => toDraft(filters));
  const id = useId();
  const count = activeCount(filters);

  function change(patch: Partial<Draft>) {
    setDraft((current) => ({ ...current, ...patch }));
  }

  function apply() {
    setParams({
      scope: draft.scope === 'all' ? undefined : draft.scope,
      view: draft.view === 'active' ? undefined : draft.view,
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
        <Button
          type="button"
          variant="outline"
          size="icon"
          className="relative justify-self-start bg-card"
          aria-label={count === 0 ? 'Más filtros' : `Más filtros (${count} aplicados)`}
        >
          <SlidersHorizontalIcon className="h-4 w-4" />
          {count > 0 && (
            <span
              aria-hidden
              className="absolute -top-1.5 -right-1.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] leading-none font-semibold text-primary-foreground"
            >
              {count}
            </span>
          )}
        </Button>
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
            apply();
          }}
        >
          <div className="flex flex-col gap-4 p-4">
            <p className="text-sm font-semibold">Más filtros</p>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-scope`}>Qué propiedades</Label>
              <Select
                value={draft.scope}
                onValueChange={(next) => {
                  change({
                    scope: PROPERTY_SCOPE_VALUES.find((value) => value === next) ?? 'all',
                  });
                }}
              >
                <SelectTrigger id={`${id}-scope`} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PROPERTY_SCOPE_VALUES.map((value) => (
                    <SelectItem key={value} value={value}>
                      {SCOPE_LABELS[value]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {canSeeTrash && (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${id}-view`}>Qué ver</Label>
                <Select
                  value={draft.view}
                  onValueChange={(next) => {
                    change({ view: next === 'trash' ? 'trash' : 'active' });
                  }}
                >
                  <SelectTrigger id={`${id}-view`} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="active">Cartera</SelectItem>
                    <SelectItem value="trash">Papelera</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            )}
          </div>

          <div className="flex justify-between gap-2 border-t border-border px-4 py-3">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                setDraft(EMPTY_DRAFT);
              }}
            >
              Limpiar
            </Button>
            <Button type="submit" size="sm">
              Aplicar
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}
