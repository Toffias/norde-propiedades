/**
 * Las oportunidades que pasaron el plazo de su estado (#272) y todavía no se marcaron: abiertas,
 * con agente, en un estado con plazo, sin `overdue_at`, y con el plazo (desde lo último entre el
 * cambio de estado y la asignación) cumplido antes de `now`. Por ID, de a `limit`.
 */
export interface OpportunityDeadlineQuery {
  overdueIds(now: Date, limit: number): Promise<string[]>;
}
