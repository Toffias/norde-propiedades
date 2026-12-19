import { ADMIN_ROLE_KEY } from './administrators';

// Verificación en dos pasos (#113, ADR 0063): con una app autenticadora (TOTP) o con un código por
// email. Cada usuario la activa desde "Mi cuenta"; para los administradores es obligatoria.

export const TWO_FACTOR_METHODS = ['app', 'email'] as const;
export type TwoFactorMethod = (typeof TWO_FACTOR_METHODS)[number];

/** Los roles que no usan el panel sin verificación en dos pasos. */
export const TWO_FACTOR_REQUIRED_ROLE_KEYS: readonly string[] = [ADMIN_ROLE_KEY];

/** Si alguno de sus roles exige la verificación en dos pasos. */
export function requiresTwoFactor(roleKeys: readonly string[]): boolean {
  return roleKeys.some((key) => TWO_FACTOR_REQUIRED_ROLE_KEYS.includes(key));
}

/**
 * Un usuario que la necesita y todavía no la activó: hasta configurarla, su sesión no tiene
 * permisos (como con una contraseña temporal).
 */
export function mustSetUpTwoFactor(user: {
  readonly roleKeys: readonly string[];
  readonly twoFactorEnabled: boolean;
}): boolean {
  return !user.twoFactorEnabled && requiresTwoFactor(user.roleKeys);
}
