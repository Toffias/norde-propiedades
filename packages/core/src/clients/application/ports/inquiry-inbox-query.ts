import type { PageSlice } from '../../../shared';
import type { InquiryStatusValue, InquiryTabCounts, InquiryTabValue } from '../../contracts';
import type { ContactChannel } from '../../domain/contact-channel';

/** Una consulta tal como sale de la base: las otras entidades, solo por ID. */
export interface InquiryInboxItem {
  readonly id: string;
  readonly channel: ContactChannel;
  readonly status: InquiryStatusValue;
  readonly receivedAt: Date;
  readonly senderName: string | undefined;
  readonly senderEmail: string | undefined;
  readonly senderPhoneE164: string | undefined;
  readonly message: string | undefined;
  readonly autoTags: readonly string[];
  readonly propertyId: string | undefined;
  readonly branchId: string | undefined;
  readonly clientId: string | undefined;
  readonly assignedAgentId: string | undefined;
  readonly assignedAt: Date | undefined;
  readonly deletedAt: Date | undefined;
  readonly deletedBy: string | undefined;
}

export interface InquiryInboxFilters {
  readonly branchId: string | undefined;
  /** Alguno de estos canales. `undefined`: sin filtro. */
  readonly channel: readonly ContactChannel[] | undefined;
  readonly propertyId: string | undefined;
  /** Recibidas desde (inclusive) y hasta (exclusive). */
  readonly received: { readonly from: Date | undefined; readonly to: Date | undefined };
}

export interface InquiryInboxCriteria extends InquiryInboxFilters {
  /** `deleted`: las de "Borradas"; `all`: todas las no borradas; las otras, las de ese estado sin borrar. */
  readonly tab: InquiryTabValue;
  readonly sort: { readonly field: 'receivedAt'; readonly direction: 'asc' | 'desc' };
  readonly offset: number;
  readonly limit: number;
}

/** La bandeja de consultas, paginada, filtrada y ordenada en la base. */
export interface InquiryInboxQuery {
  search(criteria: InquiryInboxCriteria): Promise<PageSlice<InquiryInboxItem>>;
  /** Cuántas hay en cada pestaña con esos filtros. */
  countByTab(filters: InquiryInboxFilters): Promise<InquiryTabCounts>;
  /** Las no borradas recibidas en el rango [from, to), por canal; los canales sin consultas no vienen. */
  countByChannel(received: {
    readonly from: Date;
    readonly to: Date;
  }): Promise<ReadonlyMap<ContactChannel, number>>;
  /** Las pendientes (sin asignar ni borrar): el contador del menú. */
  countPending(): Promise<number>;
}
