/**
 * Quién hizo una asignación y por qué. Viaja en los eventos de reasignación para que las
 * notificaciones no le avisen a quien se asignó a sí mismo, y para que una consulta asignada se
 * anuncie una sola vez (como consulta, no también como contacto y como oportunidad).
 */
export interface AssignmentOrigin {
  /** El usuario o actor de sistema (`system:scheduler`) que asignó. */
  readonly by: string;
  /** La consulta que la provocó, si fue al asignar una consulta. */
  readonly inquiryId?: string | undefined;
  /**
   * La reasignación de cartera de la que forma parte (#248): pasan muchos juntos, así que no se
   * avisa uno por uno.
   */
  readonly portfolioReassignmentId?: string | undefined;
}

/** Lo que el evento cuenta de la reasignación de cartera: solo si vino de una. */
export function portfolioOf(origin: AssignmentOrigin): {
  readonly portfolioReassignmentId?: string;
} {
  return origin.portfolioReassignmentId === undefined
    ? {}
    : { portfolioReassignmentId: origin.portfolioReassignmentId };
}
