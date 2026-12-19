import { BlockList, isIPv4, isIPv6 } from 'node:net';

import type { InfraLogger } from './logger';

// Límite por IP y bloqueo automático de los endpoints anónimos (login, cuenta, enlaces con token y
// formularios públicos), ADR 0063. Ventana fija por grupo, en memoria: cada app corre en una sola
// instancia (ADR 0021). Quien pasa cualquier tope queda bloqueado un rato en todos los grupos.

/** Grupos de endpoints, cada uno con su tope. */
export const IP_GUARD_GROUPS = ['login', 'account', 'token', 'forms'] as const;
export type IpGuardGroup = (typeof IP_GUARD_GROUPS)[number];

export interface IpLimit {
  readonly max: number;
  readonly windowMs: number;
}

export interface IpGuardConfig {
  /** Apagado, todo pasa (el interruptor de emergencia). */
  readonly enabled: boolean;
  /** Cuánto dura el bloqueo de quien pasa un tope. */
  readonly blockMs: number;
  readonly limits: Readonly<Record<IpGuardGroup, IpLimit>>;
  /** IPs o rangos CIDR que nunca se limitan. Las direcciones locales y privadas ya lo están. */
  readonly exemptIps: readonly string[];
}

export type IpGuardDecision =
  { readonly allowed: true } | { readonly allowed: false; readonly retryAfterSeconds: number };

/** Con más claves que esto en memoria, se descartan las ventanas y bloqueos vencidos. */
const PRUNE_ABOVE = 10_000;
const ALLOWED: IpGuardDecision = { allowed: true };

/** Loopback, redes privadas y link-local: el propio servidor, Nginx y la red interna. */
const LOCAL_RANGES: readonly (readonly [string, number])[] = [
  ['127.0.0.0', 8],
  ['10.0.0.0', 8],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
  ['169.254.0.0', 16],
  ['::1', 128],
  ['fc00::', 7],
  ['fe80::', 10],
];

/** Quita corchetes y zona (`[fe80::1%eth0]`) y pasa un IPv4 mapeado (`::ffff:1.2.3.4`) a IPv4. */
export function normalizeIp(ip: string): string {
  const address =
    ip
      .trim()
      .replace(/^\[|\]$/g, '')
      .split('%')[0] ?? '';
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(address)?.[1];
  return mapped !== undefined && isIPv4(mapped) ? mapped : address;
}

/** Los primeros 4 grupos (64 bits) de un IPv6 ya validado, con `::` expandido. */
function ipv6Prefix64(ip: string): string[] {
  const [head = '', tail] = ip.split('::');
  const left = head === '' ? [] : head.split(':');
  const right = tail === undefined || tail === '' ? [] : tail.split(':');
  const missing = 8 - left.length - right.length;
  const groups = [...left, ...Array.from({ length: Math.max(0, missing) }, () => '0'), ...right];
  return groups.slice(0, 4).map((group) => group.toLowerCase().replace(/^0+(?=.)/, ''));
}

/**
 * La clave de los límites para un IP. Un IPv4 es su propia clave; un IPv6 se agrupa por su /64, que
 * es lo que un proveedor le da a un solo cliente: si no, rotando dentro de ese rango se esquiva el
 * límite. Un valor que no es un IP vuelve tal cual (no se limita, ver `IpGuard`).
 */
export function ipRateKey(ip: string): string {
  const address = normalizeIp(ip);
  if (isIPv4(address) || !isIPv6(address)) return address;
  return `${ipv6Prefix64(address).join(':')}::/64`;
}

/**
 * El IP del cliente. Con proxy (Nginx en el mismo servidor), el último valor de `X-Forwarded-For`
 * es el que agregó Nginx: lo anterior lo pudo escribir cualquiera. Sin proxy no se confía en esos
 * headers y vuelve vacío (Next.js no da el IP del socket): sin IP no hay límite.
 */
export function clientIpFromHeaders(headers: Headers, trustProxy: boolean): string {
  if (!trustProxy) return '';
  const forwarded = headers.get('x-forwarded-for')?.split(',').at(-1)?.trim();
  if (forwarded) return forwarded;
  return headers.get('x-real-ip')?.trim() ?? '';
}

function family(address: string): 'ipv4' | 'ipv6' | undefined {
  if (isIPv4(address)) return 'ipv4';
  if (isIPv6(address)) return 'ipv6';
  return undefined;
}

