import type { Result } from '../../../shared';
import type { DescriptionPrompt } from '../../domain/description-draft';

export interface DescriptionWriterFailedError {
  readonly type: 'DescriptionWriterFailed';
}

/** Sin clave de OpenAI en esta app: "Completar con IA" no está disponible. */
export interface DescriptionWriterUnavailableError {
  readonly type: 'DescriptionWriterUnavailable';
}

/** El modelo de lenguaje que escribe el borrador de la descripción (#268). */
export interface PropertyDescriptionWriter {
  write(
    prompt: DescriptionPrompt,
  ): Promise<Result<string, DescriptionWriterFailedError | DescriptionWriterUnavailableError>>;
}
