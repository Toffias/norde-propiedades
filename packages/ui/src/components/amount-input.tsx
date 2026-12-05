'use client';

import { useLayoutEffect, useRef, type ComponentProps, type Ref } from 'react';

import { caretAfterFormat, formatAmountInput, parseAmountInput } from '../lib/amount-format';
import { cn } from '../lib/utils';
import { Input } from './input';

/**
 * Campo de monto: muestra los puntos de miles mientras se escribe ("$ 200.000") y entrega el monto
 * sin puntos ("200000", "1500,5"), que es lo que validan los contracts.
 */
export function AmountInput({
  value,
  onChange,
  prefix,
  className,
  ref,
  ...props
}: Omit<ComponentProps<'input'>, 'value' | 'onChange' | 'type' | 'prefix' | 'ref'> & {
  /** Monto sin puntos de miles. */
  readonly value: string;
  readonly onChange: (value: string) => void;
  /** Símbolo de la moneda delante del monto ("$", "US$"). */
  readonly prefix?: string | undefined;
  readonly ref?: Ref<HTMLInputElement>;
}) {
  const input = useRef<HTMLInputElement | null>(null);
  const caret = useRef<number | undefined>(undefined);
  const shown = formatAmountInput(value);

  // Al reformatear, el cursor vuelve a quedar después de los mismos dígitos.
  useLayoutEffect(() => {
    const position = caret.current;
    if (position === undefined || input.current === null) return;
    caret.current = undefined;
    if (document.activeElement === input.current) {
      input.current.setSelectionRange(position, position);
    }
  }, [shown]);

  function setRefs(element: HTMLInputElement | null) {
    input.current = element;
    if (typeof ref === 'function') ref(element);
    else if (ref) ref.current = element;
  }

  return (
    <div className="relative">
      {prefix !== undefined && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-base text-muted-foreground md:text-sm"
        >
          {prefix}
        </span>
      )}
      <Input
        {...props}
        ref={setRefs}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={shown}
        className={cn(
          prefix !== undefined && (prefix.length > 1 ? 'pl-12 md:pl-11' : 'pl-7'),
          className,
        )}
        onChange={(event) => {
          const typed = event.target.value;
          const next = parseAmountInput(typed);
          caret.current = caretAfterFormat(
            typed,
            event.target.selectionStart ?? typed.length,
            formatAmountInput(next),
          );
          onChange(next);
        }}
      />
    </div>
  );
}
