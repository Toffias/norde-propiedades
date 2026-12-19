# ADR 0063: Endurecimiento de la autenticación (límite por IP, 2FA por email y obligatoria para administradores)

- **Estado**: aceptada
- **Fecha**: 2026-12-19
- **Amplía**: ADR 0016 (ingreso con Better Auth) y ADR 0044 (verificación en dos pasos).

## Contexto

- El único límite del login era el rate limit en memoria de Better Auth (5 por minuto en `/sign-in/email`, solo en producción). Sin `trustedProxies`, Better Auth descarta la IP si `X-Forwarded-For` trae más de un valor: alcanzaba con mandar ese header para que el límite no se aplicara. Tampoco bloqueaba: al minuto siguiente se podía seguir probando.
- Los formularios públicos de la web tenían límites propios por IP (ventanas de 10 minutos y de un día), pero ninguno bloqueaba a quien los pasaba. El admin de Payload (editores del sitio) solo tenía el bloqueo de cuenta de Payload.
- La verificación en dos pasos era opcional, solo con app autenticadora, y se desactivaba con la contraseña sola.

## Decisión

### Límite por IP y bloqueo (`IpGuard`, `@norde/infra`)

- **Ventana fija por IP y por grupo**, en memoria de cada proceso (el panel y la web corren en una sola instancia, ADR 0021):

  | Grupo     | Qué cuenta                                                                                    | Tope por defecto |
  | --------- | --------------------------------------------------------------------------------------------- | ---------------- |
  | `login`   | Ingreso al panel y cada paso del segundo factor (`/api/auth/...`), login del admin de Payload | 10 cada 5 min    |
  | `account` | Olvido de contraseña y alta del primer editor del admin de Payload                            | 5 por hora       |
  | `token`   | Blanqueo de contraseña con token (Payload) y confirmación de una suscripción por email        | 5 cada 10 min    |
  | `forms`   | Consulta, favoritos y suscripción a una búsqueda del sitio                                    | 5 por hora       |

- **IPv6 por /64**: es lo que un proveedor le da a un solo cliente.
- **Bloqueo**: el pedido que pasa cualquier tope bloquea a esa IP por 60 minutos en todos los grupos. Mientras dure, los pedidos anónimos protegidos reciben **403** (`IP_BLOCKED`, con `Retry-After`): la API de auth del panel, los formularios y el chat del sitio, y las operaciones de cuenta del admin de Payload. Cada bloqueo queda en el log (`warn`, "IP blocked after exceeding a rate limit") con la IP, el grupo y hasta cuándo.
- **Exentas**: las direcciones locales y privadas (loopback, 10/8, 172.16/12, 192.168/16, link-local, fc00::/7), siempre; por ejemplo, la web cuando llama a los webhooks del panel. Además, las IPs o rangos de `IP_GUARD_EXEMPT_IPS`.
- **IP del cliente**: con `IP_GUARD_TRUST_PROXY=true` (Nginx en el mismo servidor), el último valor de `X-Forwarded-For`, que es el que agrega Nginx; lo anterior lo pudo escribir cualquiera. Sin proxy no se usan esos headers, y sin IP no se limita. Better Auth registra la IP de cada sesión con `trustedProxies` en loopback.
- **Configuración**: todo en el entorno de cada app (`env.ts`), con el interruptor `IP_GUARD_ENABLED`, los minutos de bloqueo y un tope `máximo/segundos` por grupo (`IP_GUARD_LOGIN=10/300`). El rate limit propio de Better Auth queda apagado.
- Los límites que ya tenía cada formulario o el chat siguen: el guard se suma.

### Verificación en dos pasos

- **Dos métodos, uno por usuario**: app autenticadora (TOTP, con códigos de respaldo) o **código por email**. El método no se guarda en una columna: con la app hay un secreto verificado en `two_factors`; con el email, no.
  - El código por email se activa verificando un código que llegó a la casilla (`send-otp` + `verify-otp` desde la sesión). `enable` con `method: 'otp'`, que lo activa sin verificar, se rechaza.
  - Quien usa la app no puede pedir un código por email (`EMAIL_CODE_NOT_ENABLED`): el email no es un atajo para saltear el celular.
