import { cn } from '@norde/ui/lib/utils';

/**
 * Muestra una descripción con formato (negrita, cursiva, subrayado, listas, tamaño de letra). El
 * HTML llega saneado desde el core (`sanitizeRichText`, en las queries de la ficha): solo trae las
 * etiquetas de esa lista y ningún atributo salvo el tamaño de letra, así que se renderiza tal cual.
 */
export function RichText({
  html,
  className,
}: {
  readonly html: string;
  readonly className?: string;
}) {
  return (
    <div
      className={cn('rich-text text-sm', className)}
      // HTML saneado en el core con una lista blanca de etiquetas (ver arriba).
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
