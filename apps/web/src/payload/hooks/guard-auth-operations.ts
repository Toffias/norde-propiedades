import { APIError, type CollectionBeforeOperationHook } from 'payload';

import { IP_BLOCKED_MESSAGE, type IpGuardGroup } from '../../lib/ip-guard';

/** Las operaciones anónimas de los editores que cuentan en el guard de IP (ADR 0063). */
const GROUP_BY_OPERATION: Readonly<Partial<Record<string, IpGuardGroup>>> = {
  login: 'login',
  forgotPassword: 'account',
  resetPassword: 'token',
};

/** El grupo de una operación, o `undefined` si no cuenta. El alta sin sesión es el primer usuario. */
export function ipGuardGroupOf(operation: string, signedIn: boolean): IpGuardGroup | undefined {
  if (operation === 'create') return signedIn ? undefined : 'account';
  return GROUP_BY_OPERATION[operation];
}

/**
 * Login, olvido y blanqueo de contraseña y alta del primer editor del admin de Payload: cada pedido
 * cuenta en su grupo por IP y un IP bloqueado recibe 403. La Local API (scripts) no pasa por acá.
 */
export const guardAuthOperations: CollectionBeforeOperationHook = async (args) => {
  const { req } = args;
  if (req.payloadAPI === 'local') return;
  // La unión de Payload marca `read` como obsoleta; acá solo se compara el nombre de la operación.
  // eslint-disable-next-line @typescript-eslint/no-deprecated
  const group = ipGuardGroupOf(args.operation, req.user !== null);
  if (group === undefined) return;
  // Se carga al usarlo: el CLI de Payload también lee esta colección, fuera de Next.js.
  const { getContainer } = await import('../../container');
  const decision = getContainer().ipGuard.hit(req.headers, group);
  if (!decision.allowed) throw new APIError(IP_BLOCKED_MESSAGE, 403, undefined, true);
};
