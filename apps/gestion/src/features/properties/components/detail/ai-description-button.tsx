'use client';

import {
  DESCRIPTION_LENGTH_VALUES,
  DESCRIPTION_STYLE_VALUES,
  type DescriptionLengthValue,
  type DescriptionStyleValue,
} from '@norde/core/properties/contracts';
import { Button } from '@norde/ui/components/button';
import { Popover, PopoverContent, PopoverTrigger } from '@norde/ui/components/popover';
import { toast } from '@norde/ui/components/sonner';
import { cn } from '@norde/ui/lib/utils';
import { Loader2Icon, SparklesIcon } from 'lucide-react';
import { useState, useTransition } from 'react';

import { draftPropertyDescriptionAction } from '../../detail-actions';

const LENGTH_LABELS: Readonly<Record<DescriptionLengthValue, string>> = {
  short: 'Corta (~80 palabras)',
  medium: 'Media (~150 palabras)',
  long: 'Larga (~250 palabras)',
};

const STYLE_LABELS: Readonly<Record<DescriptionStyleValue, string>> = {
  warm: 'Cercano',
  professional: 'Profesional',
  enthusiastic: 'Entusiasta',
};

function Choices<T extends string>({
  label,
  values,
  labels,
  value,
  onChange,
}: {
  readonly label: string;
  readonly values: readonly T[];
  readonly labels: Readonly<Record<T, string>>;
  readonly value: T;
  readonly onChange: (value: T) => void;
}) {
  return (
    <fieldset className="flex flex-col gap-1.5">
      <legend className="mb-1.5 text-sm font-medium">{label}</legend>
      <div className="flex flex-col gap-1" role="radiogroup" aria-label={label}>
        {values.map((option) => (
          <button
            key={option}
            type="button"
            role="radio"
            aria-checked={value === option}
            onClick={() => {
              onChange(option);
            }}
            className={cn(
              'rounded-md border px-3 py-1.5 text-left text-sm transition-colors',
              value === option
                ? 'border-primary bg-primary/10 font-medium text-foreground'
                : 'border-input text-muted-foreground hover:bg-muted',
            )}
          >
            {labels[option]}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

/**
 * "Completar con IA" (#268): arma un borrador con lo guardado en la ficha, con el largo y el estilo
 * elegidos, y lo pone en el editor para revisarlo. No guarda: eso lo hace "Guardar".
 */
export function AiDescriptionButton({
  propertyId,
  replaces,
  onDraft,
}: {
  readonly propertyId: string;
  /** Ya hay texto en el editor: el borrador lo reemplaza. */
  readonly replaces: boolean;
  readonly onDraft: (html: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [length, setLength] = useState<DescriptionLengthValue>('medium');
  const [style, setStyle] = useState<DescriptionStyleValue>('warm');
  const [pending, startTransition] = useTransition();

  function generate() {
    startTransition(async () => {
      const result = await draftPropertyDescriptionAction({ propertyId, length, style });
      if (!result.ok || result.html === undefined) {
        toast.error(result.ok ? 'No pudimos armar el texto con IA.' : result.message);
        return;
      }
      onDraft(result.html);
      setOpen(false);
      toast.success('Texto listo: revisalo y guardá los cambios.');
    });
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button type="button" variant="outline" size="sm">
          <SparklesIcon className="h-4 w-4" />
          Completar con IA
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-72 flex-col gap-4">
        <p className="text-sm text-muted-foreground">
          Arma la descripción con lenguaje sencillo a partir de las características, los servicios y
          la ubicación guardados en la ficha.
        </p>
        <Choices
          label="Largo"
          values={DESCRIPTION_LENGTH_VALUES}
          labels={LENGTH_LABELS}
          value={length}
          onChange={setLength}
        />
        <Choices
          label="Estilo"
          values={DESCRIPTION_STYLE_VALUES}
          labels={STYLE_LABELS}
          value={style}
          onChange={setStyle}
        />
        {replaces && (
          <p className="text-xs text-muted-foreground">Reemplaza el texto que está en el editor.</p>
        )}
        <Button type="button" onClick={generate} disabled={pending}>
          {pending ? (
            <Loader2Icon className="h-4 w-4 animate-spin" />
          ) : (
            <SparklesIcon className="h-4 w-4" />
          )}
          {pending ? 'Escribiendo…' : 'Generar texto'}
        </Button>
      </PopoverContent>
    </Popover>
  );
}
