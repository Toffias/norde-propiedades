'use client';

import { Popover, PopoverContent, PopoverTrigger } from '@norde/ui/components/popover';
import { CircleHelpIcon } from 'lucide-react';
import type { ReactNode } from 'react';

/** Ícono "?" junto a la etiqueta de un campo: al tocarlo explica cómo completarlo. */
export function FieldHelp({
  title,
  children,
}: {
  readonly title: string;
  readonly children: ReactNode;
}) {
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={title}
          className="rounded-full text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        >
          <CircleHelpIcon className="h-3.5 w-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 text-sm font-normal">
        <p className="mb-2 font-medium">{title}</p>
        <div className="space-y-2 text-muted-foreground">{children}</div>
      </PopoverContent>
    </Popover>
  );
}