- **Código por email** (plugin `twoFactor` de Better Auth, `otpOptions`):
  - Se guarda solo su hash (`storeOTP: 'hashed'`). No se loguea: solo va en el email, y `otp` está en la lista de campos que el logger oculta.
  - Cada intento se cuenta antes de comparar. Agotado el tope (`TWO_FACTOR_EMAIL_MAX_ATTEMPTS`, 5), ni el código correcto sirve: hay que pedir otro.
  - Un solo uso: se consume al verificar. Vence a los `TWO_FACTOR_EMAIL_CODE_MINUTES` (10).
  - Siguen los topes del desafío de ingreso y el bloqueo de la cuenta de Better Auth (10 códigos incorrectos seguidos, 15 minutos).
- **Obligatoria para los administradores** (rol `admin`, regla `mustSetUpTwoFactor` del dominio de `identity`): sin ella, `ResolveSessionActor` arma un actor sin permisos (como con una contraseña temporal) y el panel lo manda a `/verificacion-en-dos-pasos`, donde solo puede activarla o salir. Vale también para el actor del servidor MCP, que se resuelve igual.
- **Cambios protegidos**: desactivarla o regenerar los códigos de respaldo pide, además de la contraseña, el **código vigente** (de la app, uno de respaldo o uno por email) verificado desde la sesión en los últimos 10 minutos. Sirve para un solo cambio. Desde la sesión, 5 códigos incorrectos frenan los intentos por 15 minutos (`TOO_MANY_ATTEMPTS`), porque el plugin no limita los códigos de la app fuera del ingreso. Cambiar de método es desactivar (con el código vigente) y configurar el otro. Con una verificación activa no se configura otra encima. Un administrador no ve "Desactivar", solo "Cambiar método".
- **Aviso y sesiones**: activar, desactivar y regenerar los códigos se avisan por email y cierran las demás sesiones del usuario; queda abierta la que hizo el cambio. Si un administrador le quita la verificación a otro usuario (`ResetUserTwoFactor`), también se cierran sus sesiones.
- **Auditoría**: `user.two-factor-enabled` lleva el método; `user.signed-in` y `user.sign-in-failed` llevan `email-code` como factor cuando corresponde.

## Consecuencias

- Al deployar, todo administrador sin verificación en dos pasos queda en `/verificacion-en-dos-pasos` hasta activarla. El código por email necesita Resend configurado (`RESEND_API_KEY`, `MAIL_FROM_ADDRESS`); sin él, solo sirve la app.
- El usuario del MCP (`MCP_ACTOR_USER_ID`), si es administrador, necesita la verificación activa para que las tools tengan permisos.
- Los bloqueos y contadores viven en memoria: un deploy o un reinicio los limpia, y cada app bloquea por su cuenta (un bloqueo en la web no bloquea el panel). Con más de una instancia habría que pasarlos a la base.
- Si delante de Nginx se pone una CDN o un balanceador, el último `X-Forwarded-For` pasa a ser el suyo: hay que ajustar cómo se toma la IP antes, o todo el tráfico compartiría una IP y se bloquearía junto.
- Los e2e del panel activan la verificación del administrador por la pantalla obligatoria, calculando el código TOTP en el test.

## Alternativas descartadas

- **Seguir con el rate limit de Better Auth y configurar `trustedProxies`**: no bloquea, no agrupa IPv6 por /64 y no cubre los formularios ni Payload.
- **Guardar bloqueos en la base**: suma escrituras en cada pedido anónimo para un sistema de una sola instancia por app. Queda para cuando haya varias.
- **Columna con el método elegido**: duplicaría lo que ya dice `two_factors` y pediría una migración.
- **Bloquear todo el sitio público a una IP bloqueada**: haría falta un `proxy.ts` en la web, compartiendo el estado con las rutas; el bloqueo cubre lo que una IP puede abusar (formularios, chat, login).