function addRange(list: BlockList, entry: string): void {
  const [rawAddress = '', rawPrefix] = entry.trim().split('/');
  const address = normalizeIp(rawAddress);
  const type = family(address);
  if (type === undefined) throw new Error(`Invalid exempt IP: ${entry}`);
  if (rawPrefix === undefined) {
    list.addAddress(address, type);
    return;
  }
  const prefix = Number(rawPrefix);
  const maxPrefix = type === 'ipv4' ? 32 : 128;
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > maxPrefix) {
    throw new Error(`Invalid exempt IP range: ${entry}`);
  }
  list.addSubnet(address, prefix, type);
}

/**
 * Lee una lista de IPs o rangos separados por comas (`203.0.113.7, 2001:db8::/48`). Un valor
 * inválido es un error de configuración: tira al arrancar, no se ignora.
 */
export function parseExemptIps(value: string): string[] {
  const entries = value
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry !== '');
  const probe = new BlockList();
  for (const entry of entries) addRange(probe, entry);
  return entries;
}

export class IpGuard {
  readonly #windows = new Map<string, { readonly start: number; count: number }>();
  readonly #blocked = new Map<string, number>();
  readonly #exempt = new BlockList();

  constructor(
    private readonly config: IpGuardConfig,
    private readonly deps: { readonly now: () => number; readonly logger: InfraLogger },
  ) {
    for (const [address, prefix] of LOCAL_RANGES) {
      this.#exempt.addSubnet(address, prefix, isIPv4(address) ? 'ipv4' : 'ipv6');
    }
    for (const entry of config.exemptIps) addRange(this.#exempt, entry);
  }

  /** Si el IP está bloqueado, sin contar el pedido. Para los pedidos anónimos sin tope propio. */
  check(ip: string): IpGuardDecision {
    const key = this.#keyOf(ip);
    if (key === undefined) return ALLOWED;
    return this.#blockedDecision(key, this.deps.now()) ?? ALLOWED;
  }

  /**
   * Cuenta un pedido del grupo. El que pasa el tope bloquea al IP por `blockMs` y se rechaza, igual
   * que todo lo que siga mientras dure el bloqueo.
   */
  hit(ip: string, group: IpGuardGroup): IpGuardDecision {
    const key = this.#keyOf(ip);
    if (key === undefined) return ALLOWED;
    const at = this.deps.now();
    const blocked = this.#blockedDecision(key, at);
    if (blocked) return blocked;
    this.#prune(at);

    const limit = this.config.limits[group];
    const windowKey = `${group}|${key}`;
    const current = this.#windows.get(windowKey);
    if (!current || at - current.start >= limit.windowMs) {
      this.#windows.set(windowKey, { start: at, count: 1 });
      return limit.max >= 1 ? ALLOWED : this.#block(key, group, at);
    }
    current.count += 1;
    return current.count <= limit.max ? ALLOWED : this.#block(key, group, at);
  }

  /** La clave del IP, o `undefined` si no se limita (apagado, exento o sin un IP válido). */
  #keyOf(ip: string): string | undefined {
    if (!this.config.enabled) return undefined;
    const address = normalizeIp(ip);
    const type = family(address);
    if (type === undefined) return undefined;
    if (this.#exempt.check(address, type)) return undefined;
    return ipRateKey(address);
  }

  #blockedDecision(key: string, at: number): IpGuardDecision | undefined {
    const until = this.#blocked.get(key);
    if (until === undefined) return undefined;
    if (until <= at) {
      this.#blocked.delete(key);
      return undefined;
    }
    return { allowed: false, retryAfterSeconds: Math.ceil((until - at) / 1000) };
  }

  #block(key: string, group: IpGuardGroup, at: number): IpGuardDecision {
    const until = at + this.config.blockMs;
    this.#blocked.set(key, until);
    for (const name of IP_GUARD_GROUPS) this.#windows.delete(`${name}|${key}`);
    const limit = this.config.limits[group];
    this.deps.logger.warn(
      {
        ip: key,
        group,
        max: limit.max,
        windowSeconds: limit.windowMs / 1000,
        blockedUntil: new Date(until).toISOString(),
      },
      'IP blocked after exceeding a rate limit',
    );
    return { allowed: false, retryAfterSeconds: Math.ceil(this.config.blockMs / 1000) };
  }

  #prune(at: number): void {
    if (this.#windows.size > PRUNE_ABOVE) {
      const longest = Math.max(...IP_GUARD_GROUPS.map((g) => this.config.limits[g].windowMs));
      for (const [key, window] of this.#windows) {
        if (at - window.start >= longest) this.#windows.delete(key);
      }
    }
    if (this.#blocked.size > PRUNE_ABOVE) {
      for (const [key, until] of this.#blocked) if (until <= at) this.#blocked.delete(key);
    }
  }
}
