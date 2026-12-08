// El correo que arma la pantalla Búsquedas para abrir en el correo de la computadora: un solo
// mensaje para varios contactos (en copia oculta) con los links a la ficha pública de cada propiedad.

const DEFAULT_MESSAGE = '¡Hola! Te comparto unas propiedades que pueden interesarte.';

export interface BulkEmailDraftInput {
  /** Ya con las variables completas; vacío o sin mensaje, el de siempre. */
  readonly message: string | undefined;
  readonly subject: string | undefined;
  readonly companyName: string;
  readonly advisorName: string | undefined;
  readonly links: readonly { readonly title: string; readonly url: string }[];
}

export interface BulkEmailDraft {
  readonly subject: string;
  readonly body: string;
}

/**
 * El asunto (sin uno elegido, como el de un envío por email) y el cuerpo: el mensaje, cada
 * propiedad con su título y su link, y la firma del asesor.
 */
export function bulkEmailDraft(input: BulkEmailDraftInput): BulkEmailDraft {
  const count = input.links.length;
  const chosenSubject = input.subject?.trim();
  const subject =
    chosenSubject !== undefined && chosenSubject !== ''
      ? chosenSubject
      : count === 1
        ? `${input.companyName}: una propiedad para vos`
        : `${input.companyName}: ${count.toLocaleString('es-AR')} propiedades para vos`;
  const message = input.message?.trim();
  const signature = [input.advisorName, input.companyName]
    .filter((line): line is string => line !== undefined && line.trim() !== '')
    .filter((line, index, lines) => lines.indexOf(line) === index)
    .join('\n');
  const body = [
    message === undefined || message === '' ? DEFAULT_MESSAGE : message,
    ...input.links.map((link) => `${link.title}\n${link.url}`),
    signature,
  ]
    .filter((block) => block !== '')
    .join('\n\n');
  return { subject, body };
}
