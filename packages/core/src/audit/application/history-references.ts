import {
  collectHistoryReferenceIds,
  type HistoryChange,
  type HistoryPage,
  type HistoryReferences,
} from '../contracts';
import type { Page } from '../../shared';
import type { HistoryReferenceNames } from './ports/history-reference-names';

/** Los nombres de los IDs que aparecen en unos cambios, para devolverlos junto con la página. */
export async function resolveHistoryReferences(
  port: HistoryReferenceNames,
  changes: Iterable<Readonly<Record<string, HistoryChange>>>,
): Promise<HistoryReferences> {
  const request = collectHistoryReferenceIds(changes);
  if (request.size === 0) return {};
  return Object.fromEntries(await port.names(request));
}

/** Una página del historial con los nombres de los IDs de sus cambios. */
export async function withHistoryReferences<
  T extends { readonly changes: Readonly<Record<string, HistoryChange>> },
>(port: HistoryReferenceNames, page: Page<T>): Promise<HistoryPage<T>> {
  const references = await resolveHistoryReferences(
    port,
    page.items.map((item) => item.changes),
  );
  return { ...page, references };
}
