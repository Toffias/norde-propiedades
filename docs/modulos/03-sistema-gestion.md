# Módulo 3: Sistema de Gestión (panel de administración)

> Documento de detalle del módulo "Sistema de Gestión" de [diagrama-general.md](../diagrama-general.md).
> Es de **uso interno** del equipo de Norde Propiedades. Resuelve todo lo que no es el blog (el blog se maneja con Payload, ver [02-web-diseno-seo.md](02-web-diseno-seo.md)).

## 1. Objetivo

Un panel interno que sea la **fuente de verdad** del negocio:

- **Propiedades**: venta, alquiler y emprendimientos. Las consumen el sitio web, el agente de IA y los portales.
- **Clientes y oportunidades**, vengan del canal que vengan: WhatsApp, web chat, portales, carga manual.
- **Gestión de alquileres**: contratos, actualizaciones por IPC y avisos.
- **Tasaciones**, reportes, usuarios y auditoría.
- **Bandeja de conversaciones** del agente de IA, para tomar el control humano (ver módulo 1, sección 4.3).

```
          ┌─────────────┐   ┌──────────────┐   ┌───────────────────────────────┐
          │  Sitio web  │   │ Agente de IA │   │ Portales                      │
          │  (módulo 2) │   │  (módulo 1)  │   │ MercadoLibre, Zonaprop,       │
          │             │   │              │   │ Argenprop                     │
          └──────┬──────┘   └──────┬───────┘   └──────────────┬────────────────┘
       lee props │   lee props,    │           publica props, │
                 │   crea clientes │           trae consultas │
                 ▼                 ▼                          ▼
          ┌───────────────────────────────────────────────────────────────────┐
          │                   SISTEMA DE GESTIÓN (API + panel)                │
          │  Propiedades · Clientes · Alquileres · Tasaciones · Reportes      │
          │  Usuarios/roles · Auditoría · Conversaciones · Soporte interno    │
          └───────────────────────────────────────────────────────────────────┘
```

---

## 2. Usuarios, roles y trazabilidad

### 2.1 Gestión de usuarios y roles

Roles propuestos (a validar con Norde):

| Rol                              | Puede                                                                                           |
| -------------------------------- | ----------------------------------------------------------------------------------------------- |
| **Administrador**                | Todo, incluida la gestión de usuarios, la configuración, las integraciones y todos los reportes |
| **Gerente / Broker**             | Ver y editar todo, reasignar clientes, ver reportes. No gestiona usuarios                       |
| **Agente / Asesor**              | Ver todas las propiedades. Editar las suyas. Ver y gestionar **sus** clientes y conversaciones  |
| **Administrativo de alquileres** | Contratos de alquiler, propietarios, inquilinos y actualizaciones                               |

- Los permisos se definen por recurso y acción (ver, crear, editar, borrar, exportar), para poder ajustar roles sin tocar código.
- Login con email y contraseña, con sesión segura, y verificación en dos pasos por app o por email: opcional para cada usuario y obligatoria para los administradores (#113, ADR 0063).

**Implementado (#2, ADR 0016):**

- Los cuatro roles existen como roles de sistema (migración `0002_system_roles`), con permisos por recurso. Un usuario puede tener varios roles, más permisos propios que suman (`grant`) o quitan (`deny`).
- Ingreso en `/ingresar` con email y contraseña:
  - Hasta 5 intentos por minuto por IP.
  - El error no distingue un email inexistente de una contraseña incorrecta.
  - "Recordarme" mantiene la sesión.
- Toda pantalla bajo `(panel)` exige sesión. Un usuario suspendido no puede entrar, aunque tenga la sesión abierta.
- Se auditan el ingreso, el ingreso fallido (contra el usuario, sin guardar el email) y la salida.
- Sin alta pública: los usuarios los da de alta un administrador desde Mi empresa (#3). El primero se crea con `pnpm user:create-admin` (producción) o `pnpm db:seed` (desarrollo, un usuario por rol).
- Sin recupero de contraseña por mail por ahora: la blanquea un administrador.
- El menú lateral se contrae a íconos (la preferencia queda guardada) y en mobile se abre como panel.
- **Alquileres** (`/alquileres`, `rentals:read`) y **Caja** (`/caja`, `cash:read`) ya están en el grupo Comercial, sin contenido: muestran "Sección en desarrollo" a quien tiene el permiso y "No podés ver esta sección" al resto. Así los roles ya definen quién va a verlas; cuando se construyan, el permiso lo chequea su caso de uso.
- El menú (y las secciones de Mi empresa) muestra solo las pantallas que el usuario puede abrir, según el mismo permiso que chequea el caso de uso de cada una (`features/shell/route-access.ts`, #245). Es solo presentación: la autorización la sigue decidiendo el caso de uso. Si igual se entra por URL a una pantalla sin permiso, se ve el encabezado y el aviso "No podés ver esta sección", igual en todas.
- El gerente ve el historial de cambios de todo (`audit:read-others`, migración `0068`), no solo el de lo suyo.

**Implementado (#3, usuarios):**

- **Catálogo de permisos** (`identity/domain/permission-catalog.ts`): los permisos que se pueden asignar, `recurso:acción`, agrupados como en Tokko (Contactos, Propiedades, Emprendimientos, Gerencia, Marketing, Configuración) más Alquileres y Empresa. Incluye los globales relevados en Tokko: cambiar el agente de un contacto, ver contactos de su sucursal o de otras, exportar más de 10 propiedades, edición rápida masiva, publicar en portales, etc. Un test verifica que los permisos sembrados en `0002` existan en el catálogo.
- **Mi empresa → Usuarios** (`/mi-empresa/usuarios`), grilla paginada en el servidor:
  - Activos o suspendidos, búsqueda por nombre o email (sin acentos), orden por nombre, email, último ingreso o alta.
  - **Alta** con nombre, email, teléfono, uno o más roles y una **contraseña temporal** (se puede generar).
  - **Edición** de los datos y los roles. Sin cambios no se audita nada. Nadie cambia sus propios roles, como pasa con los permisos: con eso se podría dar cualquier permiso.
  - **Cambio de sucursal** (#221): los contactos, las oportunidades, las propiedades y los emprendimientos del usuario guardan una copia de su sucursal, que usan los permisos "de su sucursal". Al cambiarla, un job (`identity.user_branch_changed`) mueve por lotes los que siguen en la anterior, también los de la papelera, y lo deja en el historial de cada uno. Las tasaciones y las reservas no se mueven: su sucursal es un dato de la operación, no una copia de la del usuario.
  - **Suspender** cierra sus sesiones abiertas en la misma transacción; nadie se puede suspender a sí mismo. **Reactivar** le devuelve el acceso. Suspender no mueve nada de lo que tiene a cargo: para eso está "Reasignar cartera".
  - **Reasignar cartera** (#248, `users:reassign-portfolio`): una acción de la fila, en cualquier momento (no atada a suspender). Pasa a otro usuario **activo**, y a su sucursal, los contactos de los que es agente (fuera de la papelera), sus oportunidades **abiertas**, y las propiedades (también las unidades) y los emprendimientos que captó (fuera de la papelera). Pide tener todo lo que tiene el usuario de origen, como editarlo.
    - Corre como job (`identity.portfolio_reassignment_requested`): clients y properties pasan cada uno su parte por lotes y la corrida queda en `import_jobs` (`kind = 'user_portfolio'`), que se ve en la campana como "Reasignación de cartera" (origen → destino) con lo que no se pudo pasar. Si el destino deja de estar activo antes de que corra, no se pasa nada y la corrida queda con error.
    - Cada contacto, oportunidad, propiedad y emprendimiento lo registra en su historial a nombre de quien la pidió (`client.reassigned`, `opportunity.reassigned`, `property.producer_changed`, `development.producer_changed`, con la reasignación como correlación). En el usuario queda `user.portfolio_reassigned`. El destino no recibe una notificación por cada uno.
    - Las consultas no tienen agente propio hasta que se asignan (y ahí pasan con su contacto y su oportunidad); el reparto ya saltea a los suspendidos. Las chances por emprendimiento, la guardia y las reglas de consultas no se tocan.
  - **Siempre queda un administrador** (#222): un usuario activo con el rol Administrador y sin ninguno de `roles:update`, `users:update`, `users:suspend` ni `users:permissions` negado a mano. Al último no se lo suspende, no se le saca el rol ni se le niega uno de esos permisos (si dos lo intentan a la vez, el segundo espera y ve el cambio del primero). Al rol Administrador tampoco se le sacan esos cuatro permisos.
  - Contraseña, nombre, email y baja pasan solo por los casos de uso del panel: las rutas equivalentes de Better Auth (`/change-password`, `/update-user`, `/change-email`, `/delete-user`, `/set-password`) están desactivadas.
  - **Blanquear la contraseña**: el administrador pone una temporal y se cierran las sesiones del usuario.
- **Contraseña temporal**: quien entra con una (alta o blanqueo) va a `/cambiar-contrasena` y su sesión no tiene ningún permiso hasta elegir una propia, distinta de la temporal. Lo decide `ResolveSessionActor`, no la pantalla.
- **Cambiar la contraseña propia** cierra las demás sesiones del usuario y deja abierta la del cambio: quien haya entrado con la contraseña vieja o con la temporal no sigue adentro.
- **Asesor por defecto para asignaciones** (#208): un checkbox de la edición del usuario. Recibe los contactos nuevos que entran solos, hoy los que se suscriben a una búsqueda desde la web (§3.4). Lo tiene **como mucho un usuario**: marcar a otro se lo saca al anterior (los dos cambios quedan en su historial). Un usuario suspendido no puede tenerlo y suspenderlo se lo saca. En la grilla aparece como "Asesor por defecto".
- Permisos de cada acción: `users:read`, `users:create`, `users:update` (datos, roles y asesor por defecto), `users:suspend` (suspender y reactivar), `users:reset-password`, `users:reassign-portfolio`.
- Auditoría contra el usuario: `user.created` (nombre, email, teléfono, estado y roles), `user.updated` (solo lo que cambió), `user.suspended`, `user.reactivated`, `user.password-reset` y `user.password-changed` (sin valores: nunca se audita una contraseña ni su hash).
- Se registra el **último ingreso** de cada usuario (hook de sesión de Better Auth).
- Diferencias con Tokko: no hay "empresa" en el usuario (mono-tenant); la sucursal del usuario llega con el ABM de sucursales. La supervisión de ediciones de cartera queda fuera por ahora (pregunta abierta de #3); el 2FA llegó con #113.

**Implementado (#113, verificación en dos pasos, ADR 0044 y ADR 0063):**

- **Dos métodos, uno por usuario**: app autenticadora (TOTP) con 10 códigos de respaldo de un uso, o **código por email**. Plugin `twoFactor` de Better Auth.
- **Obligatoria para los administradores** (rol Administrador). Sin ella, la sesión no tiene permisos y el panel lleva a `/verificacion-en-dos-pasos`, donde solo se puede activar o salir. Las demás personas la activan si quieren.
- **Mi cuenta** (`/mi-cuenta`, desde el menú de la cuenta): cambiar la contraseña y activar la verificación, cambiar de método, generar códigos de respaldo nuevos (solo con la app) o desactivarla (no para los administradores).
  - Activar con la app: contraseña, QR (o la clave para cargarla a mano), el primer código de la app y los códigos de respaldo para copiar o descargar. Hasta confirmar el primer código no queda activa.
  - Activar por email: se manda un código y queda activa al ingresarlo (así se sabe que los emails llegan).
  - Cambiar de método, regenerar los códigos o desactivar piden primero el **código vigente** (de la app, uno de respaldo o uno por email) y después la contraseña. El código vale 10 minutos y para un solo cambio; 5 incorrectos seguidos frenan los intentos 15 minutos. Cambiar de método desactiva el actual y abre la configuración del nuevo.
  - Cada cambio se avisa por email y cierra las otras sesiones.
  - Desactivar pide una sesión de menos de un día.
- **Ingreso**: con la verificación activa, después de la contraseña se pide el código de la app (o uno de respaldo) o el que se manda por email; sin el código no hay sesión.
  - Por email: el código se manda solo al llegar al paso, y se puede pedir otro cada 30 segundos. Vence a los 10 minutos (`TWO_FACTOR_EMAIL_CODE_MINUTES`), sirve una vez y admite 5 intentos (`TWO_FACTOR_EMAIL_MAX_ATTEMPTS`); después hay que pedir otro. Se guarda solo su hash y no se loguea.
  - Quien usa la app no puede pedir el código por email.
  - "No pedir el código en este dispositivo por 30 días".
  - El desafío vence a los 10 minutos o con 5 códigos incorrectos (vuelve a pedir la contraseña); 10 incorrectos seguidos bloquean la cuenta 15 minutos.
- **Recuperación**: si se perdieron el celular y los códigos (o el acceso al email), un administrador con `users:reset-password` le quita la verificación desde Mi empresa → Usuarios (acción de la fila, solo en quien la tiene activa). Se cierran sus sesiones y vuelve a entrar solo con la contraseña; si es administrador, tiene que configurarla de nuevo.
- Auditoría contra el usuario: `user.signed-in` con el factor usado (`secondFactor`: `totp`, `backup-code` o `email-code`), `user.sign-in-failed` con el motivo y el factor, `user.two-factor-enabled` con el método, `user.two-factor-disabled`, `user.two-factor-backup-codes-regenerated` y `user.two-factor-reset`.

**Implementado (límite por IP, ADR 0063):**

- La API de auth (`/api/auth/*`) pasa por un límite por IP antes de Better Auth: el ingreso y cada paso del segundo factor cuentan en el grupo **login** (10 cada 5 minutos, `IP_GUARD_LOGIN`). El panel no tiene alta pública, olvido de contraseña ni verificación de email: la contraseña la blanquea un administrador.
- Quien pasa el tope queda **bloqueado 60 minutos** (`IP_GUARD_BLOCK_MINUTES`): todo pedido a la API de auth desde esa IP recibe 403 (`IP_BLOCKED`) y el login dice "Hubo demasiados intentos desde tu conexión". El bloqueo queda en el log.
- IPv6 se agrupa por /64. Las direcciones locales y privadas nunca se limitan; se pueden sumar IPs o rangos exentos (`IP_GUARD_EXEMPT_IPS`). Detrás de Nginx, la IP es el último valor de `X-Forwarded-For` (`IP_GUARD_TRUST_PROXY`). `IP_GUARD_ENABLED=false` lo apaga.

**Implementado (historial de la cuenta):**

- **Mi cuenta** usa el ancho completo, como el resto de las pantallas: a la izquierda los datos (nombre, email, roles), la contraseña y la verificación en dos pasos; a la derecha, el **historial** de la cuenta.
- El historial es todo lo que hizo quien mira, leído de `audit_log` por autor (`ListMyActivity`, módulo `audit`): altas, ediciones, bajas, cambios de estado, exportaciones, ingresos y cierres de sesión.
  - Timeline agrupado por día de Buenos Aires ("Hoy", "Ayer", "Jueves, 29 de octubre"), de lo más nuevo a lo más viejo, paginado en el servidor (25 o 50 por página).
  - Filtros en la URL: **área** (propiedades, emprendimientos, contactos, oportunidades, tasaciones, cuenta y usuarios, configuración y otros) y **período**. Índices `audit_log (actor_id, occurred_at)` y `(actor_id, entity_type, occurred_at)` (migración 0056).
  - Cada acción nombra la entidad (código y título o nombre) con enlace a su ficha; la oportunidad enlaza a su contacto. Si la entidad está en la papelera, se marca.
  - El diff se muestra con el mismo formato que la pestaña Historial de la ficha (propiedad, contacto, emprendimiento, tasación). Las exportaciones no muestran diff.
  - Cualquier usuario ve el suyo, sin permisos. Si ya no puede leer un área (le cambiaron el rol), la entrada queda sin el nombre de la entidad ni el diff. Los ingresos fallidos no aparecen: los registra el sistema, no el usuario.

**Implementado (#3, roles y permisos):**

- **Mi empresa → Roles** (`/mi-empresa/roles`): grilla paginada con búsqueda y cantidad de usuarios por rol, y su **papelera** (baja lógica, con restaurar).
- **Editor de rol**: nombre, descripción y permisos agrupados como el catálogo. "Todo" en un recurso guarda `recurso:*`, que también cubre las acciones que se agreguen después.
  - Los cuatro roles del sistema no se renombran ni se borran, pero sus permisos se ajustan.
  - Un rol con usuarios no se borra: hay que asignarles otro antes.
  - No puede haber dos roles con el mismo nombre (sin distinguir mayúsculas ni acentos), tampoco contra uno de la papelera.
  - Un cambio de permisos alcanza a todos los usuarios del rol desde su próxima acción (la sesión se arma en cada request).
- **Permisos propios** de un usuario (pestaña del panel lateral del usuario, `/mi-empresa/usuarios?panel=<id>&tab=permissions`): para cada permiso del catálogo, "según sus roles", "permitir" o "denegar". El panel muestra qué le dan ya sus roles. Denegar gana siempre, también sobre un `recurso:*`. Nadie cambia sus propios permisos.
- Permisos: `roles:read`, `roles:create`, `roles:update`, `roles:delete` (borrar, restaurar y ver la papelera) y `users:permissions` (dar o quitar permisos propios, aparte de editar usuarios).
- **Solo se otorga lo que se tiene** (#221). Quien crea o edita un rol, crea un usuario, le cambia los roles o le da permisos propios solo puede sumar permisos que él mismo tiene (un `recurso:*` pide el comodín y cada acción del recurso; levantar un `deny` cuenta como dar). Quitar siempre se puede. Y para editar, suspender, reactivar, blanquear la contraseña o el segundo factor, o cambiar los permisos de un usuario, hay que tener todo lo que ese usuario tiene: con `users:reset-password` no se toca a un administrador. Traer usuarios de Tokko pide además los permisos del rol Agente.
- Auditoría: `role.created`, `role.updated` (con los permisos antes y después), `role.deleted`, `role.restored` contra el rol, y `user.permissions-changed` contra el usuario.
- La migración `0005` suma a los roles de sistema los recursos nuevos del catálogo (seguimientos, archivos, respuestas rápidas, etiquetas y equipos).

**Implementado (#3, reglas de pertenencia, ADR 0017):**

- "Lo suyo", "lo de su sucursal" y "lo de cualquiera" se deciden en el dominio (`identity/domain/ownership.ts`) con el dueño del registro, no solo con el permiso. Cada acción declara qué permiso cubre cada alcance (`OWNERSHIP_RULES`): por ejemplo, ver contactos usa `clients:read` (los suyos), `clients:read-branch` (su sucursal) y `clients:read-all` (todos).
- Un registro sin dueño es "de otros". Un `deny` corta el alcance más amplio.
- Los listados reciben el alcance como filtro (`visibilityFilter`) y lo resuelven en SQL.
- La sesión lleva la sucursal del usuario (`Actor.branchId`).
- Lo aplican los casos de uso de cada módulo a medida que se construyen (#5 a #12). El criterio "un agente sin `clients:export` no exporta" queda para la exportación de #8.

**Implementado (#3, sucursales y equipos):**

- **Mi empresa → Sucursales** (`/mi-empresa/sucursales`): grilla paginada con búsqueda, cantidad de usuarios y papelera.
  - Cada sucursal tiene nombre, dirección, email, teléfono, WhatsApp y logo. Se usan en portales y PDF. El nombre y el WhatsApp son obligatorios. El logo es una URL hasta que exista la subida de archivos.
  - **Contacto en los PDF** (opcional, #175): texto libre de hasta 6 renglones. Si está, las fichas, la vidriera y los informes de la sucursal lo muestran en lugar de la dirección, los teléfonos y el email, y en lugar del texto de Mi empresa.
  - Todo usuario está en una sucursal (obligatoria en su alta y edición). La migración `0036` mandó a la casa central a los que no tenían y les copió el teléfono como WhatsApp a las sucursales sin él. `pnpm user:create-admin` y `pnpm db:seed` crean la casa central si la base no tiene ninguna (el primero pide `--whatsapp`).
  - La primera sucursal es la **casa central**; desde la grilla se puede marcar otra (la anterior deja de serlo).
  - La casa central no se borra, ni una sucursal con usuarios o equipos.
  - "Ver usuarios" abre el panel lateral de la sucursal en la pestaña "Usuarios": sus usuarios activos, paginados. Se cambian de sucursal desde el panel de cada usuario.
- **Sucursal del usuario**: se elige en el alta y la edición con un selector paginado con búsqueda. La usan las reglas de pertenencia.
- **Mi empresa → Equipos** (`/mi-empresa/equipos`): grilla paginada con su sucursal, cantidad de miembros y papelera. Un equipo en la papelera conserva sus miembros.
  - En la pantalla del equipo, los miembros se listan paginados (es el listado de usuarios filtrado por equipo). Se suman con un buscador paginado y se sacan de a uno.
- No puede haber dos sucursales vigentes, ni dos equipos vigentes, con el mismo nombre (sin distinguir mayúsculas ni acentos).
- Permisos: `branches:read/create/update/delete` y `teams:read/create/update/delete`. Los miembros de un equipo se cambian con `teams:update`.

> **Equipos, oculto (#50).** Norde no tiene equipos en Tokko. Con `TEAMS_ENABLED=false` (por defecto) en `apps/gestion`, la pestaña no se muestra, `/mi-empresa/equipos` responde 404 y Roles y Usuarios no ofrecen los permisos `teams:*` (un rol que ya los tiene los conserva).

- Auditoría: `branch.created`, `branch.updated`, `branch.made-main`, `branch.deleted` y `branch.restored`; `team.created`, `team.updated`, `team.deleted`, `team.restored`, `team.member-added` y `team.member-removed` (contra el equipo, con el ID del usuario).

**Implementado (#17, usuarios de Tokko):**

- **Traer usuarios de Tokko** (en Usuarios, con `users:create` y la API key de Tokko configurada; decidido el 2026-10-21: "la copia tiene que quedar tal cual"). Un job (`identity.tokko_users_import_requested`) copia los usuarios de la cuenta de Norde en Tokko, para que los contactos y las propiedades queden a cargo de los mismos agentes. Tarda unos minutos.
  - Los **vigentes** en Tokko (`/user/`) se crean **activos**; los que **ya no están** (agentes de contactos que no son usuarios: se encuentran recorriendo todos los contactos) se crean **suspendidos**: figuran como agentes pero no entran. Uno sin email recibe uno que nunca se entrega (`tokko-<id>@usuarios-tokko.invalid`).
  - Todos con el rol **Agente / Asesor** y la **sucursal principal**, con el celular de Tokko y **sin contraseña**: entran cuando un administrador les blanquea una.
  - "**Libre**" y "**Sin Asignar**" no se copian: en Tokko son bolsas de contactos sin agente.
  - Uno que ya está en Norde con el mismo email o el mismo nombre no se crea ni se cambia: se puede volver a traer sin duplicar.
  - Se auditan como `user.imported` (y `user.suspended`), como `system:import`.
  - Cada corrida queda guardada (en espera, en proceso, terminada con el resumen o con error) y se sigue desde las notificaciones de la barra (§9). Queda auditada como `user.tokko_import_finished`.

### 2.2 Trazabilidad de cambios (auditoría)

- Una tabla `audit_log` registra **quién** hizo el cambio, **cuándo**, **sobre qué** entidad e id, **qué acción** (crear, editar, borrar, exportar, iniciar sesión) y el **antes y después** de los campos cambiados.
- En cada ficha (propiedad, cliente, emprendimiento, contrato) hay una pestaña "Historial" que muestra quién cambió qué y cuándo, campo por campo. Por ejemplo: "Camila bajó el precio de venta de USD 120.000 a USD 115.000" o "Camila corrigió la dirección". Los cambios en datos dependientes (fotos, teléfonos, operaciones, etiquetas) aparecen en el historial de la ficha principal.
- `audit_log` guarda las otras entidades por ID (agente, sucursal, contacto, ubicación, propiedad, emprendimiento, tasación, etiquetas, roles). Al mostrar el historial (fichas y Mi cuenta), la consulta junta los IDs de la página, los nombra en lote (`HistoryReferenceNames`, una consulta por tabla) y los devuelve en `references` junto con la página. Se nombran aunque estén en la papelera, sin mirar los permisos de quien ve el historial; lo que ya no existe (un contacto suprimido) se muestra como "(borrado)". Los IDs de cosas sin nombre propio (la reserva, la foto de portada, el PDF) se muestran como lo que pasó ("registrada", "generado") (#247).
- Por ahora todos los usuarios son administradores y ven el historial completo.
- Las bajas son **lógicas** (soft delete): nada se borra físicamente desde el panel, **salvo la supresión de datos de un cliente** (Ley 25.326). Si el cliente lo pide, se borra todo lo vinculado a él, incluido su historial, y queda una constancia sin datos personales.
- Reglas y esquema: `CLAUDE.md` ("Auditoría e historial de cambios") e issue #19.
- Las exportaciones a Excel también quedan registradas, porque contienen datos personales.

---

## 3. Clientes

Se separan dos conceptos:

- **Cliente**: la persona. Es una sola, aunque haya llegado por varios canales.
- **Oportunidad**: cada consulta o interés concreto de ese cliente (por ejemplo, "busca alquilar 2 ambientes en Palermo", o "consultó por la propiedad X en Zonaprop"). Un cliente puede tener varias oportunidades a lo largo del tiempo.

### 3.1 Alta, baja y modificación

**Cliente:**

- **Datos personales**: nombre, apellido, teléfono (formato WhatsApp), email, DNI o CUIT (opcional).
- **Tipo** (puede tener más de uno): comprador, inquilino, propietario vendedor, propietario que alquila, inversor.
- **Canales de contacto**: lista de los canales por los que se comunicó (ver 3.3).
- **Seguimiento**: notas y actividad (historial de interacciones y conversaciones vinculadas).

**Oportunidad:**

- **Cliente** y **canal de origen**: WhatsApp (bot), web chat, formulario web, MercadoLibre, Zonaprop, Argenprop, referido, llamada, oficina. Es **clave para los reportes**.
- **Tipo**: venta, alquiler o tasación (la catalogación del agente de IA).
- **Propiedad consultada** (si la hay) y **búsqueda**: operación, tipo de propiedad, zonas, rango de precio y moneda, ambientes, amenities.
- **Estado**:
  - Nuevo → contactado → visitando → negociando → ganada o perdida.
  - **Aplica a otra inmobiliaria**: Norde no tiene hoy nada para ofrecerle. Lo marca el agente de IA o un asesor, para que el equipo revise si se le puede ofrecer algo de una **inmobiliaria socia**.
- **Próximas tareas**: llamar, visita agendada, etc.

**Vista "Aplica a otra inmobiliaria":**

- Bandeja filtrada con estas oportunidades, para revisarlas periódicamente.
- Campos extra: inmobiliaria socia a la que se derivó, fecha y resultado (derivada, sin opciones, volvió a Norde).
- Si más adelante entra stock que coincide con su búsqueda, la oportunidad puede volver a "nuevo".

### 3.2 Asignado a un agente

- Cada oportunidad (y por defecto el cliente) tiene un **agente responsable**.
- La asignación automática de las consultas de portales y de la web va por reglas (canal, operación, tipo, zona, propiedad, emprendimiento) con reparto ponderado entre agentes (#10, etapa 3). Siempre se puede reasignar a mano.
- El agente asignado recibe un aviso cuando entra una oportunidad nueva o cuando el cliente vuelve a escribir.

### 3.3 Oportunidades cross platform

Se **persisten los clientes junto con el canal por el que se contactaron**, vengan de donde vengan:

| Canal                         | Cómo entra al sistema                                                                                    |
| ----------------------------- | -------------------------------------------------------------------------------------------------------- |
| **WhatsApp**                  | Lo registra el agente de IA (`register_client`), con la conversación vinculada                           |
| **Web chat**                  | Lo registra el agente de IA cuando el visitante deja teléfono o email                                    |
| **MercadoLibre**              | El conector trae las **preguntas y consultas** de los avisos por API                                     |
| **Zonaprop**                  | El conector trae los **contactos** que informa el portal (por API, webhook o mail, según lo que ofrezca) |
| **Argenprop**                 | Igual que Zonaprop                                                                                       |
| Formulario web y carga manual | Formulario de contacto y tasación de la web, o carga desde el panel                                      |

**Unificación del cliente (deduplicación):**

- Cada contacto nuevo se busca por **teléfono normalizado** (formato E.164, por ejemplo +54 9 11 …) y por **email**.
  - Si ya existe, se **agrega el canal** al cliente y se crea una **oportunidad nueva** (o se suma a la que tiene abierta por la misma propiedad).
  - Si no existe, se crea el cliente.
- Si la coincidencia es dudosa (mismo nombre, distinto teléfono), el sistema sugiere "posible duplicado" para que un humano decida si fusionar.

**Modelo de datos:**

- `client_channels`: cliente, canal, identificador en ese canal (teléfono, email, ID de usuario de MercadoLibre, ID de contacto del portal), primera y última interacción.
- `opportunities`: cliente, canal de origen, ID externo (pregunta de MercadoLibre, lead del portal), propiedad, tipo, estado, agente.

**Ficha del cliente:** una **línea de tiempo** con todo lo que pasó en todos los canales. Por ejemplo: "consultó en Zonaprop por la propiedad X → escribió al WhatsApp → chateó en la web".

### 3.3.1 Agenda de contactos en el panel (#8, etapa 1)

La issue #8 se parte en cuatro etapas: (1) agenda base, (2) etiquetas, agenda A–Z, empresas y grupos y unificar contactos, (3) actividad, notas, pestañas con contador, oportunidad en la ficha y buscador de propiedades embebido, (4) importación desde Excel y supresión de datos. Esta sección describe la etapa 1; la 3.3.2, la etapa 2; la 3.3.3, la etapa 3, y la 3.3.4, la etapa 4.

**Grilla** (`/contactos`): Nombre (con tipo de registro y tipos de cliente), Empresa, Teléfono, Celular, Email, Agente, Creación y Última actualización, paginada en el servidor y ordenable por nombre, creación y actualización.

- Cada usuario ve sus contactos, los de su sucursal o todos, según sus permisos (`clients:read`, `clients:read-branch`, `clients:read-all`). Se resuelve en SQL.
- Filtros: texto libre (nombre, teléfono, email, empresa o documento, sin acentos), tipo de cliente, "solo propietarios", agente, sucursal y rangos de creación y actualización. Los filtros por agente y sucursal se ofrecen a quien puede ver los usuarios y las sucursales.
- "Solo propietarios" filtra por tipo de cliente (propietario vendedor o que alquila) hasta que exista el propietario de cada propiedad.

**Alta** (panel lateral, `clients:create`): nombre, tipo de registro (persona, empresa o grupo), teléfonos con tipo y horario de contacto, emails, empresa, tipos de cliente y agente (otro agente pide `clients:reassign`). Antes de crear se buscan duplicados con la misma regla que usan el agente de IA y los portales:

- Mismo teléfono (con o sin el 9) o mismo email, en cualquiera de los teléfonos y emails del contacto: no se crea otro. Se ofrece abrir su ficha o, si está en la papelera, restaurarlo. Si es de un agente que el usuario no ve, se avisa a cargo de quién está, sin su nombre (si no, cualquier teléfono revelaría de quién es).
- Mismo nombre (sin acentos ni mayúsculas) con otros datos: "posible duplicado", que se puede crear igual. Solo se muestran los que el usuario puede ver.
- Si un contacto de la papelera vuelve a escribir por un canal (agente de IA, portal), se restaura solo.

**Ficha** (`/contactos/[id]`): tarjeta con nombre, tipos, agente, teléfono y email principales, y las acciones WhatsApp, llamar, email, cambiar agente (`clients:reassign`) y borrar o restaurar. Secciones editables en línea: teléfonos y emails (el primero de cada lista es el principal), tipos de cliente, datos (tipo de registro, empresa, cargo, web, nacimiento, dirección, país, idioma y documento) y los canales por los que se contactó. Pestaña Historial con quién cambió qué y cuándo.

- Editar los propios pide `clients:update`; los de otros, `clients:update-others`. Cambiar el nombre pide además `clients:rename`.
- Un teléfono o email que ya usa otro contacto no se acepta en la edición.
- **Datos de propietarios**: sin `clients:read-owners`, los teléfonos, emails y documento de un propietario se ven enmascarados (`+54 •••• 9124`) en la grilla, la ficha y la exportación, y no se pueden editar. Tampoco se le puede quitar el tipo de propietario, que es lo que los oculta.

**Papelera** (`?view=trash`, con permiso de borrar): quién borró y cuándo, con restaurar. Los propios con `clients:delete`, los de otros con `clients:delete-others`.

**Exportar a Excel** (`clients:export`): los contactos que cumplen los filtros aplicados, hasta 10.000, armado por lotes. Queda en la auditoría con el actor, los filtros y la cantidad.

### 3.3.2 Etiquetas, agenda A–Z, contactos relacionados y unificar (#8, etapa 2)

**Etiquetas** (`/contactos/etiquetas` y `/contactos/etiquetas/grupos`, con "Editar etiquetas" `tags:update`):

- Grupos de etiquetas (Origen, Alquileres, Colegas) con cuántas etiquetas y cuántos contactos activos tienen. Etiquetas sueltas o dentro de un grupo, con su contador de contactos.
- Crear, renombrar, mover de grupo, borrar y **unificar**: los contactos de una etiqueta pasan a otra (quien tenía las dos queda con una) y la primera se borra. La unificación queda en el historial de la etiqueta de destino y en el de cada contacto que cambió (sus etiquetas de antes y de después); los contactos se recorren por lotes, en la misma transacción. Una etiqueta en uso no se borra; se unifica con otra o se quita de los contactos. Un grupo con etiquetas no se borra.
- En la ficha, la sección Etiquetas se edita con un selector paginado (hasta 50 por contacto). La edita quien puede editar el contacto y queda en su historial.
- Filtros de la agenda: con o sin etiquetas y una etiqueta puntual (en "Más filtros").

**Agenda A–Z** (`/contactos?layout=agenda`): índice alfabético con cuántos contactos hay en cada letra, con los filtros aplicados, y un acordeón. Solo la letra abierta trae sus contactos, paginados en el servidor (nunca la agenda completa). La inicial se toma sin acentos ("Álvaro" va en la A, "Ñandú" en la N) y lo que no empieza con una letra va en "#". La papelera se ve siempre en la grilla. Se suma el filtro por tipo de registro (persona, empresa o grupo).

**Contactos relacionados** (sección de la ficha, paginada):

- Una persona **trabaja en** una empresa; una persona o una empresa **es miembro de** un grupo; cualquier par puede estar **relacionado**, con un detalle libre ("esposa", "contador", "socio").
- La relación la declara un contacto y se ve desde los dos: en la ficha de la empresa aparece "Trabaja en esta empresa: Juan".
- Agregarla pide poder editar el contacto y ver el otro; quitarla, poder editar cualquiera de los dos. Se audita contra el contacto que la declara, con los dos IDs.

**Unificar contactos** (`clients:merge`, desde la tarjeta de la ficha):

- Se elige el otro contacto, se ven los dos lado a lado (datos, agente y lo que cuelga de cada uno) y se elige cuál queda.
- El principal se queda con todo: teléfonos, emails, canales, tipos de cliente, etiquetas, relaciones (las suyas y las que otros declaran hacia el duplicado), oportunidades, actividad, búsquedas guardadas, destacadas, envíos y consultas. Lo que ya tiene el principal manda (nombre, agente, teléfono y email principales, datos cargados); los datos vacíos se completan con los del duplicado. Si los dos tenían destacada la misma propiedad, la del duplicado pasa como quitada.
- El duplicado queda vacío en la papelera, apuntando al principal: no se lista ni se restaura, y su dirección redirige a la ficha del principal.
- Pide poder editar los dos. Un propietario cuyos datos el usuario no ve no se puede unificar.
- La unión respeta las reglas de la ficha: si el principal no puede tener una relación del duplicado (por ejemplo, una empresa no "trabaja en" otra) o juntos pasan el tope de 50 relaciones o de 50 etiquetas, no se unifica y se avisa qué corregir. No se descarta nada en silencio.
- Las relaciones que **otros** contactos declaran hacia el duplicado pasan igual, aunque no encajen con el tipo del principal (alguien que "trabaja en" una empresa que se unifica en una persona): son datos de esos otros contactos. Antes de confirmar, la pantalla avisa cuántas no encajan para revisarlas después.
- Queda en el historial de los dos, con el diff y cuántos registros de cada tipo se movieron. El historial del principal muestra también el del duplicado.
- El mapeo con Tokko pasa al principal en la misma transacción: una reimportación resuelve al contacto que quedó.
- **Lo de los otros módulos también pasa al principal**, al recibir `clients.clients_merged` (en segundos, por el agente):
  - Propiedades: sus reservas, las propiedades de las que es propietario (si los dos eran dueños de la misma, queda uno) y el contacto comercial de los emprendimientos. Cada propiedad y emprendimiento lo deja en su historial (`property.client_merged`, `development.client_merged`).
  - Las conversaciones del agente de IA, con sus mensajes (`conversation.client_merged`).
  - Las tasaciones que pidió el duplicado (`appraisal.client_merged`).
  - Los favoritos de cada usuario: quien tenía a los dos queda con uno (`user.favorites_merged`).
- Las unificaciones anteriores a esto se corrigieron con la migración `0029`, siguiendo las cadenas (un principal que después se unificó a otro).

### 3.3.3 Actividad, notas, oportunidades, destacadas y ofrecer (#8, etapa 3)

La ficha del contacto tiene pestañas en la URL (`?tab=actividad`), cada una paginada en el servidor y con su contador: Detalles, Actividad, Búsquedas, Destacadas, Propietario e Historial. Búsquedas y Destacadas tienen dos tarjetas, una debajo de la otra, cada una con su paginación (la de abajo usa params con prefijo: `oppPage`, `offerPage`, `offerQ`). Los links viejos (`?tab=oportunidades`, `envios`, `ofrecer`, `propiedades`) abren la pestaña nueva.

**Tarjeta**: además de los datos de contacto, la oportunidad abierta más reciente con su estado y cuántas abiertas tiene; desde ahí se le cambia el estado, se cierra o se reasigna (§3.3.6). La estrella marca el contacto como favorito de quien lo mira (`user_favorites`, como las propiedades). "Agregar nota" lleva a la Actividad con el foco en la nota.

**Actividad** (`client_activities`), lo más reciente primero y con filtro por tipo:

- **Notas**: las agrega quien puede editar el contacto; quedan también en su historial.
- **Consultas**: cada oportunidad nueva, o una consulta repetida sobre una abierta, con lo que pidió. Las registra una reacción a `clients.opportunity_created` y `clients.opportunity_request_added`.
- **Conversaciones del agente de IA**: una entrada cuando la conversación queda vinculada al cliente (`conversations.conversation_linked_to_client`).
- **Unificaciones**: queda en el principal, con quién la hizo. La actividad del duplicado pasa al principal.
- **Cambios de estado**: cada cambio de estado o cierre de una oportunidad, con quién lo hizo (§3.3.6).
- **Envíos**, **aperturas** (la primera vez que abre el link) y **reacciones** ("me gusta" / "no me gusta"): los registran los casos de uso de envíos (§3.3.10); las aperturas y reacciones figuran como hechas por el contacto.
- Las entradas que salen de un evento usan el ID del evento (una reentrega no las duplica) y no se auditan aparte: son la proyección de algo que ya quedó registrado.

**Búsquedas**, en dos tarjetas:

- **Búsquedas guardadas**, arriba: con alta, edición, papelera y restauración (§3.3.10).
- **Oportunidades**, abajo: todas las del contacto (abiertas y cerradas), con su estado, origen y agente.

**Destacadas**, en dos tarjetas:

- **Destacadas**, arriba: las propiedades destacadas vigentes, con su coincidencia, su reacción y la columna **Enviada** (Sí / No, con el ícono de email, de WhatsApp o los dos; el tooltip dice la fecha del último envío). Enviar una propiedad la destaca (§3.3.10). Quitar una la deja como quitada (no se borra) y se puede volver a destacar. Una propiedad que ya no está en la cartera queda sin datos.
- **Ofrecer**, abajo: el buscador de la cartera de Norde (texto, operación y tipo) con "Destacar" por fila; la que ya está destacada lo dice. Destacar pide poder editar el contacto y ver la propiedad, y queda en el historial del contacto. Solo la ve quien puede editar el contacto y ver propiedades.

**Propietario**: las propiedades de la cartera de las que es propietario (`property_owners`), desde el módulo properties.

### 3.3.4 Importación desde Excel y supresión de datos (#8, etapa 4)

**Importar** (`/contactos/importaciones`, permiso `clients:import`): el historial de importaciones, paginado y con su estado (En proceso, Listo, Error). "Importar contactos" abre el panel lateral:

1. Se sube un `.xlsx`, un `.xls` (la exportación de contactos de Tokko sale así) o un `.csv`, de hasta 10 MB y 10.000 filas, con los encabezados en la primera fila. El servidor reconoce el formato por el contenido (ADR 0038), lo lee en el momento (no se guarda) y muestra las filas con datos. El navegador no procesa el archivo.
2. Se elige qué columna va con cada dato: ID de Tokko, nombre, tipo de registro, empresa, teléfono, celular, teléfono laboral, otro teléfono, email, otro email, tipos de cliente (separados por coma), cargo, web, dirección, país, número de documento, fecha de nacimiento, agente y etiquetas. Los encabezados conocidos (los de la exportación de contactos, los de la de Tokko y los habituales de una planilla) se proponen solos, con dos valores de ejemplo de cada columna. Hace falta el nombre (o la empresa) y al menos un teléfono o email.
3. Los contactos quedan a cargo de quien importa; elegir otro agente pide `clients:reassign`.
4. La columna del agente pide `clients:reassign` y la de etiquetas, `tags:update`: sin el permiso no se ofrecen ni se proponen.

**Exportación de Tokko** (parte de la migración, #17):

- Un guion (`-`, `---`) es una celda vacía: Tokko lo pone, por ejemplo, en todas las fechas de nacimiento.
- **ID de Tokko**: se guarda como ID externo del contacto (`import_mappings`, origen `tokko`). Al reimportar, una fila con un ID ya importado no se crea de nuevo ("Ya se importó antes"), aunque sus datos hayan cambiado en Tokko; actualizar los contactos ya importados queda para la última corrida antes del corte. Una fila duplicada por teléfono o email queda vinculada a ese ID, y una cuyo contacto pidió la supresión no se vuelve a crear.
- **Agente**: el usuario con ese nombre (sin distinguir mayúsculas ni acentos), también uno suspendido: los contactos de quien ya no está en Tokko quedan a su nombre (por eso conviene traer antes los usuarios de Tokko, §2.1). "Libre" y "Sin Asignar" (bolsas de Tokko) dejan el contacto **sin agente**, en la sucursal de la importación. Si no hay un usuario con ese nombre, el contacto queda a cargo del agente de la importación.
- **Etiquetas**: separadas por `|` (como en Tokko) o por coma. Se busca una etiqueta suelta (sin grupo) con ese nombre y, si no hay, se crea suelta. Se auditan el alta de cada etiqueta y las etiquetas del contacto.
- **Oportunidad** (en Tokko el contacto es la oportunidad): con la columna del estado, cada contacto creado lleva una, también las cerradas. Pide `opportunities:create` y `settings:update` (puede crear motivos de cierre).
  - Nace ya en su estado, sin recorrer las transiciones ni disparar "oportunidad creada": no avisa al equipo, no aplica reglas ni suma actividad. Se audita como `opportunity.imported`.
  - Estado: "Pendiente contactar" → el primer estado activo de Nuevo; "Tomar Accion" → de Contactado; "Cerrado" → de Ganada o Perdida según el motivo.
  - Motivo ("Motivo (nota)"): "Alquilo/Compro con nosotros" → "Compró o alquiló con Norde"; "…con otro" → "Compró o alquiló con otra inmobiliaria"; "Fantasma" → "No respondió"; "Sin seguimiento" → "Dejó de buscar"; "Es Propietario - Tasación exitosa" → "Tasación exitosa" (ganada); el resto o vacío → "Otro" (perdida). Se busca por nombre y, si no existe, se crea. La nota entre paréntesis (y el motivo, si no se conocía) queda como nota de la oportunidad; una de menos de 3 letras o números se descarta.
  - Origen: el primero de la lista, con un canal por portal (Zonaprop, MercadoLibre, Argenprop, Icasas, Properati, OLX, Liderprop, EnBuenosAires y Reporte Inmobiliario); "Sitio Web" → formulario de la web; sin origen o desconocido → Oficina.
  - Tipo: por el motivo ("Alquiló…" alquiler, "Compró…" venta, tasación) y, si no, por las etiquetas ("Tasacion"; "Alquiler" sin "Venta"); el resto, venta.
  - Fechas: "Fecha de creación" es el alta y "Ultima actualización", el último cambio de estado (el cierre, si está cerrada).
  - Un contacto que ya existía (duplicado o importado antes) no suma oportunidad.
- La sucursal y las propiedades destacadas de la exportación no se importan.

Al confirmar se guarda el archivo y un job de `apps/gestion` (`clients.import_requested`, ADR 0021) da de alta cada fila con **la misma regla de duplicados que el alta manual**: si el teléfono o el email ya existe (aunque esté en la papelera), la fila no se importa y el reporte enlaza al contacto que ya estaba. Cada fila va en su propia transacción junto con el avance: si el job se corta, retoma donde quedó, y si el evento llega dos veces no se importa de nuevo.

- Sin nombre ni empresa, sin teléfono ni email, con más de 50 etiquetas, o con un teléfono, email, tipo, fecha o largo inválido, la fila queda en el reporte con el dato que falló. El reporte no guarda datos personales: el número de fila, el motivo, la columna y, si era un duplicado, el ID del contacto.
- Sin nombre pero con empresa, el contacto se crea como empresa.
- Los contactos importados quedan auditados como `system:import`, agrupados por la importación (`correlation_id`). El pedido, el final y el fallo de la importación también se auditan.
- Al terminar se borra el archivo subido, que tiene datos personales.
- La pantalla se refresca sola mientras hay una importación en proceso.

**Suprimir datos** (Ley 25.326, permiso `clients:erase`): en la ficha del contacto, para cuando el cliente pide que se borren sus datos. Pide dos confirmaciones: primero se explica qué se borra y se carga la fecha del pedido; después hay que escribir el nombre del contacto (o `suprimir` si no tiene nombre).

- Se borra físicamente, sin papelera: la ficha con sus teléfonos, emails, canales, relaciones (en los dos sentidos) y etiquetas, las oportunidades, consultas, búsquedas, destacadas, envíos y actividad, y **sus entradas de `audit_log`** (las que lo tienen en `client_ids`). También se suprimen los duplicados que se le habían unificado, porque sus lápidas guardan nombre y datos de la ficha.
- Queda una constancia en `erasure_records` (fecha del pedido, quién la ejecutó, cuándo y el ID suprimido) y una entrada `client.erased` en la auditoría, sin datos personales.
- Los IDs externos del contacto (`import_mappings`) quedan marcados como suprimidos, para que una importación de Tokko no lo vuelva a crear.
- `clients.client_erased` hace que cada módulo borre lo suyo en el agente: las conversaciones del agente de IA con sus mensajes, los vínculos como propietario de una propiedad y como contacto comercial de un emprendimiento (las propiedades quedan), sus reservas (si una estaba activa, la propiedad vuelve a estar disponible; ver §4.9) los favoritos de todos los usuarios y las tasaciones que pidió (ver §6.4).
- Los eventos del outbox solo llevan IDs. Los datos siguen en los backups hasta que rotan: falta documentar el plazo de retención.

### 3.3.5 Estados, motivos de cierre y reglas de oportunidades (#9, etapa 1)

Configuración en **Mi empresa → Oportunidades** (`/mi-empresa/oportunidades`). Cualquiera que puede ver la configuración la ve; para cambiarla hace falta `settings:update`. Alta y edición van en el panel lateral, y el orden se cambia arrastrando (o con el teclado).

**Estados** (ADR 0013): cada estado editable tiene nombre, color y orden, y pertenece a una **categoría fija del dominio**: nueva, contactado, interesado, visitando, negociando, ganada, perdida o aplica a otra inmobiliaria. Norde usa solo las del circuito (§3.3.11). La oportunidad guarda el estado (`stage_id`) y su categoría (`status`); las reglas y los reportes usan la categoría.

- De fábrica hay un estado por categoría (Nuevo, Contactado, Visitando, Negociando, Ganada, Perdida, Aplica a otra inmobiliaria). Norde los renombra, recolorea, ordena o agrega. El orden es el de las secciones de la lista y las columnas del tablero.
- La categoría de un estado no cambia después de crearlo. Hay hasta 30 estados.
- Un estado no se borra: se desactiva y deja de ofrecerse, pero las oportunidades que lo tienen lo conservan. No se puede desactivar el último estado activo de una categoría ni uno que use una regla automática.
- Entre estados de la misma categoría se pasa libremente. Entre categorías valen las transiciones del dominio (`InvalidStatusTransition`).
- A ganada o perdida solo se llega **cerrando con un motivo**. Ganada y perdida son finales.

**Motivos de cierre**: nombre, orden y calificación. Si es **positiva**, la oportunidad queda _ganada_; si es negativa o neutral, _perdida_. Cambiar la calificación no cambia las oportunidades ya cerradas. Hay hasta 50 motivos y tiene que quedar al menos uno activo. De fábrica: Compró o alquiló con Norde (positivo), Compró o alquiló con otra inmobiliaria, Dejó de buscar, No respondió (negativos) y Datos incorrectos o duplicado (neutral).

**Reglas automáticas**: el estado que aplica cada una. Solo se pueden elegir estados activos de categorías abiertas.

- **Al crear**: el estado de una oportunidad nueva (de fábrica, "Nuevo"). Si Norde no tiene stock para ofrecerle, nace en el primer estado de "Aplica a otra inmobiliaria".
- **Al asignar a un agente**, **al reactivar** (una derivada que vuelve a consultar) y **para propietarios**: se configuran acá y se aplican desde la etapa 4.
- **Tras enviar email o WhatsApp**, **tras "me gusta"** y **tras "no me gusta"** (#104): mueven la oportunidad abierta a la que quedó atado el envío. Las aplica el mismo job que las demás, idempotente por evento (`clients.listings_sent`, `clients.listing_reacted`).

**Historial y agente**: cada cambio de estado queda en `opportunity_status_changes` (estado y categoría de origen y destino, quién y cuándo). De ahí sale la **vigencia**, el tiempo en el estado actual. La oportunidad tiene agente y sucursal propios: al crearse hereda los del contacto. La migración pasó cada oportunidad al primer estado de su categoría, le copió el agente y la sucursal del contacto y le dejó su estado actual como primera entrada del historial.

Permisos nuevos de oportunidades, para las etapas siguientes: ver las de su sucursal o las de todas (`opportunities:read-branch` / `read-all`), editar las de otros (`opportunities:update-others`) y cambiar el agente (`opportunities:reassign`).

### 3.3.6 Pipeline de oportunidades en lista (#9, etapa 2)

**Oportunidades** (`/oportunidades`) muestra las oportunidades que el actor puede ver: las suyas, las de su sucursal (`opportunities:read-branch`) o todas (`opportunities:read-all`). La visibilidad usa el **agente y la sucursal de la oportunidad**, no los del contacto. Las de contactos en la papelera no aparecen.

- **Tarjetas por estado**: arriba de la lista, una tarjeta por estado con su total y los filtros aplicados. Se muestran los estados activos y los desactivados que todavía tienen oportunidades. Tocar una filtra la lista a ese estado (`?estado=`); tocarla otra vez lo quita y deja abierta esa sección.
- **Secciones**: un acordeón con una sección por estado, en el orden de Mi empresa, con la cabecera tenida con el color del estado. Hay una sola abierta a la vez (`?stageId=`): trae su primera página y "Ver más" suma la siguiente (paginada en el servidor, sin tocar la URL); tocar su cabecera la colapsa. Sin estado en la URL se abre el primero que tiene oportunidades. "Seleccionar las cargadas" va en la cabecera de la sección abierta, a la izquierda del nombre.
- **Orden**: uno solo para todos los estados, dentro de "Más filtros" (un botón de ícono, con el número de filtros aplicados), en lista y tablero: actualizadas recientemente, más tiempo en el estado (vigencia), creadas recientemente, más antiguas o por contacto (A–Z). Cambiar de sección mantiene el orden.
- **Agente**: sin agente en la URL se ven todas las oportunidades que el actor puede ver, también las sin agente asignado (las que registra el agente de IA). El agente se elige en "Más filtros" (`?agentId=`), solo con `users:read`.
- **Filtros**: texto del contacto (nombre, teléfono, email o documento), categoría, canal de origen, agente de la oportunidad, sucursal, etiqueta del contacto y rangos de creación y de última actualización.
- **Cada fila**: el contacto (con link a su ficha), qué busca, la propiedad por la que consultó, teléfono (enmascarado si es propietario y no se tiene "Ver datos de propietarios"), canal, agente, última actualización, la última nota del contacto y los días en el estado. Atajo a WhatsApp.

**Acciones** (en cada fila y en la tarjeta de la ficha del contacto). El menú ofrece solo lo que el dominio permite desde el estado actual:

- **Pasar a otro estado**: los activos de la misma categoría y los de las categorías a las que se puede pasar. Pide `opportunities:update` sobre la suya, o `opportunities:update-others`.
- **Cerrar**: con un motivo. Solo se ofrecen los motivos que llevan a una categoría alcanzable. Por ejemplo, desde "nueva" no se puede ganar: solo perder. La oportunidad va al primer estado activo de ganada o perdida.
- **Reasignar** (`opportunities:reassign`): cambia el agente de la oportunidad y la pasa a su sucursal, sin tocar el agente del contacto. Se puede dejar sin agente. Una oportunidad cerrada no se reasigna.
- Cada cambio de estado o cierre queda en el historial de estados, en la **actividad del contacto** ("Pasó a…", con el estado anterior y quién lo hizo) y en la auditoría con el diff (`opportunity.status_changed`, `opportunity.closed`, `opportunity.reassigned`). Reasignar emite `clients.opportunity_reassigned`, del que sale la regla "al asignar" en la etapa 4.

**Menú**: Oportunidades muestra cuántas oportunidades **nuevas** (categoría nueva) tiene asignadas quien entra.

**Ficha del contacto**: la tarjeta y las Oportunidades de la pestaña Búsquedas muestran el nombre y el color del estado (la categoría queda en el tooltip). La agenda de contactos suma el filtro **Estado de oportunidad** en Más filtros: los contactos con alguna oportunidad en ese estado.

### 3.3.7 Tablero de oportunidades e historial (#9, etapa 3)

**Tablero** (`/oportunidades?vista=tablero`): el mismo pipeline, con los mismos filtros y el mismo orden, en columnas. "Lista" y "Tablero" se alternan arriba a la derecha; los filtros se mantienen.

- **Columnas**: una por estado, en el orden de Mi empresa (los activos y los desactivados que todavía tienen oportunidades), con su contador. Cada columna trae su primera página (20) y pide la siguiente al llegar al final de su scroll. Ninguna trae más que su página.
- **Tarjeta**: el contacto (con link a su ficha), qué busca, la propiedad por la que consultó, la última nota, los días en el estado y la última actualización. Accesos a **nota**, **historial**, WhatsApp y el menú de acciones de la lista (pasar a otro estado, cerrar, reasignar).
- **Enviar WhatsApp** (el ícono de WhatsApp de la fila o la tarjeta): un modal para escribir el mensaje a mano o desde una **respuesta rápida** (con sus variables), agregar hasta 10 propiedades (va el título y el **link a su ficha pública** en el sitio, debajo del mensaje; tienen que estar publicadas en la web) y elegir si se abre **WhatsApp de escritorio** (`whatsapp://`) o **WhatsApp web**; el navegador recuerda la última elección. Opcional, **"Luego de enviarlo, cambiar estado a"**: los estados a los que puede pasar sin cerrarla. El panel solo arma el link (`ComposeWhatsappMessage`, no guarda nada); el asesor envía el mensaje desde su WhatsApp. A diferencia de los envíos (#104), no lleva link con seguimiento ni marca las propiedades como enviadas. No se ve con los propietarios cuyos datos el usuario no puede ver.
- **Arrastrar** (con el mouse, el dedo o el teclado, desde el ícono de la tarjeta) a otra columna cambia el estado. Mientras se arrastra, las columnas a las que el dominio no deja pasar se ven atenuadas. Si igual se suelta ahí, el servidor lo rechaza (`InvalidStatusTransition`), la tarjeta vuelve a su lugar y se avisa por qué.
- **Soltar en ganada o perdida** abre el diálogo de cierre: solo con los motivos que cierran en esa categoría (positivo gana; negativo o neutral pierde), y la oportunidad queda en ese estado. Si no hay ninguno posible (desde "nueva" no se gana), se avisa y no pasa nada.
- Solo se arrastran las que el actor puede cambiar (las suyas, o todas con `opportunities:update-others`) y que están abiertas.

**Nota de la oportunidad**: se escribe desde la tarjeta. La agrega quien puede cambiar la oportunidad, aunque el contacto sea de otro agente. Queda en el historial de la oportunidad, en la actividad del contacto y en su auditoría (`client.note_added`, con el ID de la oportunidad).

**Historial** (modal, desde la tarjeta): lo que quedó atado a la oportunidad, lo más reciente primero, paginado en el servidor y filtrable por tipo: notas, cambios de estado, consultas, envíos, propiedades vistas, reacciones y conversaciones del agente de IA. Lo ve quien ve la oportunidad. Las notas del contacto que no se escribieron sobre la oportunidad quedan solo en la actividad del contacto.

**Cambios de estado**: desde esta etapa guardan el estado editable de origen y de destino. La actividad (en el historial y en la ficha del contacto) muestra "Pasó a "Visitando"" con el nombre de hoy del estado y "Estaba en…". Las entradas anteriores muestran la categoría.

### 3.3.8 Acciones masivas, reglas automáticas y derivadas (#9, etapa 4)

**Acciones masivas** (en la lista, por sección): se marcan oportunidades de la página, o se eligen **todas las del estado** con los filtros aplicados. "Cambiar…" ofrece:

- **Pasar a otro estado** (abierto y activo) y **cerrar con un motivo**: piden poder editar al menos las suyas.
- **Reasignar** (o dejarlas sin agente): pide `opportunities:reassign`.
- Cada oportunidad se chequea por separado: la que el actor no ve, no puede cambiar, está cerrada o no puede pasar a ese estado desde el que tiene, se saltea. Al terminar se informa cuántas cambiaron, cuántas ya estaban así y cuántas no se pudieron cambiar, por motivo.
- Hasta **100** se hacen al confirmar. Más, y hasta **2.000**, quedan encoladas (`opportunity.bulk_requested` en la auditoría) y las procesa un job, por lotes de 100, **con los permisos de ahora de quien la pidió**. El diálogo muestra el avance; si se cierra, sigue igual. Si el usuario ya no está activo o perdió el permiso, la operación falla sin cambiar nada más.
- Cada cambio queda en el historial, la actividad y la auditoría de su oportunidad, agrupado por la operación (`correlation_id`).
- El email masivo pasa a #11.

**Reglas automáticas** (las de Mi empresa → Oportunidades). Las aplica el sistema al recibir el evento:

- **Al asignar**: cuando una oportunidad pasa a un agente (no cuando queda sin agente).
- **Al reactivar**: cuando una en "Aplica a otra inmobiliaria" vuelve a consultar o se le destaca una propiedad al contacto (§3.3.10).
- **Para propietarios**: cuando nace la oportunidad de un contacto propietario.
- Mueven al estado configurado solo si el dominio lo permite y la oportunidad está abierta; si no, no hacen nada. Cada evento aplica una sola vez, aunque llegue repetido. El cambio queda como hecho por el sistema.

**Derivadas a socias**: se ven con la tarjeta del estado o el filtro de categoría "Aplica a otra inmobiliaria" (no hay una vista aparte). Cada fila muestra a qué socia se derivó, la fecha y el resultado (derivada, sin opciones, volvió a Norde). "Derivación…" en el menú los carga; solo mientras la oportunidad está en esa categoría, y queda auditado (`opportunity.referral_updated`).

### 3.3.9 Bandeja de consultas (#10)

Las **consultas** son los mensajes que llegan de los portales y del formulario de la web. Entran **pendientes** a una bandeja y terminan asignadas a un contacto (existente o nuevo) o en "Borradas". Las del agente de IA (WhatsApp, web chat) también llegan a la bandeja (#45): `RegisterContact` crea el contacto y la oportunidad y además deja la consulta, una por oportunidad (ver "Consultas del agente de IA" abajo).

#10 se construye en cuatro etapas:

1. Ingesta idempotente, bandeja y contador del menú.
2. Deduplicación y asignación manual: coincidencias por teléfono o email, "Asignar a este cliente" o "Crear cliente nuevo", la oportunidad, el aviso al agente y las reglas de estado.
3. Reparto ponderado y reglas de asignación automática. Construidas pero **en pausa** (#48): Norde no usa reglas en Tokko y asigna las consultas a mano.
4. Horario laboral y política fuera de horario. **No se construyó**: solo tiene sentido con reglas. Pasó a #48.

**Ingesta** (`ReceiveInquiry`):

- La ejecutan solo los procesos que reciben consultas (`system:web`, `system:portal-sync`, `system:agent-ia`), con `inquiries:receive`.
- Es **idempotente por canal e ID externo**. Si la misma consulta llega dos veces (un reintento del portal, un doble envío del formulario), se devuelve la que ya estaba y no se escribe nada. También vale con dos entregas simultáneas: el índice único `(channel, external_id)` deja entrar una sola.
- Pide teléfono o email: sin ninguno no hay a quién responder ni con qué deduplicar. El teléfono se normaliza a E.164. Una fecha de recepción futura se toma como ahora.
- **Sucursal**: la de la propiedad consultada, que es la de su captador, hasta que la consulta se asigna. Sin propiedad, queda sin sucursal.
- **Etiquetas automáticas**: el canal y, de la propiedad consultada, sus operaciones, el tipo y el barrio. Se guardan como códigos (`channel:zonaprop`, `operation:sale`, `type:apartment`, `neighborhood:Palermo`) y la bandeja los muestra en palabras.
- Emite `clients.inquiry_received`, que van a tomar el reparto automático y los avisos.

**Bandeja** (`/consultas`):

- **Indicadores de origen**: arriba, una tarjeta por origen con cuántas consultas entraron en el **mes en curso** (hora de Buenos Aires), sin las borradas: MercadoLibre, Zonaprop, Agente de IA web (`web_chat`), Bot de WhatsApp (`whatsapp`) y Otros (el resto de los canales, incluido el formulario de la web). Son solo un recuento: no filtran ni dependen de los filtros (`CountInquiriesBySource`, por el índice `(channel, received_at)`).
- **Estado**: Pendientes, Asignadas o Borradas se eligen en un select, primero en la barra de filtros, con el total de cada uno con los demás filtros aplicados (`?tab=`).
- **Filtros**: canal, propiedad, sucursal y fecha de recepción. Sucursal y fechas van en "Más filtros" hasta pantallas extra anchas.
- Se audita como `inquiry.received` **sin los datos del remitente** (canal, ID externo, fecha, propiedad, sucursal, estado y etiquetas). Mientras no se asigna, la consulta no tiene un contacto con el que suprimirlos.

**Formulario de la web** → `POST /api/webhooks/inquiries/web` en `apps/gestion` (ADR 0021):

- **Body**: JSON con `externalId` (un UUID que la web genera por envío; si reintenta, manda el mismo), `name`, `email`, `phone`, `message` y `propertyId`. Hasta 16 KB.
- **Firma**: header `x-norde-signature: sha256=<HMAC-SHA256 del body crudo>`, con el secreto compartido `INQUIRY_WEBHOOK_SECRET`. Sin esa variable el webhook no se expone.
- **Rate limit**, en memoria del proceso:
  - Por IP, solo los pedidos rechazados (firma inválida o body de más de 16 KB): `INQUIRY_WEBHOOK_RATE_PER_MINUTE` por minuto (60 por defecto). Al llegar, ese IP recibe 429 sin que se lea el body.
  - Las consultas bien firmadas no gastan ese cupo: todas llegan desde el servidor de la web (el mismo IP), y el límite por visitante va en `apps/web`. Tienen un tope total de `INQUIRY_WEBHOOK_SIGNED_RATE_PER_MINUTE` por minuto (600 por defecto), que solo corta un bucle o un secreto filtrado.
- **Respuestas**:
  - 201 si la consulta es nueva, 200 si era un reintento (`{ inquiryId, duplicate }`).
  - 400 si el body no valida.
  - 401 si la firma no es válida.
  - 413 si el body es demasiado grande.
  - 422 si el caso de uso la rechaza (sin teléfono ni email, teléfono o email inválido).
  - 429 si se pasa del límite.
- Se procesa en el momento, no en segundo plano: guardar la consulta es una inserción y la web necesita saber si entró.
- Los conectores de portales (#14) llaman al mismo caso de uso con `system:portal-sync`. Zonaprop ya lo hace (ADR 0029).

**Bandeja** (`/consultas`):

- **Quién**: la ve quien tiene "Ver consultas" (`inquiries:read`): todas las consultas, no solo las suyas. Asignar, borrar y restaurar piden "Administrar consultas" (`inquiries:manage`).
- **Pestañas**: Todas (las no borradas, la de entrada), Pendientes, Asignadas y Borradas, paginadas en el servidor. El filtro de canal ofrece solo los canales activos (WhatsApp, chat y formulario de la web, MercadoLibre y Zonaprop). La más nueva va primero. Son tarjetas arriba de la bandeja con el total de cada una según los filtros aplicados (canal, propiedad, sucursal y fechas); tocar una cambia de pestaña (`?tab=`).
- **Filtros**: canal, propiedad (selector paginado de la cartera), sucursal y fecha de recepción (un rango con calendario; días de Buenos Aires, inclusive). En pantallas anchas van todos en una fila, con "Limpiar"; en las angostas, sucursal y fecha quedan en "Más filtros".
- **Cada tarjeta** pone la propiedad al frente:
  - a la izquierda, la foto de portada con el código (link a la ficha), a la altura de la tarjeta;
  - el título, la operación con su precio y, si los hay, el captador y la sucursal;
  - debajo, el remitente (iniciales, nombre, canal y antigüedad), el email, el celular con acceso a WhatsApp, el mensaje y las etiquetas;
  - las acciones a la derecha (abajo, en mobile).
  - En Asignadas suma el agente y el link al contacto; en Borradas, quién la borró y cuándo.
- **Borrar** la manda a Borradas (`inquiry.deleted`). **Restaurar** la devuelve a pendiente, o a asignada si ya tenía contacto (`inquiry.restored`).
- **Menú**: "Consultas" muestra cuántas hay sin asignar (pendientes, sin las borradas) a quien puede verlas.

**Asignación** (`AssignInquiry`, botón "Asignar" de las pendientes):

- **Coincidencias** (`ListInquiryMatches`): los contactos que comparten el teléfono o el email de la consulta, en cualquiera de los suyos, también los de otros agentes y los de la papelera. Paginadas en el servidor: primero los que coinciden por teléfono, después los activos. Cada una muestra el nombre, el agente, el alta, el último contacto y si coincide por teléfono, por email o por los dos. La ficha se puede abrir solo si el actor puede ver ese contacto.
- **"Asignar a este cliente"**: solo a uno de los que coinciden. Si estaba en la papelera, vuelve a la agenda.
- **"Crear cliente nuevo"**: solo si no coincide ninguno. Es la misma regla del alta manual: no se crean dos contactos con el mismo teléfono o email.
- **Contacto**: se registra con la misma regla que `RegisterContact`. Se suma el canal de la consulta (identificado por el email o, sin él, el teléfono) y se completan los datos que faltan, sin pisar los que tiene. Un teléfono o un email que ya usa **otro** cliente no se le suma (no se le saca a ese cliente): si son la misma persona, se unifican desde el panel.
- **Oportunidad**: se abre una por la propiedad consultada, con el mensaje como nota (hasta 2.000 caracteres), o se suma el pedido a la abierta por lo mismo. Nace en el estado de la regla "al crear".
- **Tipo**: se propone alquiler si la propiedad solo se alquila (también temporario) y compra en el resto de los casos, también sin propiedad. Quien asigna lo puede cambiar.
- **Agente a cargo**: se elige en el diálogo (con `users:read`). Sin elegir, queda el de la oportunidad (el del contacto) o, si nadie la tiene, quien asigna.
  - Si el elegido es otro, la oportunidad se reasigna y corre la regla "al asignar". Por eso un contacto nuevo nace sin agente y pasa al elegido.
  - Un contacto sin agente queda también a su cargo. El agente de un contacto que ya tiene uno no cambia.
  - La consulta pasa a la sucursal del agente; sin agente, conserva la de la propiedad.
- **Aviso al agente y actividad**: los mismos que con cualquier oportunidad nueva o que vuelve a consultar. Los disparan `clients.opportunity_created` y `clients.opportunity_request_added`.
- **Una sola vez**: la fila se bloquea mientras se asigna. Dos asignaciones a la vez, o la misma dos veces, dejan un solo contacto y una sola oportunidad; la segunda recibe "La consulta ya estaba asignada".
- Se audita como `inquiry.assigned` (estado, contacto, oportunidad, agente y sucursal) con el ID del contacto, además de la auditoría del contacto y de la oportunidad. Emite `clients.inquiry_assigned`.
- **Supresión de datos**: al suprimir un contacto se borran también las consultas sin asignar que tienen alguno de sus teléfonos o emails. Las asignadas a él caen con el contacto.

**Asignación conjunta** (`BulkAssignInquiries`, casillas de las pendientes):

- Quien puede asignar marca pendientes de la página (una por una o "Seleccionar las pendientes de la página") y las asigna juntas con "Asignar N consultas". Como mucho una página (100). Al cambiar de página o de filtro, la selección se olvida.
- **Contacto**: cada una va al que comparte su teléfono o su email, el mismo que propone "Asignar" de a una (primero por teléfono, y uno activo antes que uno en la papelera); si no coincide ninguno, se crea uno nuevo. Para elegir otro contacto, se asigna de a una.
- **Agente y tipo**: se eligen una vez y valen para todas, con las mismas reglas que la asignación individual. Sin elegir tipo, cada una lleva el que se propone por su propiedad.
- Cada consulta se asigna en su propia transacción, con su auditoría (`inquiry.assigned`) y sus eventos. Las que no se pueden (ya asignadas, borradas o que ya no están) se saltean y se informan, sin deshacer las demás.

**Reglas de asignación automática** (`/consultas/reglas`, con "Administrar consultas"):

> **En pausa (#48).** Se prenden con `INQUIRY_RULES_ENABLED=true` en `apps/gestion`: muestra la pantalla y su link, y `RouteInquiry` usa las reglas. Apagadas, `/consultas/reglas` responde 404 y una consulta queda pendiente hasta que se asigna a mano, salvo que su emprendimiento derive por chances (§4.1, Emprendimientos; también oculta).

- **Regla**: nombre, condiciones y agentes con su peso (de 1 a 10). Hasta 100 reglas y 20 agentes por regla.
- **Condiciones**: canal, operación de la propiedad, tipo de propiedad, zona (barrios), propiedad y emprendimiento.
  - Una condición vacía es "cualquiera"; sin ninguna, la regla toma cualquier consulta.
  - Con varias, la consulta tiene que cumplir todas. Dentro de cada una alcanza con un valor.
  - Se comparan con las etiquetas automáticas de la consulta y sus IDs. La zona, sin mayúsculas ni acentos.
  - Emprendimiento ya está en el modelo, pero el asistente no ofrece un selector: para repartir las consultas de un emprendimiento se usa su derivación por chances (§4.1). Una consulta por una unidad cuenta como consulta por su emprendimiento.
- **Prioridad**: cada consulta va a la **primera regla activa que cumple**, en orden. Se sube o baja de a un lugar dentro de su pestaña.
- **Activas e inactivas**: una inactiva no toma consultas, pero conserva su lugar y su reparto.
- **Asistente por pasos**: nombre, condiciones, agentes con su peso (con el % que recibe cada uno) y revisión.
- **Reparto ponderado**: un round robin "suave" y determinístico.
  - En cada vuelta de "suma de pesos" consultas, cada agente recibe tantas como su peso, intercaladas. Con A en 2 y B en 1: A, B, A, A, B, A…
  - La regla guarda cuántas repartió (`cursor`), y la fila se bloquea al tomar el turno: dos consultas a la vez no reciben el mismo.
  - Los agentes inactivos se saltean. Si cambian los agentes o sus pesos, el reparto arranca de cero.
- **Al entrar una consulta** (`RouteInquiry`, reacción a `clients.inquiry_received` en `apps/gestion`, como `system:scheduler`):
  - Primero, con `DEVELOPMENT_CHANCES_ENABLED`, la **derivación por chances** de su emprendimiento (o el de la unidad consultada), si tiene agentes; funciona con las reglas apagadas. Si ninguno de sus agentes está activo, sigue con las reglas. Apagada (como hoy), la consulta por un emprendimiento sigue como la de una propiedad.
  - Se asigna como con "Asignar", sin una persona: al contacto que coincide por teléfono o email o, si no hay ninguno, a uno nuevo.
  - **Si el contacto ya tiene un agente activo**, la oportunidad sigue con él y la regla no avanza su reparto. Si no (o si su agente está suspendido), va al agente que toca.
  - **Queda pendiente** si no cumple ninguna regla, si coinciden varios contactos distintos (decide una persona) o si la regla no tiene ningún agente activo.
  - Es idempotente: una consulta que ya no está pendiente no se toca.
  - La auditoría de `inquiry.assigned` suma la regla (`ruleId`) o el emprendimiento (`developmentChances`) que la repartió.
- **Auditoría** de las reglas: `inquiry_rule.created`, `.updated` (con el diff), `.activated`, `.deactivated`, `.moved` y `.deleted` (con todos sus valores).

**Diferencias con Tokko**:

- Las consultas de visitas sin contacto no existen: Calendario está fuera de alcance.
- **Consultas del agente de IA** (#45): cada vez que el agente registra a alguien, `RegisterContact` crea o encuentra el contacto, abre la oportunidad (o suma el pedido a la abierta por lo mismo) y deja la consulta en la bandeja, con canal WhatsApp o Chat de la web, el resumen del agente como mensaje y la oportunidad ya vinculada.
  - Hay **una consulta por oportunidad** (el ID externo es el de la oportunidad): otro pedido por lo mismo no suma otra.
  - Si la oportunidad no tiene agente (contacto nuevo, o sin agente), queda **pendiente**. Asignarla (a mano, por chances o por reglas) le pone agente a **esa** oportunidad, sin sumarle otro pedido. Si la oportunidad se cerró o se asigna a otro contacto, se registra como cualquier consulta.
  - Si la oportunidad ya tiene agente, la consulta entra **asignada** a él (va a "Asignadas"): no hay nada que repartir.
  - El agente necesita `inquiries:receive`. Lo que el agente no pudo registrar (sin teléfono ni email) no llega a la bandeja.
- Las grillas son paginadas en el servidor, también las coincidencias.
- "Crear cliente nuevo" no está disponible si el teléfono o el email ya son de un contacto.
- Cliente y oportunidad están separados: asignar una consulta abre o actualiza una oportunidad del contacto.
- No se conocen las reglas que Norde usa en Tokko: el asistente es genérico y arranca sin reglas.
- El reparto automático respeta al agente que ya tiene el contacto.

### 3.3.10 Destacadas y búsquedas guardadas (#11, etapa 1)

#11 (seguimiento comercial) va en cuatro etapas: (1) destacadas y búsquedas guardadas, (2) envíos por email o WhatsApp con link público, reacciones y las reglas "tras enviar" y "tras me gusta / no me gusta", (3) respuestas rápidas, (4) cruce con el stock, seguimientos automáticos y baja.

**Destacar** una propiedad a un contacto, desde cuatro lugares:

- La tarjeta **Ofrecer** de la pestaña Destacadas de su ficha.
- El **buscador** de propiedades: la acción de la fila o la acción masiva sobre las marcadas (hasta 50; no sobre "todas las que cumplen los filtros").
- **Más acciones** de la ficha de la propiedad.
- Sus **potenciales interesados** (pestaña Contactos de la ficha), con el contacto ya elegido.

Cada destacada guarda:

- **Coincidencia** (0 a 100 %) con la mejor búsqueda guardada del contacto al destacarla. Es la proporción de los criterios que la búsqueda define y la propiedad cumple: operación (si no la tiene, 0 %), tipos, ubicaciones (o una debajo), ambientes mínimos y precio (a consultar u otra moneda no cumple). Todos valen lo mismo y 100 % es coincidir en todo. Sin búsquedas, "Sin búsqueda". No se recalcula después.
- La **oportunidad abierta más reciente** del contacto. Si tiene una, se publica `clients.opportunity_listings_featured` y la regla "al reactivar" puede sacarla de "Aplica a otra inmobiliaria".
- **Auto-envío de novedades** (switch por destacada): queda guardado y auditado; los envíos llegan con la etapa 4.

Por fila: ver la ficha de la propiedad, reservarla (si está disponible y hay `reservations:create`, con el contacto ya elegido y la oportunidad de la destacada; ver §4.9) y quitar la destacada. Marcando varias, **Enviar** las manda juntas (hasta 20).

**Envíos** (#104, etapa 1; ADR 0048). Quien puede editar el contacto le manda una o varias destacadas:

- **Por email**: con la plantilla de Norde (Resend), el mensaje del asesor, una tarjeta por propiedad y el botón al link. Si el email no sale, el envío no queda registrado.
- **Por WhatsApp**: el panel abre el WhatsApp del asesor (`wa.me`) con el mensaje y el link escritos; el asesor lo manda desde ahí. No pasa por el agente de IA.
- Se elige el email o el teléfono entre los del contacto. Solo van propiedades que se ven en el sitio.
- Cada envío es un **link público** `<sitio>/e/<token>`: el token es al azar, se guarda hasheado, no lleva IDs ni datos del cliente, **vence a los 90 días** y se puede **revocar**. La página muestra las propiedades, el nombre del asesor y los botones "me gusta" / "no me gusta"; no se indexa.
- La **apertura** la registra el navegador (la vista previa de WhatsApp o del correo no cuenta). La primera queda en la actividad y en el historial; las siguientes suman al contador.
- Cada **reacción** (se puede cambiar de opinión) queda en la actividad, el historial y la columna Reacción de la destacada, y dispara su regla.
- El envío queda atado a la **oportunidad abierta más reciente** del contacto: es la que mueven las reglas "tras enviar" y "tras me gusta / no me gusta".
- **Enviar también destaca**: las propiedades enviadas que el contacto no tenía destacadas quedan destacadas en la misma transacción (con su coincidencia, su oportunidad y la entrada `client.listings_featured` en el historial). Así la pestaña Destacadas muestra todo lo que se le envió, en su columna **Enviada**. La pestaña Envíos se sacó de la ficha; los envíos siguen en la Actividad y el Historial.

Pendiente de #104: compartir desde la ficha de la propiedad y la vista rápida del emprendimiento (etapa 2) y el email masivo desde Oportunidades (etapa 3).

**Respuestas rápidas** (#105). Plantillas para el mensaje de los envíos, en **Mi empresa → General → Respuestas rápidas**:

- Cada una tiene nombre, asunto (opcional, solo para el email) y mensaje (hasta 1.000 caracteres, lo mismo que el mensaje de un envío).
- **Variables**: `[[nombre_contacto]]`, `[[primer_nombre_contacto]]`, `[[nombre_asesor]]` (quien envía) y `[[nombre_empresa]]`. Se completan al enviar, por email y por WhatsApp. Una variable que no existe no se puede guardar en la plantilla; si el asesor la escribe a mano en el envío, queda como está.
- Grilla paginada en el servidor, por nombre, con búsqueda y pestañas Activas / Inactivas. Alta y edición en un panel lateral.
- Las **inactivas** no se ofrecen al enviar. **Borrar** es físico: queda en la auditoría con todos sus valores, y los envíos que la usaron no cambian (el mensaje se copió al enviarlo).
- Al **enviar**, el asesor elige una (selector paginado con búsqueda, solo las activas): el asunto y el mensaje se completan y los puede ajustar antes de mandar.
- Permisos: administrarlas pide `quick-replies:manage` (Gerencia en Tokko); elegirlas al enviar, poder editar algún contacto (lo mismo que enviar).
- Auditoría con `entity_type = 'quick_reply'`: `quick_reply.created`, `.updated` (solo lo que cambió), `.activated`, `.deactivated` y `.deleted`.

**Diferencias con Tokko**: las reglas de automatización de las respuestas rápidas (por ejemplo, mandar una antes de asignar el agente) no se construyeron: falta confirmar si Norde las usa. La columna `automation` queda en `null`.

**Búsquedas guardadas** (pestaña Búsquedas, en un panel lateral sobre la grilla):

- Nombre (opcional), operación, tipos, ubicaciones del catálogo, moneda con precio desde y hasta, ambientes mínimos y envío automático. Se puede atar a la oportunidad abierta del contacto.
- Borrar las manda a la papelera ("Vigentes / Papelera"); se restauran desde ahí.
- Como mucho 20 vigentes por contacto. Si el contacto se dio de baja de los envíos, el asesor no le vuelve a activar el envío automático. Prender el envío automático pide el permiso de seguimientos automáticos (§3.4).
- **Desde el agente de IA** (WhatsApp y chat del sitio): cuando `register_client` registra a alguien que contó qué busca para comprar o alquilar, la búsqueda queda en el contacto, atada a la oportunidad. Lleva operación, tipo, moneda y precios, ambientes mínimos y las ubicaciones del catálogo que el agente encontró con `search_locations` (el core descarta las que no existen). Si la zona no se encontró, se guarda sin ubicación y con el nombre "Zona a confirmar: <lo que dijo>" para que el asesor la complete. Sin preferencias más allá de la operación, en una tasación o con el contacto en el tope de 20, no se guarda nada y el registro sigue igual. Una por oportunidad: si el cliente vuelve a pedir otra cosa, se reemplazan los criterios y se conservan el nombre que puso el asesor, el envío automático y la frecuencia. Se crea sin envío automático. No se guarda cuando el chat del sitio deja la consulta pendiente de revisión (#221).
- Desde el **buscador**, "Guardar para un contacto" arranca con sus filtros (operación, tipo, moneda y precios). La ubicación del buscador es texto libre: no se copia y se pide elegirla del catálogo.
- Auditoría contra el contacto: `client.saved_search_created`, `.saved_search_updated` (solo lo que cambió), `.saved_search_deleted` y `.saved_search_restored`. Destacar suma la oportunidad a `client.listings_featured`; el switch registra `client.featured_auto_send_changed`.

**Diferencias con Tokko**: la coincidencia es una foto del momento de destacar, con una regla explícita. Las búsquedas tienen papelera y tope por contacto.

### 3.3.11 Circuito de oportunidades, plazos y mapeador de estados (#272)

Norde trabaja las oportunidades con un circuito corto (ADR 0059): el administrador asigna la consulta a un asesor, que la lleva de **Pendiente contactar** a **Contactado**, **Interesado** y **Visita agendada**, o la cierra como **No interesado** (con un motivo de cierre). Esos cinco estados son las pestañas de la lista y las columnas del tablero.

- **Categorías del circuito**: nueva, contactado, interesado, visitando y perdida conservan siempre un estado activo. Negociando, ganada y aplica a otra siguen existiendo (datos de Tokko, reglas viejas), pero pueden quedar sin estados activos. En el alta de un estado solo se ofrecen las del circuito.
- **Plazo por estado**: cada estado abierto puede tener un plazo en horas (de 1 a 720; vacío, sin plazo). De fábrica: Pendiente contactar 24 h, Contactado 48 h, Interesado 24 h. Corre desde el último cambio de estado o la última asignación, lo que sea más reciente; solo para oportunidades con asesor.
- **Vencidas**: cada 15 minutos un job marca las que pasaron el plazo, les avisa **solo al asesor** en la campana ("Venció el plazo de la oportunidad de …") y lo deja en su historial (`opportunity.overdue`). La lista y el tablero las muestran con el badge **Vencida**. Moverla de estado o reasignarla saca la marca y vuelve a correr el plazo.
- **Mapeador de estados** (Mi empresa → Oportunidades → Mapeador de estados, con `settings:update`):
  - **Estados en desuso**: los estados activos fuera del circuito. Cada uno se pasa a un estado del circuito con "Pasar y retirar": el estado queda inactivo apuntando a su reemplazo, y sus oportunidades se mueven en segundo plano (Procesos de la campana). El paso no valida transiciones y reabre las cerradas: por eso Ganada → Interesado reabre las ganadas. Sugerencias: Negociando → Contactado, Aplica a otra → Interesado, Ganada → Interesado.
  - **Estados de Tokko**: la lista de estados que trae la importación de Tokko y a qué estado del panel equivale cada uno, o "Cerrada (según el motivo de Tokko)". Una fila con un estado que no está en la lista queda como problema de la importación. Si el estado elegido fue retirado, se usa su reemplazo. El plazo de lo importado corre desde la importación.
- **Campana**: la primera vez del día (hora de Buenos Aires) que se abre el panel con avisos sin leer, la campana se abre sola en Avisos. Lo recuerda el navegador.
- **Despliegue** (migración `0071`): los estados de fábrica que no se renombraron pasan a Pendiente contactar, Visita agendada y No interesado; se agrega Interesado; los plazos de fábrica se cargan; las oportunidades que ya estaban vencidas quedan marcadas sin avisar.

### 3.3.12 Pantalla Búsquedas (Comercial)

En el menú **Comercial → Búsquedas** (`/busquedas`) el asesor cruza lo que buscan sus contactos con la cartera y les manda propiedades. Se ve con permiso para ver contactos (propios, de la sucursal o todos) **y** propiedades.

- **Filtros** (arriba, en la URL): los criterios de una búsqueda guardada: operación, tipos, ubicaciones, moneda con precio desde/hasta y ambientes (la última opción es "4 o más").
- **Contactos** (grilla de la izquierda): los que el asesor puede ver con al menos una búsqueda guardada **compatible**: misma operación, algún tipo en común, alguna zona en común (una zona cubre sus ancestros y lo que tiene adentro: filtrar por Palermo trae a quien busca en CABA o en Palermo Soho), un rango de precio que se superpone en la misma moneda y un mínimo de ambientes que el filtro alcanza. Lo que la búsqueda no define no la descarta. Quedan afuera las búsquedas borradas o dadas de baja y los contactos en la papelera. Una fila por contacto con su búsqueda más reciente que coincide ("+N" si coinciden más) y **Último envío**: la fecha del último envío de propiedades que recibió por cualquier vía (esta pantalla, su ficha o el resumen automático); "Nunca" si no recibió. Se ordena por contacto, búsqueda o último envío (ascendente, los que nunca recibieron primero).
- **Propiedades** (grilla de la derecha): las **disponibles** que cumplen los mismos filtros, como en el buscador de propiedades.
- **Selección**: se eligen contactos y propiedades con las casillas; la elección se mantiene al cambiar de página o de filtros. Con al menos uno de cada lado se habilitan los envíos (con permiso para editar contactos). Hasta 20 propiedades por envío.
- **Enviar por email**: modal con las propiedades, una respuesta rápida opcional, asunto y mensaje. "Abrir mi correo" abre el correo de la computadora (`mailto:`) con los contactos en **copia oculta** y el cuerpo: el mensaje, cada propiedad con su título y el link a su ficha en la web, y la firma del asesor. El correo lo manda el asesor; el panel no manda nada. Como va a varios, las variables del contacto de la respuesta rápida quedan vacías. Hasta 50 contactos; quedan afuera los que no tienen email, los que el asesor no puede editar y los propietarios cuyos datos no puede ver.
- **Enviar por WhatsApp**: modal con las propiedades, respuesta rápida y mensaje, y un botón "Abrir WhatsApp" por contacto (el navegador no deja abrir varios chats de un clic). Cada uno es un envío como el de la ficha (§3.3.10): link `/e/<token>` que vence, con las variables completas para ese contacto.
- Los dos registran **un envío por contacto** (actividad, oportunidad abierta, destacadas e historial `client.listings_sent`), así se actualiza Último envío. En el envío por email el link del envío no viaja (el correo lleva las fichas de la web): sus aperturas y "me gusta" no se registran.

### 3.4 Cruce de búsquedas con stock (seguimientos automáticos, #106)

Da soporte a las "Oportunidades por mail" del módulo 2. Se construye en dos etapas: (1) el cruce y el permiso, (2) el resumen diario por email y la baja del cliente.

**Cruce** (etapa 1). Un job escucha los cambios de las propiedades y anota lo que hay que mandarle a cada contacto:

- Solo cuenta una propiedad que el sitio muestra (**disponible y publicada en la web**): el envío lleva un link que el cliente tiene que poder abrir.
- **Propiedad nueva**: coincide (§3.3, `matchesSavedSearch`) con una búsqueda con envío automático **guardada antes** de que la propiedad empezara a ofrecerse (pasó a disponible). Lo que ya estaba en el stock no es novedad. Si se publica en la web después de pasar a disponible, cuenta desde que pasó a disponible.
- **Baja de precio**: el precio nuevo de una operación es menor que el anterior, en la misma moneda (un cambio de moneda, una suba o pasar a "a consultar" no se avisan). Coincide con las búsquedas con envío automático de esa operación y con las **destacadas con auto-envío de novedades** de esa propiedad.
- Solo búsquedas vigentes y sin baja del cliente, y destacadas vigentes, de contactos que no están en la papelera.
- **Idempotente**: una propiedad entra una sola vez como nueva por contacto (aunque coincida con dos búsquedas) y cada baja una vez por precio; si vuelve a bajar, es otra baja.
- Cada coincidencia queda en el historial del contacto como cambio del sistema (`client.follow_up_matched`, con la propiedad, el motivo, la búsqueda o destacada y el precio). Unificar contactos las pasa al principal sin repetir; la supresión las borra.

**Permiso "Activar seguimientos automáticos"** (`followups:automatic`, Gerencia → Seguimientos; Administración y Gerencia lo tienen): prender el envío automático de una búsqueda o el auto-envío de novedades de una destacada lo pide. Sin él, el switch se ve apagado y bloqueado; uno que ya está prendido se puede apagar y la búsqueda se puede editar.

**Resumen diario** (etapa 2). Todos los días a las 10 (hora de Buenos Aires) sale un email por contacto con lo que el cruce encontró desde el último:

- Es un envío como los del asesor (§3.3.10): link `/e/<token>` que vence, con aperturas y "me gusta". Queda en la actividad y en los envíos del contacto como "Seguimiento automático", y en su historial (`client.follow_ups_sent`). No se ata a una oportunidad: no mueve el embudo, porque no es el asesor el que contacta.
- Va al email principal del contacto, firmado por su agente (o por Norde si no tiene). Una propiedad que es nueva y además bajó de precio va una sola vez.
- Entran hasta 20 propiedades (lo que entra en un envío), las más viejas primero; las demás salen al día siguiente.
- El asunto y el mensaje son fijos según haya propiedades nuevas, bajas de precio o las dos: no hay plantilla para editar (no hay pantalla de configuración, 2026-10-27).
- Antes de mandar se descarta lo que ya no corresponde (`client.follow_ups_discarded`): la búsqueda se borró, se apagó su envío automático o el cliente se dio de baja; la destacada se quitó o se le apagó el auto-envío; la propiedad dejó de verse en el sitio; el contacto está en la papelera o no tiene email.
- Si el email no sale, no queda nada y se reintenta al día siguiente.

**Baja del cliente** (etapa 2). Cada email automático tiene al pie un link a `/e/<token>/baja`. La página pide confirmar con un botón (los lectores de correo abren los links para revisarlos). Al confirmar, todas las búsquedas del contacto quedan dadas de baja (el asesor no puede volver a prender su envío automático) y se apaga el auto-envío de sus destacadas. Queda en su historial (`client.follow_ups_unsubscribed`). Sirve aunque el link del envío haya vencido.

**Frecuencia** (#208). Cada búsqueda con envío automático tiene su frecuencia: todos los días, cada 3 días, una vez por semana o una vez por mes (las de antes de #208 quedaron diarias; las nuevas del panel arrancan semanales). El resumen sigue corriendo todos los días a las 10 y es un email por contacto, pero las coincidencias de una búsqueda entran solo si nunca se le mandó un resumen o pasaron los días de su frecuencia; si no, esperan (no se descartan). Las bajas de precio de las destacadas entran todos los días. La grilla de búsquedas muestra la frecuencia junto al envío automático.

**Suscripción desde la web** (#208, ADR 0054). En el listado del sitio, "¿No encontraste lo que buscabas?" ofrece "Suscribirme a esta búsqueda": nombre, email y frecuencia (cada 3 días, semanal o mensual; si el buscador no tiene operación, también la operación). Se guarda lo que cruza la búsqueda (operación, tipos, ubicaciones, precio y ambientes mínimos); los otros filtros no, y el formulario lo dice.

- **Doble confirmación**: llega un email con un link a `/suscripcion/<token>` que vence a las 72 horas; la página pide un clic. Hasta confirmar no hay contacto ni búsqueda. Un mismo email puede pedir 3 por día; después no se mandan más emails (la web responde igual).
- Al confirmar, si ya hay un contacto con ese email, la búsqueda se le suma y **mantiene su asesor** (si estaba en la papelera, vuelve). Si no, se registra como contacto nuevo con canal "Formulario web" a cargo del **asesor por defecto** (§2.1); sin asesor por defecto, queda sin agente.
- La búsqueda se llama como la tituló la web ("Departamentos en venta en Palermo, hasta USD 150.000"), con envío automático y la frecuencia elegida. En la grilla dice "Se suscribió desde la web".
- Su asesor recibe un aviso en la campana: "Ana Pérez se suscribió a una búsqueda desde la web", que lleva a la pestaña Búsquedas.
- Las suscripciones que vencen sin confirmar se borran todos los días (guardaban un nombre y un email que nadie confirmó).

**Diferencias con §3.4 original**: a las búsquedas sin envío automático no se le avisa al asesor (Norde no lo pidió, 2026-10-27).

### 3.5 Exportar a Excel

- Exporta el listado con los filtros aplicados a `.xlsx`.
- Requiere un permiso específico y queda registrado en la auditoría.

---

## 4. Propiedades: Venta, Alquiler y Emprendimientos

Las tres comparten el mismo modelo base, con campos específicos según la operación.

### 4.1 Alta, baja y modificación

Campos comunes:

- **Identificación**: código interno, título, descripción, operación (venta / alquiler / alquiler temporario).
- **Tipo**: departamento, casa, PH, terreno, local, oficina, cochera, galpón, depósito. Galpón y depósito son tipos distintos porque Zonaprop los publica en tipos distintos (Bodega-Galpón y Depósito); MercadoLibre los publica en la misma categoría.
- **Ubicación**: dirección, barrio, localidad, provincia y **latitud/longitud** (para el mapa). Opción de mostrar la dirección exacta o aproximada en la web.
- **Precio**: monto, moneda (ARS/USD), expensas, "precio a consultar".
- **Características**: ambientes, dormitorios, baños, cocheras, superficie total y cubierta, antigüedad, orientación, amenities, apto crédito, apto profesional.
- **Multimedia**: fotos (con orden y portada), videos, plano. Los archivos se guardan en el servicio en la nube para imágenes.
- **Estado**: borrador → disponible → reservada → vendida/alquilada, más pausada y dada de baja.
- **Publicación**:
  - "Publicar en web".
  - "**Destacada**", que alimenta los "Destacados" del módulo 2.
  - Portales donde se publica.
- **Relaciones**:
  - Propietario (un cliente de tipo propietario).
  - Agente captador.
  - Tasación de origen, si la hay.

**Emprendimientos** (desarrollos en pozo o en construcción, #7):

- Cada unidad es una **propiedad con `developmentId`**: tiene su tipología, piso, superficie, precio y estado, y reutiliza el buscador, la ficha, la web y los portales. No hay un modelo aparte de unidad.
- **Listado** (`/emprendimientos`, con `developments:read`): grilla paginada en el servidor con código, nombre, tipo, dirección para publicar, estado, estado de obra, fecha de entrega, unidades activas, etiquetas y página web. Búsqueda por código, nombre, dirección o desarrollista; filtros por estado, tipo y estado de obra, y por **precio** y **ambientes** de las unidades (#270): quedan los emprendimientos con alguna unidad activa que cumpla los dos a la vez (precio de alguna de sus operaciones, en la moneda elegida; ambientes 1, 2, 3 o "4 o más"). Todos los filtros están a la vista, sin "Más filtros", y el mapa usa los mismos; orden por actualización, nombre, código o entrega. Papelera con restaurar (`developments:delete`).
  - **Vista rápida** (el ojo de cada fila): fotos, estado, estado de obra, unidades y disponibles, servicios y amenities, favorito, "Descargar unidades" (el Excel de unidades) y accesos a la ficha, a sus unidades, a sus archivos y a su página web.
  - **Mapa** (`?layout=map`): los emprendimientos activos con coordenadas del área visible, con los mismos filtros, una capa por estado y como mucho 500 pines (los actualizados más recientemente). El globo enlaza a la ficha.
- **Estados**: "Cargando información" (al crear) y "Comercializando". Se pasa de uno a otro a mano. Solo los que están en "Comercializando" se publican en el sitio (`/emprendimientos`), con sus unidades disponibles y publicadas en la web; ver el módulo 2, sección 7.
- **Alta** en panel lateral (`developments:create`): nombre público, tipo de desarrollo, dirección privada, ubicación del catálogo (obligatoria: las unidades la heredan), coordenadas, dirección para publicar y título para portales (si quedan vacíos, se arman solos), desarrollista y contacto comercial (privados). El código sale de la numeración de Mi empresa. Sin coordenadas, se buscan con la dirección.
- **Ficha** (`/emprendimientos/[id]`): la cabecera muestra la misma foto que el listado (la portada o, si no hay, la primera foto; sin fotos, el ícono), con pestañas:
  - **Detalles**: datos generales, ubicación (con mapa), obra, entrega y financiación (financiado, acepta permuta, escritura inmediata, formas de pago, descripción), servicios y adicionales del catálogo, y etiquetas. Cada sección se edita en el lugar.
  - **Unidades**: el buscador de propiedades filtrado por el emprendimiento, paginado. "Nueva unidad" crea una propiedad en borrador que hereda la dirección privada y la de publicar, la ubicación, las coordenadas, los servicios y adicionales, el captador y la sucursal del emprendimiento; se cargan tipo, ambientes, piso, unidad, superficies, operación y precio. La ficha de la unidad enlaza a su emprendimiento.
  - **Multimedia**: fotos y planos (con orden y portada), videos y recorridos 360, igual que en la ficha de propiedad (§4.8), con las mismas variantes generadas por un job.
  - **Archivos**: documentos del emprendimiento (brochure, reglamento, planos en PDF), con descarga autorizada por el panel.
  - **Derivación**: los agentes que reciben las consultas del emprendimiento, con su peso (ver abajo).
  - **Historial**: la "Actividad" de Tokko (quién cambió qué y cuándo), con filtro por datos, estado, unidades, multimedia y archivos, y etiquetas y derivación.
- **Excel de unidades** (`/emprendimientos/[id]/importaciones`, desde la pestaña Unidades):
  - **Exportar** ("Exportar a Excel" o "Descargar unidades"): las unidades activas con código, piso, unidad, tipo, ambientes, superficies, moneda y precio de cada operación y estado. Al final van columnas solo para leer, como en la planilla de Tokko (dormitorios, baños, toilettes, cocheras, superficie semicubierta, terreno, frente, fondo, expensas y dirección para publicar): la importación no las reconoce, así que el archivo se vuelve a subir tal cual. Unidades son propiedades: hasta 10 alcanza con `properties:export`; más, con `properties:export-bulk`. Se arma por lotes y queda en el historial del emprendimiento (`development.units_exported`, con la cantidad).
  - **Importar** (crear propiedades y editar el emprendimiento): se sube un `.xlsx` (hasta 5 MB y 2.000 filas), la vista previa propone qué columna va con cada dato (reconoce los encabezados de la exportación y los habituales de una lista de precios: "Depto", "Precio", "Moneda") y se puede corregir. La importación corre como job (`properties.unit_import_requested`) y la pantalla muestra el avance.
  - **Clave**: el piso y la unidad dentro del emprendimiento, sin mayúsculas, acentos, espacios, puntos ni "°" ("4° A" = "4A"). Si existe una unidad así, se actualiza; si no, se crea heredando lo del emprendimiento, como "Nueva unidad", con el código de la numeración. Importar dos veces el mismo archivo no duplica unidades.
  - **Qué cambia**: ambientes, superficies, moneda y precio de cada operación (una operación que la unidad no tenía se suma) y estado. Las celdas vacías no borran nada; "Consultar" deja la operación sin precio. El tipo se usa solo al crear. Pasar a "Disponible" respeta `properties:mark-available` de quien importó, y "Reservada" no se elige (la marca una reserva).
  - **Filas con problemas** (no frenan la importación): sin unidad, dos unidades con el mismo piso y unidad, unidad en la papelera, unidad nueva sin tipo o sin operación, operación nueva sin moneda, valor inválido, estado no permitido o sin código de referencia. El reporte muestra la fila, el dato y enlaza a la unidad si existe.
  - **Historial**: la importación queda en el del emprendimiento (`development.units_import_requested`, `development.units_imported` o `development.units_import_failed`, con los totales), y cada unidad creada o actualizada en el suyo como `system:import`, agrupada por la importación. El archivo se borra al terminar.
- **Derivación por chances** (pestaña Derivación; la edita quien puede editar el emprendimiento):

  > **Oculta.** Norde no la usa en Tokko (decisión del 2026-12-08). Se prende con `DEVELOPMENT_CHANCES_ENABLED=true` en `apps/gestion`: muestra la pestaña, la tool `update_development_chances` del MCP y `RouteInquiry` reparte por chances. Apagada, `?tab=derivacion` abre los detalles, los agentes y pesos cargados quedan guardados sin usarse y la consulta por un emprendimiento o una unidad se trata como la de una propiedad: la toman las reglas (si están prendidas) o queda pendiente para asignarla a mano.
  - Hasta 20 agentes activos, cada uno con un peso de 1 a 10 y el % de consultas que le toca. Sin agentes, no deriva.
  - Toma las consultas por el emprendimiento y por cualquiera de sus unidades, antes que las reglas de asignación y aunque estén apagadas (`INQUIRY_RULES_ENABLED`).
  - El reparto es el mismo round robin ponderado de las reglas: con A en 2 y B en 1, A, B, A, A, B, A… El emprendimiento guarda cuántas derivó (`inquiry_route_cursor`) y se bloquea al tomar el turno.
  - Si quien consulta ya tiene agente, la consulta va a él y el reparto no avanza. Los agentes inactivos se saltean; si ninguno está activo, la consulta sigue con las reglas o queda pendiente.
  - Cambiar los agentes, sus pesos o su orden reinicia el reparto y queda en el historial (`development.chances_updated`, con los agentes y pesos antes y después). Un emprendimiento en la papelera no deriva.

- **Fotos en las unidades**: el PDF de una unidad suma, después de las suyas, las fotos del emprendimiento marcadas para el PDF, si "Fotos del emprendimiento en las unidades" está activo en Mi empresa. Se leen del emprendimiento; no se copian.
- **Favoritos**: la estrella de la ficha y de la vista rápida marca el emprendimiento como favorito de quien usa el panel.
- **Permisos**: editar los propios (`developments:update`), los de su sucursal (`developments:update-branch`) o todos (`developments:update-all`), según el captador y su sucursal. Sumar unidades pide además `properties:create`.
- **Borrar**: un emprendimiento con unidades activas no se puede borrar; primero se borran las unidades.
- Auditoría: `development.created`, `development.updated`, `development.status_changed`, `development.tags_changed`, `development.chances_updated`, `development.deleted`, `development.restored`, `development.unit_added` (contra el emprendimiento, con el ID de la unidad) y las del Excel de unidades. El contacto comercial va en `client_ids`. La multimedia y los archivos se registran como en la propiedad (`development.media_added`, `development.cover_changed`, `development.attachment_added`, etc.).
- La galería y los archivos son los mismos casos de uso que en la propiedad, con un **dueño** (propiedad o emprendimiento) que decide los permisos, la papelera y el historial.
- **Pendiente de #7**: "Compartir" llega con #11 y "Difusión" con #14.

### 4.2 Exportar a Excel

Igual que en clientes: con filtros, con permiso y registrado en la auditoría.

### 4.3 Mapa de propiedades

- Vista de mapa en el panel, con los mismos filtros del buscador, una capa por estado y los pines agrupados cuando están cerca (§4.7).
- Proveedor: **Leaflet + OpenStreetMap**, y la dirección se geocodifica con **Nominatim** al dar de alta (ADR 0019).
- El mapa del sitio web puede usar la misma query cuando se construya.

### 4.4 Promociones (modal de la web)

> **Implementado: emprendimiento destacado.** En la ficha de un emprendimiento que se comercializa, "Más acciones" → **Destacar en la web** (y **Quitar de destacado**). Hay uno solo: destacar uno saca al anterior, en la misma transacción (`SetDevelopmentFeatured`, índice único `developments_featured_uq`, migración 0076). Pide `developments:update-all`, porque toca al destacado de otro. Deja de estar destacado si vuelve a "cargando información" o va a la papelera. Las dos acciones quedan en el historial (`development.featured` / `development.unfeatured`) y revalidan la web. La ficha lo muestra con la etiqueta "Destacado en la web". Lo de abajo (promociones con vigencia, imagen propia, unidades y métricas) sigue pendiente.

- Alimenta las "Sugerencias al ingresar" del módulo 2: el modal que ve el visitante al abrir la web.
- **Alta, baja y modificación de promociones**:
  - Qué se promociona: emprendimiento, unidad o propiedad.
  - Imagen del modal (opcional; si no, la portada de la propiedad), título, texto y botón de acción.
  - Vigencia desde y hasta, activo o inactivo, y prioridad (si hay más de una activa).
- Métricas por promoción: vistas, clicks, cierres, y consultas generadas.
- Al guardar, se revalida la web (webhook).

### 4.5 Integraciones con portales

| Portal           | Qué se busca                                                                                                                  |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| **MercadoLibre** | API oficial (OAuth). Publicar, actualizar y pausar avisos de inmuebles, y traer las **preguntas y consultas** como clientes   |
| **Zonaprop**     | API de Open Navent (Norde es integrador): publicar el stock, vincular los avisos de Tokko y traer las consultas por callbacks |
| **Argenprop**    | Igual que Zonaprop: confirmar si hay API o feed XML para inmobiliarias                                                        |

Diseño propuesto:

- Un **conector por portal** con la misma interfaz: `publish`, `update`, `pause`, `unpublish` y `fetchLeads`.
- Una tabla `portal_listings` guarda la relación entre la propiedad, el portal, el ID externo, el estado y el último error.
- La sincronización es **asíncrona**, con una cola de trabajos y reintentos. Los errores se ven en el panel.
  - **Si el portal no respondió (#308).** Difusión indica si el aviso tiene ID externo y entra en la revisión diaria o si se puede reintentar a mano. La fecha del último fallo y el contador de la ficha no permiten saber qué trabajos quedan en la cola. Un alta de MercadoLibre sin confirmar requiere una decisión explícita.
  - **Confirmación de un aviso adicional.** Al publicar pese a una coincidencia o una revisión incompleta, el botón muestra el tipo o plan elegido. Cambiar esa selección descarta la advertencia y requiere volver a revisar antes de confirmar.
- Las consultas que llegan de los portales entran como **oportunidades con canal = portal**, unificadas con el cliente si ya existía (ver 3.3). Esto alimenta los reportes de orígenes.

> Riesgo: el acceso a las APIs de Zonaprop y Argenprop suele requerir un acuerdo comercial o ser partner. Conviene confirmarlo temprano; si no hay acceso, la alternativa es exportar un feed o cargar a mano.

**MercadoLibre primero (#14)**: alta, edición y baja de propiedades y emprendimientos replicadas en ML, y sus consultas en la bandeja. Zonaprop llegó después; el listado por portal está en #114 (abajo). Argenprop, el carrusel y las redes quedan para después. Se construye en cuatro etapas, detrás de `PORTALS_ENABLED` (apagado por defecto). Decisiones técnicas en el ADR 0022.

1. **Cuentas** (hecha):
   - Mi empresa → Portales muestra dos tarjetas: **MercadoLibre · Propiedades** y **MercadoLibre · Emprendimientos**.
   - Son dos cuentas de ML porque la de emprendimientos, con su paquete, no puede publicar avisos comunes. Una misma cuenta de ML no se conecta en las dos.
   - Cada tarjeta permite conectar, reconectar y desconectar por OAuth, y activar o desactivar la cuenta. Solo una cuenta conectada se activa, y desconectar la desactiva y borra sus credenciales. Si la cuenta tiene avisos vivos en ML (publicados, pausados o con error), el diálogo de desconectar pregunta si cerrarlos en ML: sin marcarlo, los avisos quedan publicados en ML y Norde deja de actualizarlos. Al marcarlo, la cuenta se desactiva (no se publica nada nuevo con ella) y un job cierra en ML cada aviso vivo de esa cuenta; en Norde la propiedad o el emprendimiento no cambian, solo su publicación queda dada de baja (con su historial). Cuando ML confirma el cierre de todos, el job desconecta la cuenta. Si ML no responde, el job reintenta; si ML rechaza cerrar alguno, la cuenta sigue conectada y desactivada, el motivo queda en la publicación (y en Logs de errores) y se puede volver a pedir.
   - Las acciones piden `portals:manage`. Ver las cuentas pide eso o `portals:publish`.
   - **Diseño de la pantalla**: una tarjeta a lo ancho por cuenta, con el logo del portal a la izquierda. Sin conectar, la tarjeta propone conectarla. Conectada, muestra la cuenta, cuántas propiedades (o emprendimientos) del sistema están vinculadas a ese portal (con aviso publicado, pausado o con error) y el plan: los créditos (Zonaprop) o los paquetes (MercadoLibre).
   - Lo que se gestiona va en un **panel lateral** ("Gestionar conexión", `?panel=<portal>`): repite los datos de la tarjeta y suma activar, cambiar el código o reconectar, recibir las consultas al instante, vincular avisos y desconectar. Sin `portals:manage`, el panel es de solo lectura ("Ver detalle").
   - Auditoría: `portal_account.connected` y `portal_account.disconnected` (con la cuenta de ML antes y después), y `portal_account.enabled` y `portal_account.disabled`.
2. **Publicar propiedades** (hecha). Decisiones técnicas en los ADR 0024 y 0031.
   - **Pestaña Difusión** de la ficha, con `portals:publish` o `portals:manage` y la función prendida:
     - Arriba, la tarjeta **Sitio web de Norde**: si se muestra en la web ("En la web" o "No se muestra en la web"), el interruptor **Mostrar en la web** y el botón **Ver publicación**, que abre la ficha pública en otra pestaña (solo si se muestra y está configurada `PUBLIC_SITE_URL`).
       - Propiedad: el interruptor es el mismo "Publicar en web" del menú Publicación (pide `properties:publish`); la web la muestra solo mientras está disponible.
       - Emprendimiento: la web lo muestra mientras está "Comercializando", así que el interruptor cambia el estado (con confirmación, porque también pausa o reactiva sus avisos). Además tiene **Destacar en la web** (la ventana de bienvenida; uno solo, pide editar todos los emprendimientos y solo se destaca uno que se comercializa).
     - Una fila por operación de la propiedad (venta, alquiler) en cada cuenta activa.
     - Cada fila muestra el estado (Publicando…, En procesamiento, Pago requerido, Publicada, Pausada, Con error, Dada de baja), el plan (Plata, Oro u Oro Premium; los destacados de antes sin plan, como "Destacado"), el último error, la última sincronización y el botón **Ver publicación**, que abre el aviso en el portal en otra pestaña. Si ML no informa el link del aviso, se arma con su ID (`https://articulo.mercadolibre.com.ar/MLA-…`).
     - Acciones: **Publicar** (eligiendo el plan), **Pausar** y **Reactivar**, **Cambiar plan**, **Sincronizar** y **Dar de baja** (con confirmación).
     - **Planes (ADR 0062):** el plan del aviso es su tipo en ML: Plata, Oro u Oro Premium. El selector muestra cuántos quedan de cada uno en los paquetes de la cuenta ("quedan 59", "no te quedan", "sin límite"); uno sin cupo se ve deshabilitado, salvo el que ya tiene el aviso. Para un aviso nuevo se propone Plata. Si el destaque solo está en un paquete de destaques, el aviso se crea en Plata y después se destaca. Reactivar no consume cupo.
     - Mientras un aviso se publica, la pestaña se refresca sola.
   - **Un aviso por operación**: venta y alquiler son dos avisos (son categorías distintas de ML, y cada uno consume cupo).
   - **Antes de publicar** se revisa:
     - Que la cuenta esté conectada y activa.
     - Que la propiedad esté disponible y la operación tenga precio (sin precio o con "a consultar", no se publica).
     - Que tenga al menos una foto lista y marcada "Mostrar en la web".
     - Que la propiedad tenga sucursal y que esa sucursal tenga WhatsApp de Argentina (+54: ML no toma otros). La propiedad toma la sucursal de su captador al crearse o al cambiar el captador; si no tiene, se pide volver a elegir el captador. La sucursal tiene un **horario de atención** opcional (texto libre, hasta 255 caracteres) que va al aviso como `CONTACT_SCHEDULE`; sin horario, el atributo no se manda. El contacto llega a ML separado como lo manda Tokko: teléfono con país `+54`, área y número; WhatsApp con país `549`, área y número. El área solo se separa en el AMBA (`11`); en el resto queda dentro del número.
     - Que tenga los datos que ML exige por tipo: superficie total y cubierta, ambientes, dormitorios y baños. Las cocheras vacías van como 0.
     - Si falta algo, se dice qué.
   - **Qué datos lleva el aviso** (como los de Tokko): los obligatorios, antigüedad, expensas, orientación, disposición, amoblado, apto profesional, apto crédito y código, más los **servicios, ambientes y adicionales** de la ficha (gas natural, agua corriente, balcón, terraza, pileta, parrilla, seguridad, ascensor, aire acondicionado y el resto que ML tiene). Lo marcado va como "Sí" y lo demás como "No". Las expensas de una vivienda sin el dato van en 0 (la guía de ML las da por obligatorias y así las manda Tokko). También van las bauleras, el tipo de seguridad (24 horas), el piso de la unidad (solo el número, nunca en la dirección) y el frente y el fondo de los terrenos. Además va todo lo que manda Tokko con valor aunque no tenga el dato (sus avisos no se cierran solos): jacuzzi, suite, SUM y salón de fiestas, cisterna, grupo electrógeno, energía solar, canchas (paddle, fútbol, básquet, usos múltiples), playroom, desayunador, recepción, business center, microcine, roof garden y espacios verdes en "Sí" si la ficha tiene ese ítem y en "No" si no; calidad y remate siempre en "No"; superficie de balcón, cantidad de pisos ("Una planta" cuenta 1 en casas y locales), departamentos por piso, número de torre y los impuestos de otros países (valor del condominio, IPTU, estrato social) en 0; el tipo de departamento ("Monoambiente" si tiene un ambiente, si no "Departamento") y el número de departamento con la unidad de la ficha (ML no lo muestra; sin unidad no va). El horario de contacto no se manda: es texto libre y no lo cargamos. Cada categoría de ML acepta datos distintos: lo que no acepta no se manda. Los ítems del catálogo que ML no tiene (o que creó Norde) no se publican en ML.
   - **Fuera de esta etapa:**
     - Las unidades de un emprendimiento se publican con su emprendimiento (etapa 4).
     - El alquiler temporario todavía no se publica: ML pide huéspedes, horarios y estadía mínima, que no cargamos.
   - **Sincronización.** El aviso lo crea un job, y después los cambios de la ficha y de sus fotos llegan solos (si lo que se manda no cambió, no se llama a ML). También los cambios del contacto de la sucursal, del pie de la descripción para portales y de la URL de la ficha en la web: se pide sincronizar todo lo publicado. Según el estado de la propiedad:
     - Reservada o pausada → aviso pausado. Vuelve a disponible → se reactiva.
     - Vendida, alquilada, retirada, borrador o en la papelera → aviso cerrado. Cerrar es definitivo en ML: volver a mostrarlo es "Volver a publicar", un aviso nuevo.
     - Si el aviso ya está publicado y el contenido nuevo no se puede mandar (se sacó la operación, el precio pasó a "a consultar", falta un dato), el aviso **se pausa** con el motivo, para que ML no siga mostrando el precio viejo. Cuando se corrige, se manda y se reactiva.
     - Si ML está revisando el aviso, lo inactivó, espera un pago o lo pausó por moderación, no se intenta activarlo: queda pausado con el motivo hasta que se resuelva en ML.
     - Con plan, el tipo del aviso en ML tiene que ser ese (Oro no es Oro Premium); si ML no deja cambiarlo, el error lo dice en castellano. Sin plan (los destacados de antes), se compara como simple o destacado: un aviso vinculado de Tokko en Oro u Oro Especial ya es destacado y no se pasa a Oro Premium.
     - Un aviso de otra cuenta de ML (vincular o ver sus visitas) dice eso, no que el portal no respondió (#321).
     - Después de crear el aviso se revisa qué guardó ML: si quedó sin descripción, se manda aparte; si no guardó ninguna foto, se vuelven a mandar. Un fallo en esa revisión queda en el log y no deshace el alta. Al editar, si el aviso no tiene descripción, se crea en lugar de reemplazarla.
     - Cada aviso nuevo lleva el ID de la publicación en el campo del vendedor. Si el alta se corta después de que ML creó el ítem, el reintento lo encuentra por ese campo y no publica otro.
   - **Errores.**
     - Si ML rechaza el aviso, el motivo queda en la fila, con el status de ML. Si ML no lo explica, se dice qué significa el status (402: la cuenta no tiene paquete de inmuebles con cupo; 403: no tiene permiso para publicar inmuebles).
     - Si ML no responde, se reintenta solo durante unos 15 minutos. Lo que siga en error por eso se vuelve a pedir en la conciliación diaria.
     - Si ML rechaza las credenciales de la cuenta, la fila pide reconectarla y la tarjeta de Mi empresa → Portales muestra "Pide reconectar". Al reconectar, se vuelve a pedir lo que falló por credenciales.
     - Con avisos publicados, solo se puede volver a conectar **el mismo usuario de ML** (también después de desconectar): con otro, los avisos quedarían apuntando a otro vendedor.
   - **Qué se publica:**
     - El título para portales y la descripción con el pie de Mi empresa → Portales.
     - La dirección para publicar (nunca piso ni unidad), con coordenadas y la ubicación del catálogo (resuelta contra las de ML).
     - Las fotos de la web (con marca de agua si está activa, hasta 30, portada primero).
     - El contacto de la sucursal del captador.
   - **Auditoría** contra la propiedad:
     - Lo que pide el equipo: `property.portal_publish_requested`, `property.portal_pause_requested`, `property.portal_resume_requested`, `property.portal_unpublish_requested` y `property.portal_type_changed`.
     - Lo que pasa en el portal, por `system:portal-sync`: `property.portal_published`, `property.portal_paused`, `property.portal_unpublished` y `property.portal_sync_failed` (con el motivo).
   - **Alta en proceso o impaga (D‑36).** MercadoLibre puede devolver el ID del aviso mientras todavía procesa las fotos o asigna el cupo (`not_yet_active`, o pausado con `picture_download_pending`), o dejarlo esperando un pago (`payment_required`). La publicación guarda el ID igual y queda **En procesamiento** o **Pago requerido**, con el motivo; solo pasa a **Publicada** cuando ML lo muestra `active`. Los reintentos siguen sobre ese ID y no crean otro aviso. Lo mismo vale si al reintentar el alta se encuentra un aviso que ya se había creado. En Difusión, "En procesamiento" cuenta como Publicando y "Pago requerido", como A revisar. Historial: `property.portal_processing` y `property.portal_payment_required`.
   - **Ediciones en conflicto (D‑37).** Si MercadoLibre rechaza una edición con HTTP 409 `item optimistic locking error` (otro cambio del mismo ítem en curso), Norde vuelve a leer el ítem y reintenta, con 0,5 s y 1 s de espera y hasta 3 intentos. Si sigue en conflicto, la sincronización queda para el reintento del job. Cualquier otro 409 se muestra como rechazo. Un alta de resultado incierto (sin respuesta) no se repite a ciegas: el reintento busca primero el aviso por su referencia (`seller_custom_field`) y lo toma si ya se creó.
   - **Control después del alta en MercadoLibre (#309).** Para propiedades, Norde programa dos lecturas del aviso a los 2 y 5 minutos de confirmar el alta o la republicación. Cada control vence al minuto y hace como máximo un GET, sin reintentos ni escrituras en el portal. Si cambió la cuenta o el vínculo, se pausó o cerró el aviso, hay un error de contenido o la publicación ya se actualizó después de la hora prevista, se omite. Solo se refleja una activación o un cierre explícito del aviso y vendedor esperados. Un 404 temprano u otra lectura fallida nunca confirma una baja. Las consultas quedan en Actividad de Mercado Libre y las transiciones en el historial de la ficha. Un cierre observado no identifica quién lo pidió.
   - **Conciliación diaria (2b).** Todos los días a las 6 se lee de MercadoLibre cómo están los avisos publicados (y los que están en procesamiento o con pago requerido), y la fila de Difusión refleja lo que pasó allá:
     - **Vencido, borrado o dado de baja por ML**: queda "Dada de baja", con el motivo ("MercadoLibre venció el aviso: terminó su vigencia."). Volver a mostrarlo es "Volver a publicar".
     - **Pausado por moderación o desde el sitio de ML**: queda "Pausada", con el motivo y la acción que sugiere ML ("Reportada como no disponible. Qué hacer: …", D‑39). Una **pausa preventiva** (`moderation_penalty`: precio inusual, inmueble no disponible) se reactiva desde Norde (D‑38): se corrige lo que pide ML y se toca **Sincronizar**, que intenta activarlo. Si ML todavía no lo deja, sigue pausada con el motivo. Los avisos en revisión (`under_review`) o inactivos no se activan desde Norde: muestran el motivo y qué hacer.
     - **Reactivado en ML**: vuelve a "Publicada". Si el equipo lo había pausado, se vuelve a pausar.
     - Se audita contra la propiedad por `system:portal-sync` (`property.portal_unpublished` o `property.portal_paused`, con el motivo).
     - **Lectura parcial (#306).** Los avisos se leen de a 20 (`/items/bulk`). Si ML responde la tanda pero no informa bien algún aviso (un 403 dentro del 200, que suele ser un aviso de otra cuenta; un aviso que falta en la respuesta; un cuerpo que no se entiende; otro ID u otro código), ese aviso queda como estaba y los demás se aplican igual. Solo un 404 explícito se toma como aviso borrado. La corrida cuenta los no leídos por causa y deja un error "Portal listings reconciliation was partial" en Logs de errores, con hasta 20 IDs. No se reintenta en la misma corrida: se vuelve a pedir al día siguiente, y si se repite todos los días hay que revisar ese aviso (por ejemplo, con `diagnose_portal_listings`).
     - **Al instante** (ADR 0035): MercadoLibre avisa cada cambio de un aviso (tópico `items` de la app). El sistema lee cómo quedó ese aviso y lo refleja enseguida, con la misma regla. La corrida diaria sigue como respaldo.
     - **Latencia del webhook (D‑41).** Cada notificación solo guarda un evento en el outbox, en la misma transacción, y la lectura la hace un job. Se loguea cuánto tardó la respuesta (`elapsedMs`) y cuántas veces la mandó ML (`attempts`); si se pasa de los 500 ms que espera ML, queda una advertencia. Antes de cambiar los tópicos de leads (D‑42) hay que revisar en el portal de desarrolladores de ML qué suscripciones están configuradas y si llegan duplicadas.
   - **Estadísticas de cada aviso** (ADR 0036): en Difusión, cada aviso de MercadoLibre muestra las visitas, preguntas, vistas del teléfono y WhatsApp de los últimos 30 días, y las visitas desde que se publicó. Se leen de MercadoLibre al abrir la pestaña y se guardan 5 minutos. Cada métrica se lee por separado (D‑02): si ML niega una (por ejemplo, un 403 de las visitas), las demás se muestran igual. Si no responde ninguna, la fila lo dice.
   - **Alta, edición y republicación (D‑17, D‑28, D‑32, D‑34).**
     - **Reintentar publicación** después de un alta fallida sin MLA vuelve a revisar la cuenta antes de habilitar el envío. Si hay un aviso de otro sistema para la misma propiedad y operación o la lectura quedó incompleta, se detiene el reintento. También se considera incompleta una búsqueda en la que faltan páginas, se repiten IDs dentro de un mismo estado o cambia el total entre páginas. Si se identifica un único aviso propio por el ID interno exacto en `seller_custom_field`, se sincroniza sobre ese MLA.
     - **Volver a publicar** una propiedad cuyo aviso ML cerró usa `relist` sobre el último aviso cerrado de esa publicación: ML lo vincula con el anterior y, dentro de los 60 días, conserva sus visitas. Después se le manda el contenido de hoy. Si ML no lo deja porque el aviso no se puede republicar, se crea un aviso nuevo. Si responde que **ya se republicó**, no se crea otro (#304): el sucesor existe aunque la búsqueda todavía no lo muestre, así que la publicación queda rechazada con el motivo, para revisarla en ML y vincular el aviso.
     - **Contenido pendiente después del alta (#305).** Después de crear o republicar, el alta revisa lo que guardó ML. Puede pasar que falle el envío del contenido o de la descripción, que no se pueda leer el aviso o que guarde menos fotos de las mandadas. También puede ser un aviso que encontró de un intento anterior. En esos casos el aviso queda con su MLA, pero sin las huellas del contenido y de las fotos, y se pide otra sincronización. Esa sincronización manda todo al mismo aviso con una edición, sin otra alta ni republicación. Si falla, queda el error de siempre y el reintento del job. Si mientras tanto se pausó o se dio de baja, se respeta.
     - Una edición en la que no cambiaron las fotos manda las que ML ya tiene, por su ID, en vez de los links firmados (la publicación guarda una huella de las fotos enviadas, `pictures_hash`). Un aviso vinculado de Tokko manda las fotos de Norde en su primera edición.
     - Pausar y activar mandan también el contacto completo (`seller_contact` con el WhatsApp), que la guía de inmuebles exige en toda actualización desde el 01/10/2026.
     - Con varias Tiendas Oficiales se elige la que declara la categoría del aviso o la de Inmuebles, después la activa.
     - El título se recorta al largo máximo de la categoría (`settings.max_title_length`, D‑27); si ML no lo informa, 200 para propiedades y 140 para emprendimientos.
     - Los atributos de sí o no van con el ID que define ML (`242085` Sí, `242084` No, D‑20).
     - El teléfono de la sucursal se separa en código de área y número según el plan de numeración (también fuera del AMBA, D‑15). El WhatsApp tiene que ser un celular válido de Argentina (+54 9 …): uno inválido o fijo frena la publicación con el motivo (D‑16).
   - **Diagnóstico de avisos** (soporte, solo lectura): la tool `diagnose_portal_listings` del MCP del panel muestra cómo ve MercadoLibre hasta 5 avisos de la cuenta (estado, `sub_status`, tags, tipo, fechas, atributos, tamaños y calidad de fotos, ubicación como la guardó ML (niveles y coordenadas, sin el texto de la dirección), forma de contacto `contact_shape` sin datos personales, largo de la descripción y última moderación), todos los paquetes de la cuenta y el estado de la cuenta para publicar (`account`: tipo de usuario, tags, si puede publicar y si tiene una acción pendiente, sin datos personales). `moderationRead` dice si la moderación se leyó (`found`), si ML informa que no tuvo (`none`) o si no se pudo leer (`failed`). También trae otras lecturas con su status HTTP: por aviso (`probes`: infracciones y tipos de aviso disponibles) y por cuenta (`accountProbes`: las aplicaciones con permiso sobre la cuenta, sus Tiendas Oficiales (`brands`) y los avisos de MercadoLibre al vendedor). No consulta la salud del aviso (`/items/{id}/health` y `/health/actions`), que ML le niega a la aplicación con un 403 por políticas, ni el cupo Plata aparte, que ya sale de los paquetes (#307). Sirve para comparar un aviso que ML cierra con uno que sigue activo. Solo para quien administra portales. Además, la conciliación y el sync dejan en el log el estado, los motivos y las fechas de cada aviso que ML no muestra; en lecturas puntuales (webhooks de `items` o resync) también se loguean la notificación recibida y el paso a `active`. Antes de crear, el alta busca un aviso vivo ya creado para la publicación con los dos parámetros que documenta MercadoLibre (`sku` y `seller_sku`), ignorando los cerrados para no trabar la republicación. Mientras ML descarga las fotos (`picture_download_pending` o `picture_downloading_pending`, pausado o en revisión), una edición no intenta activar el aviso a mano. El alta también deja en el log lo que ML contesta al crear el aviso (estado inicial, vigencia y advertencias). Toda escritura a MercadoLibre queda en el log (método, ruta, respuesta y qué campos llevó, sin su contenido). Si ML rechaza la lectura de un aviso recién notificado, se lo vuelve a pedir directo para no perder su estado.
   - **Cupo de los paquetes (2b).** Las tarjetas de MercadoLibre de Mi empresa → Portales muestran los paquetes activos de la cuenta: nombre, para qué sirven (publicaciones, destaques, emprendimientos), vencimiento y el cupo libre de cada tipo de aviso (Plata, Oro, Oro Premium). Se lee de MercadoLibre en el momento. Sin paquetes, la tarjeta avisa que no se puede publicar.
3. **Vincular los avisos que hoy publica Tokko** (hecha, ADR 0033), sin republicarlos: conservan su antigüedad, sus visitas y sus consultas.
   - **Mi empresa → Portales → Avisos en MercadoLibre** lista los avisos activos de la cuenta de propiedades y después los pausados (marcados "Pausado en MercadoLibre"), con su operación, y propone la propiedad que tiene el código que Tokko cargó en el aviso. Se vincula con un clic. Pasados los 1.000 avisos, el listado sigue con `search_type=scan` (D‑07).
   - Los que no traen código, o están pausados, se vinculan **a mano desde la ficha**, en Difusión, pegando el link del aviso (Tokko lo muestra en cada propiedad).
   - **Un aviso por operación:** el aviso de venta se vincula a la venta de la propiedad y el de alquiler, al alquiler. El aviso queda con el plan que tiene en ML (su tipo de aviso).
   - **Las unidades de los emprendimientos** que Tokko publicó sueltas se vinculan a la unidad, desde su ficha. Se sincronizan como cualquier propiedad. Una unidad no se publica suelta desde el sistema: va con su emprendimiento (etapa 4). Los avisos sueltos conviven con el del emprendimiento.
   - El aviso **queda como lo dejó Tokko** hasta que cambie algo de la propiedad en el sistema; desde ahí lo actualiza el sistema.
   - Antes de vincular en producción hay que apagar la publicación de Tokko en MercadoLibre.
   - Tokko carga el código de la propiedad en el atributo `PROPERTY_CODE` y deja vacío el campo del vendedor (visto con la cuenta real). Se busca primero ahí, y después en el campo del vendedor y en el SKU.
   - **No duplica avisos de Tokko (#199):** antes de publicar una operación, se recorren los avisos activos y pausados de la cuenta (de a 100, leídos en lotes con el multiget: unos pocos pedidos por alta) y se buscan los que tienen el código de la propiedad, de esa operación, y que no son de una publicación del sistema. Si hay, Publicar no crea otro: muestra cada uno (número, operación, simple o destacado, pausado y link), para **vincular** el que corresponde o, como decisión explícita, **publicar un aviso adicional** (queda en el historial). Un aviso de venta no frena el alquiler. Si no se pudo leer la cuenta entera (ML no respondió, el multiget dejó afuera un aviso o la cuenta pasa los 1.000 avisos por estado), no se toma como "no hay": se avisa, y se puede reintentar o **publicar sin revisar**. Vale también para Zonaprop.
4. **Emprendimientos** (hecha, ADR 0034): un aviso por emprendimiento, en la cuenta **MercadoLibre · Emprendimientos**, con las unidades como variaciones.
   - Se publica **a pedido**, desde la pestaña Difusión del emprendimiento, como en Zonaprop pero sin plan. Después se sincroniza solo: cada cambio del emprendimiento o de sus unidades actualiza el aviso, y si no queda ninguna unidad, se pausa.
   - **Qué unidades van:** las disponibles, en venta y con precio, del **tipo más común** entre departamentos, casas, oficinas y lotes (ML solo tiene emprendimientos de esos tipos, y solo en venta). Ese tipo da la categoría. Las cocheras, los locales y las unidades solo en alquiler no entran.
   - **Cada unidad** es una variante con su precio, su nombre (piso y unidad, "Piso 3 · B"; sin ellos, su código), su tipología ("2 ambientes"), sus superficies, ambientes, dormitorios, baños y cocheras, y hasta 3 fotos. Si no tiene fotos, lleva la portada del emprendimiento.
   - **Antes de publicar** se revisa:
     - Que todas las unidades del aviso tengan el precio en la misma moneda.
     - Que cada unidad tenga lo que ML exige para su tipo (se dice qué le falta a cuál).
     - Que haya una foto para cada unidad, la etapa de la obra, el WhatsApp de la sucursal y la ubicación.
   - **El tipo de aviso lo da el paquete de emprendimientos** de la cuenta; no se elige simple o destacado. ML activa ese paquete a pedido, para **un solo emprendimiento** por activación. Sin paquete con cupo, la fila lo dice.
   - **Cotizaciones:** cuando alguien pide la cotización de una unidad, entra a la bandeja como consulta ("Pidió la cotización de una unidad.") con esa unidad.
   - **Pendiente:** confirmar con la cuenta real el tipo de lead de las cotizaciones y que ML tome las fotos de las variantes por link.

**Consultas de MercadoLibre** (hecha, ADR 0032): los contactos de los avisos de las dos cuentas entran a la **bandeja de consultas** con canal MercadoLibre.

- Entran solos **cada 10 minutos**, leídos de MercadoLibre (los de los últimos 2 días; los que ya estaban no se repiten, y de esos no se vuelve a pedir el texto de la pregunta).
- **Al instante**, con las notificaciones de la app de MercadoLibre: se configura en la app la URL `/api/webhooks/portals/mercadolibre` y los tópicos `vis_leads` e `items` (este, para los cambios de los avisos). MercadoLibre avisa y el sistema vuelve a leer de la API. Una ráfaga de avisos se junta en una lectura por minuto.
- Un contacto con el teléfono o el email mal cargado entra igual con el dato válido; el inválido queda escrito al final del mensaje. Solo se descarta si no trae ningún dato válido.
- Entran preguntas (con su texto), WhatsApp, llamadas, pedidos de contacto, visitas y cotizaciones de usuarios con sesión (la de un emprendimiento publicado por el sistema, con su unidad). Los anónimos no traen datos y no entran.
- Si el aviso es del sistema, la consulta queda con su propiedad. Si es de Tokko y todavía no se vinculó, queda con la propiedad cuyo código es la clave interna del aviso (el atributo `PROPERTY_CODE`, donde Tokko carga el código de la propiedad; si falta, el campo del vendedor o el SKU; en una unidad, el último tramo). Las que entraron antes de este cambio quedaron sin propiedad.

**Zonaprop (#14)**: por la API de Open Navent, con las credenciales de integrador de Norde (sin OAuth). Cinco etapas, detrás de `PORTALS_ENABLED`. Decisiones técnicas en los ADR 0026 a 0030 y 0047 (auditoría #162).

1. **Conexión** (hecha):
   - Mi empresa → Portales suma la tarjeta **Zonaprop**. Se conecta con el **código de inmobiliaria**; el sistema lo busca entre las inmobiliarias que Zonaprop asoció a Norde.
   - Un código que no está asociado, o una inmobiliaria bloqueada por Zonaprop, no se conecta y se explica por qué.
   - Conectada, la tarjeta muestra los **créditos disponibles** por plan, leídos de Zonaprop en el momento. Si Zonaprop no responde, se avisa en la tarjeta. Si Zonaprop dice que la inmobiliaria ya no está asociada a Norde (pasa cuando cambia la cuenta de plan), la tarjeta lo dice y pide que la vuelvan a asociar; el rechazo queda en el log. En la ficha, los créditos se recuerdan 2 minutos.
   - Se activa para publicar como las cuentas de ML. Desconectar y volver a conectar la misma inmobiliaria la deja como estaba (activa o no); otra inmobiliaria empieza desactivada. El panel de la cuenta muestra el código de inmobiliaria.
   - La difusión (pestaña, resumen y cuentas) la ve quien tiene **Ver la difusión en portales** (`portals:read`, lo tienen administrador, gerente y agente); publicar sigue pidiendo `portals:publish`. Las publicaciones aparecen en "Míos" de la campanita de quien las pidió.
2. **Publicar propiedades** (hecha):
   - Se publica **a pedido**, desde la pestaña Difusión de la ficha. Después, los cambios de precio, datos, fotos y estado se sincronizan solos, como en ML.
   - **Un solo aviso por propiedad**, con todas las operaciones que tienen precio (consume un crédito). Las operaciones "a consultar" no se publican; sin ninguna con precio, no se publica.
   - Si una propiedad publicada **se queda sin precio** (todas "a consultar"), el aviso pasa a offline con el motivo a la vista, y vuelve online solo cuando tiene precio. Vale también para MercadoLibre.
   - Se elige el **plan** entre los de la cuenta para propiedades (hoy Simple y Home), con los créditos que le quedan a cada uno. No viene uno elegido de antemano. Un plan sin créditos no se puede elegir. Desarrollos home queda para los emprendimientos.
   - Se puede **cambiar el plan** de un aviso publicado: consume un crédito del plan nuevo. **Reactivar** un aviso pausado también consume uno: antes se revisa que queden.
   - Pausar nunca falla por el contenido: si falta algo que Zonaprop exige, se pausa igual y se manda al reactivar.
   - Cambiar el **pie para portales**, el link de la web o el contacto de una **sucursal** actualiza todos los avisos. Las fotos de una unidad actualizan el aviso de su emprendimiento.
   - Las publicaciones que quedan **con error** porque Zonaprop no respondió se vuelven a intentar solas una vez por día. Las que fallaron por falta de créditos, cuando cambia la propiedad o con "Sincronizar".
   - **Conciliación diaria**: a la mañana se lee de Zonaprop si cada aviso está online. Uno que Zonaprop puso offline por su cuenta (plan vencido, calidad, fotos) queda pausado con el motivo, para resolverlo y sincronizar. De paso se guarda el link de los avisos que no lo tenían.
   - **Reservada o pausada**, el aviso pasa a offline en Zonaprop, y vuelve online cuando la propiedad está disponible otra vez. El crédito se usa mientras el aviso está online: offline lo libera. Vendida, alquilada o dada de baja, sale de Zonaprop.
   - Pide **coordenadas** (latitud y longitud): de ahí sale la ubicación en Zonaprop. Las propiedades se ubican en el mapa al guardar la dirección. Sin coordenadas la propiedad se guarda igual, pero la tarjeta Ubicación avisa que los portales las piden.
   - Pide una **descripción de al menos 50 caracteres**: el sistema la exige al guardar cualquier propiedad (las importadas de Tokko la conservan como venga hasta que se edite).
   - **No duplica avisos de Tokko**: si Zonaprop ya tiene online un aviso con la clave interna de la propiedad, Publicar no crea otro: lo muestra para vincularlo o, como decisión explícita, publicar un aviso adicional. Si no se pudieron leer los avisos online, se puede reintentar o publicar sin revisar.
   - La pestaña Difusión se refresca sola un rato al abrirla, después de cada acción y mientras un aviso se pausa, se reactiva o se da de baja. "Sincronizar" sin cambios igual deja la hora de la revisión, y además lee cómo quedó el aviso en el portal: si se cerró o se pausó allá, la publicación lo refleja con el motivo, sin esperar a la conciliación diaria.
   - Galpón se publica como Bodega-Galpón y Depósito como Depósito.
   - La ficha muestra **"Ver en Zonaprop"** con el link del aviso.
   - **Teléfono de contacto**: va en formato nacional, con el 0 del área y sin el 15 (`011 4567-8975`), como lo documenta Zonaprop. En formato internacional lo marca como inválido.
   - **Sandbox**: si el panel usa las credenciales del sandbox de Zonaprop (la URL de su API tiene `sandbox`), Mi empresa → Portales lo marca con "Sandbox" y la pestaña Difusión avisa que es el ambiente de pruebas. Ahí los avisos no se publican en zonaprop.com.ar: en lugar de "Ver en Zonaprop" dice "Aviso de prueba: sin página pública". El listado de avisos online del sandbox tampoco refleja lo que publica el sistema.
   - **Diagnóstico** (soporte, MCP del panel, solo para quien administra portales): `diagnose_zonaprop` lee en vivo hasta 5 avisos (por publicación del sistema o por código de aviso) y, si se pide, la cuenta. Por aviso trae, endpoint por endpoint y con su status HTTP: el aviso como lo guardó Zonaprop (con el largo de la descripción y la cantidad de fotos), su estado (online, offline o en espera, fechas, errores y estado de las imágenes), su calidad, su ID interno, su desempeño y sus mensajes. De la cuenta: créditos por plan, calidad, reputación, callbacks configurados, si la inmobiliaria sigue asociada a la integración y los contactos de los últimos 2 días como los lee la bandeja de consultas (marca los rellenos del portal y los datos que no son válidos, para saber por qué un contacto no entró). Nunca devuelve el token, el valor del header del callback ni datos de personas (contactos, nombres y textos de los interesados quedan "[oculto]", igual que los emails de la inmobiliaria, los teléfonos dentro de un mensaje y las firmas de las URLs de las fotos). En el sandbox, `send_zonaprop_test_lead` pide a Zonaprop una consulta de prueba sobre un aviso, con datos ficticios y la URL y el header de los avisos del servidor (necesita `ZONAPROP_CALLBACK_TOKEN`), para probar que entra a la bandeja; en producción se rechaza.
3. **Vincular los avisos que hoy publica Tokko** (hecha), sin republicarlos: conservan su antigüedad, sus visitas y sus consultas.
   - **Mi empresa → Portales → Avisos en Zonaprop** lista los avisos online de la cuenta, de a una página, y propone la propiedad cuyo código de referencia es la clave interna del aviso. Se vincula con un clic.
   - Los que no coinciden se vinculan **a mano desde la ficha**, en Difusión, pegando el link del aviso.
   - El aviso **queda como lo dejó Tokko** hasta que cambie algo de la propiedad en el sistema; desde ahí lo actualiza el sistema. Usa el plan con el que estaba publicado; si Zonaprop no lo informa, se elige.
   - Los emprendimientos se vinculan aparte (etapa 5). Tampoco se vincula un aviso ya vinculado, ni una propiedad que ya tiene aviso en Zonaprop.
   - Antes de vincular en producción hay que apagar la publicación de Tokko en Zonaprop.
   - **Pendiente:** Zonaprop tiene que habilitar "asociar avisos" para el integrador de Norde. En el sandbox responde que no hay permiso.
4. **Consultas**: los contactos de los avisos entran a la **bandeja de consultas** con canal Zonaprop.
   - Entran solos **cada 10 minutos**, leídos de Zonaprop (los de los últimos 2 días, o desde la última lectura completa si el sistema estuvo caído, hasta 14 días; los que ya estaban no se repiten). Si una persona escribe varias veces por el mismo aviso, entra cada mensaje.
   - La fecha de cada contacto se acepta como texto o como número (el sandbox la manda como número).
   - **Al instante**, si se activan los avisos desde Mi empresa → Portales ("Recibir las consultas al instante"). Zonaprop avisa por cada contacto y el sistema los vuelve a leer de la API.
   - Entran los que traen teléfono o email: mensajes, "que me llamen", visitas, tasaciones y "ver teléfono" o "ver WhatsApp" de usuarios con sesión. Los anónimos sin datos no entran.
   - Sin texto, la consulta dice qué pidió la persona ("Pidió que lo llamen"). Si el aviso es del sistema, la consulta queda con su propiedad. Si es de Tokko y todavía no se vinculó, queda con la propiedad cuyo código es la clave interna del aviso.
   - Un teléfono mal escrito ("4444-5555") no frena la consulta si trae un email válido (ni al revés): entra con el dato válido y el otro queda escrito en el mensaje. Vale para todos los canales.
5. **Emprendimientos** (en curso, ADR 0030): el emprendimiento con todas sus unidades en un aviso de desarrollo.
   - Se publica a pedido desde la pestaña **Difusión** del emprendimiento, con un plan de emprendimientos (hoy Desarrollos home) con créditos.
   - Lleva las unidades **disponibles con precio**. Las reservadas, vendidas, pausadas o "a consultar" no van.
   - Se publica un emprendimiento **Comercializando** con al menos una unidad así. Si vuelve a "Cargando información" o se queda sin unidades, el aviso sale de Zonaprop (libera el crédito). Vuelve solo cuando hay unidades otra vez. En la papelera, se da de baja.
   - Zonaprop pide el tipo (vertical: edificio u oficinas; horizontal: barrio, complejo o loteo), la etapa de la obra, la fecha de entrega, la ubicación en el mapa, un título de al menos 10 caracteres y una descripción de al menos 50. La ficha dice qué falta antes de publicar.
   - Cada cambio del emprendimiento, de sus fotos o de sus unidades actualiza el aviso. Las unidades se publican solo dentro de su emprendimiento, nunca sueltas.
   - Una consulta por el aviso entra con el emprendimiento. Una consulta por una unidad entra con la unidad.
   - **Vincular los de Tokko**: en Mi empresa → Portales → Avisos en Zonaprop → Emprendimientos, cada emprendimiento online se empareja con el de Norde que tiene su clave interna como código. Desde la ficha se vincula pegando el link.
     - Cada unidad del portal se toma para la unidad de Norde con el mismo código. Las que no tienen par salen del aviso en el próximo envío.
     - Igual que con las propiedades, el aviso queda como lo dejó Tokko hasta que cambie algo del emprendimiento o de sus unidades.
     - Necesita el mismo permiso de Zonaprop que los avisos sueltos.
   - **Pendiente:** probar online un emprendimiento real. En el sandbox la cuenta no tiene créditos de Desarrollos home.

---

**Difusión: resumen y pantalla por portal (#114).** Menú Cartera → Difusión (`/difusion`), con `portals:publish` o `portals:manage` y la función prendida. Es una lectura del módulo `reporting`, que cruza `portal_listings` con propiedades y emprendimientos.

- **Resumen**: por tipo (propiedades sueltas disponibles, sin las unidades; emprendimientos en comercialización), cuántos hay, cuántos están en la web y cuántos tienen algún aviso online en cada portal prendido, con un acceso a los que faltan publicar.
- **Por portal**: una tarjeta por cuenta prendida con sus contadores (Publicadas, Simples, Destacadas, A revisar, Con error, Publicando, Pausadas y Sin publicar). La regla de cada contador está en `reporting/domain/publication-buckets.ts` y en `docs/negocio/decisiones.md` (2026-10-23).
- Cada contador abre `/difusion/<portal>?kind=property|development&bucket=…`: el listado paginado en el servidor, de lo último que cambió hacia atrás, con la ficha (pestaña Difusión), el aviso (operación, tipo o plan), el estado con el motivo del portal y "Ver en …". En Zonaprop se elige entre propiedades y emprendimientos.
- Índice nuevo `portal_listings_portal_status_updated_idx` (migración `0040`); el test de integración verifica que ningún contador ni listado recorra la tabla entera.
- Tokko separa "simples" y "premium": acá las destacadas incluyen los planes pagos de Zonaprop. Las redes sociales y el carrusel siguen afuera.

### 4.6 Buscador, alta corta y papelera (#5)

La #5 se hace en dos etapas. La etapa 1 (la base) se describe acá; la etapa 2 (vistas, acciones masivas y catálogos) en §4.7.

**Buscador** (`/propiedades`):

- Es una query distinta de la búsqueda pública: ve borradores y datos internos.
- La cartera es de toda la inmobiliaria: con `properties:read` se ven todas. "Mis captaciones" y "Mi sucursal" son filtros.
- Filtros rápidos: texto (código, título o dirección), ubicación, operación, tipo, **precio**, **ambientes** y estado. Precio y ambientes están a la vista porque son los que más se usan (#267); "Más filtros" queda para el alcance y la papelera.
- **Precio**: un botón que abre moneda y rango (desde / hasta) y se aplica con "Aplicar". Sin precio aplicado arranca en dólares. El botón resume lo aplicado ("US$ 100.000 – 200.000", "Desde US$ 100.000", "Precio en US$").
- **Ambientes**: 1, 2, 3 y "4 o más", como en la web; se eligen varios (`?rooms=2&rooms=4`). Las propiedades sin ambientes cargados quedan afuera.
- **Ubicación**: como en el sitio, al escribir aparecen las ubicaciones del catálogo (barrios, localidades y provincias) y se eligen una o más, que quedan como etiquetas. Cada una incluye todo lo que está adentro (CABA trae Palermo y Belgrano). Una propiedad sin ubicación del catálogo coincide si su barrio, localidad o provincia contiene el nombre de la elegida.
- Operación, tipo, ambientes y estado admiten **varios valores**: alcanza con que la propiedad cumpla uno. En la URL el param se repite (`?status=draft&status=available`).
- El precio se filtra y se ordena en **una sola moneda**: sin moneda no hay rango ni orden por precio. Con operaciones elegidas, el precio es el de esas operaciones.
- Orden por última actualización (por defecto), creación, precio o código.
- Todo paginado en el servidor, con un índice por filtro y orden (probado con 5.000 propiedades).

**Alta corta** (panel lateral del buscador, `?panel=new`):

- Tipo (solo los habilitados en Mi empresa), operación, moneda y precio (opcional, se ve con puntos de miles mientras se escribe: "US$ 200.000"; vale para todos los montos del panel), calle, altura, piso y unidad (privados), ubicación y latitud / longitud (opcional).
- La ubicación se busca en el catálogo (barrio, localidad y provincia salen de ella) o se carga a mano. El buscador muestra dónde queda cada una, con el país: la provincia "CABA" se nombra "Buenos Aires" ("Palermo · CABA, Buenos Aires, Argentina").
- Sin coordenadas, la dirección se geocodifica. Si no se encuentra o el servicio falla, la propiedad se crea igual y el alta lo avisa.
- **Mientras se escribe la dirección** (#268): con la calle y la altura, el alta busca la dirección en el mapa y completa sola la latitud y la longitud, la ubicación del catálogo (el barrio o, si no está, la localidad; sin crear ubicaciones nuevas) y la dirección para publicar con la altura redondeada ("Miralla 825" → "Miralla al 800"). Solo completa los campos que el usuario no tocó, y un estado al pie dice si la encontró. Si la ubicación no está en el catálogo, quedan los textos que informó el mapa para elegirla a mano.
- La propiedad nace como **borrador**, con quien la carga como captador y su sucursal. Al crearla se abre su ficha para completarla.
- El código de referencia sale de la numeración de Mi empresa (§14.2).
- Si se dejan vacías, la dirección para publicar se arma con la calle y la altura redondeada a la centena ("Gurruchaga al 1800"), y el título para portales con tipo, operación y barrio ("Departamento en venta en Palermo").
- **Propietario** (opcional, privado): un contacto activo, buscado entre los que el usuario ve (#107). Si no está, "Crear el contacto" al pie del selector abre el alta de contacto (con lo buscado como nombre y el control de duplicados) y lo deja elegido; lo mismo en los propietarios de la ficha y en el solicitante de una tasación (#257). Si son varios, el resto se suma desde la ficha. Queda en el alta del historial, con el contacto en `client_ids`.

**Papelera**: borrar es baja lógica. Se ven quién la borró y cuándo, y se restaura. Borra o restaura sus propiedades quien tiene `properties:delete`, y las de cualquiera quien tiene `properties:delete-others`. Las propiedades de la papelera no aparecen en la web ni en el agente.

### 4.7 Vistas, acciones masivas y catálogos (#5, etapa 2)

**Vistas del buscador** (`?layout=`): lista, tarjetas y mapa, con los mismos filtros. La papelera solo se ve en lista.

- **Lista**: columnas fijas (código, propiedad, operación y precio, estado) más hasta 4 que elige la inmobiliaria en Mi empresa → Propiedades (ambientes, dormitorios, baños, cocheras, superficies, antigüedad, captador, alta, actualización). Valen para todos los usuarios, como en Tokko.
  - **Vistazo**: tocar una fila abre un modal con las fotos (carrusel con miniaturas, hasta 30), el estado, el código y el tipo, el título, la ubicación, las operaciones con su precio, las características de la unidad que estén cargadas, en cuadritos con ícono como el precio (ambientes, dormitorios, baños, cocheras, superficies, antigüedad), el captador y el emprendimiento, y la descripción. En desktop, las fotos ocupan todo el alto a la izquierda. Sirve para mirar una propiedad sin salir de la grilla; **Ver ficha completa** lleva a la ficha. El código de la fila sigue siendo el link directo a la ficha, y con Ctrl o Cmd la fila la abre en otra pestaña. Lee con los mismos permisos que la ficha.
- **Tarjetas**: la foto de portada, el estado, el título, la ubicación, los precios y los atributos principales.
- **Mapa**: los pines del área visible, como mucho 500 (las actualizadas más recientemente). Una capa por estado y pines agrupados. Las propiedades sin coordenadas no aparecen. Al tocar un pin, se resalta y aparece abajo su tarjeta (portada, código y tipo, título, ubicación, operaciones y precio, ambientes y estado), que lleva a la ficha; tocar el mapa o la cruz la cierra.

**Favoritas y búsquedas favoritas** (de cada usuario):

- La estrella de cada fila o tarjeta marca la propiedad como favorita.
- "Búsquedas" guarda los filtros y el orden actuales con un nombre (hasta 50 por usuario). Con un nombre que ya existe, se reemplazan. Los filtros de varios valores se guardan como lista. Una búsqueda guardada antes con la ubicación como texto libre abre sin ese filtro (el buscador avisa que no era válido).
- "Guardar para un contacto" arranca con los tipos y las ubicaciones del buscador; la operación, solo si se eligió una (la búsqueda de un contacto tiene una sola).

**Acciones masivas** sobre las propiedades marcadas o sobre todas las que cumplen el filtro:

- **Exportar** a Excel o CSV. Hasta 10 con `properties:export`; más, con `properties:export-bulk`. Se arma por lotes, hasta 5.000 filas, y queda en la auditoría con el filtro, la cantidad y si incluyó propietarios. Lleva las columnas de la planilla de Tokko (#175): dirección interna y para publicar, ubicación, emprendimiento, precio de cada operación, expensas, ambientes, dormitorios, baños, toilettes, cocheras, antigüedad, superficies (total, cubierta, semicubierta y terreno), frente y fondo, captador, usuario de mantenimiento, sucursal y fechas. Con "Ver datos de propietarios" (`clients:read-owners`) suma el primer propietario: nombre, email y celular. En el Excel, los números, montos y fechas son celdas numéricas y de fecha (se pueden ordenar y sumar); el CSV va con `;` y coma decimal.
- **Exportar a PDF** (#175): la ficha de las propiedades elegidas en uno de los formatos de Tokko, mejorados:
  - Horizontal: una hoja apaisada por propiedad, con los datos a la izquierda y el precio, ocho fotos y el agente a la derecha.
  - Horizontal con mapa: igual, con el mapa en lugar de la segunda foto grande.
  - Vertical: la ficha completa en hojas A4, con la portada, la descripción entera y todas las fotos.
  - Vertical con mapa: suma la ubicación antes de las fotos.
  - Grilla comparativa: una tabla agrupada por tipo, con foto, código, precio, ambientes, dormitorios, baños, superficies, expensas y antigüedad.

  Mismos permisos que la planilla, hasta 100 propiedades. Las propiedades se fijan al pedirlo, ordenadas por código. Lo arma un job; la barra de procesos avisa y lo descarga quien lo pidió (o quien exporta en cantidad). Queda en la auditoría.

- El mapa de los PDF se arma con las teselas de OpenStreetMap (las del mapa del panel), con el marcador en la ubicación exacta. Si el servicio no responde, sale una foto en su lugar. `MAP_TILES_URL` cambia el proveedor.
- **Favoritas**: solo sobre las marcadas en la página.
- **Comparar**: de 2 a 4 marcadas, lado a lado (precio, superficies, ambientes, dormitorios, baños, cocheras, antigüedad, ubicación y estado).
- **Edición rápida** (`properties:bulk-edit`, y sobre cada propiedad poder editarla): un campo por vez, hasta 2.000 propiedades, por lotes.
  - Estado: con las transiciones del dominio. "Disponible" exige `properties:mark-available`; "Reservada" no se elige a mano, la marca una reserva (#13).
  - Precio de una operación que la propiedad ya tiene (vacío: a consultar). Queda en el historial de precios.
  - Captador (`properties:change-producer`): la propiedad pasa a la sucursal del nuevo captador.
  - Etiquetas: agregar y quitar.
  - Publicación en la web (`properties:publish`): las opciones del botón "Publicación" de la ficha ("Publicar en web", mostrar el precio, mostrar la dirección exacta, destacada). Cada una se activa, se desactiva o queda como está. Se marca en cualquier estado: la web muestra la propiedad solo mientras esté disponible. Queda en el historial como `property.publication_changed`, igual que desde la ficha.
  - Las que no se pueden cambiar se informan con el motivo. Cada cambio queda en el historial de su propiedad.

**Transiciones de estado**: borrador → disponible o dada de baja; disponible → reservada, pausada, vendida, alquilada o dada de baja; reservada → disponible, vendida, alquilada o dada de baja; pausada → disponible o dada de baja; vendida o alquilada → disponible (se relista) o dada de baja; dada de baja → disponible o borrador.

**Mi empresa** (configuración con `settings:update`, etiquetas con `tags:update`):

- **Propiedades**: columnas del buscador y tipos de propiedad. Un tipo deshabilitado no se ofrece en el alta (sus propiedades siguen en la cartera); siempre queda al menos uno. Cada tipo elige qué atributos muestra su ficha, con una configuración recomendada para volver.
- **Ubicaciones**: país > provincia > localidad > barrio > subbarrio. El nivel es el siguiente al de la ubicación de la que depende. Vienen cargadas las provincias, los barrios de CABA, el Gran Buenos Aires y las ciudades principales. No se repite un nombre bajo el mismo padre.
- **Servicios y ambientes**: servicios, ambientes y adicionales. Un ítem no se borra: se desactiva.
- **Etiquetas**: sueltas o en grupos. Un grupo con etiquetas o una etiqueta en uso no se borran.

**Pendiente de #5**: el panel "Más filtros" (se define con Norde qué filtros sirven) y el envío por email o WhatsApp (#8 y #11).

### 4.8 Ficha de propiedad (#6)

Pantalla propia en `/propiedades/[id]`, con las pestañas en la URL (`?tab=`). Las tarjetas del buscador enlazan a la ficha; la grilla abre primero el vistazo (4.7), salvo el código, que enlaza directo.

**Cabecera**: foto de portada, estado (con "Cambiar estado", con las transiciones de §4.7), tipo, código, ubicación, dirección para publicar y la real, favorita, "Publicación" (publicar en web, con o sin precio, dirección exacta y destacada, con `properties:publish`) y las acciones: ver en el mapa, estadísticas, PDF de la ficha, PDF de vidriera y reporte al propietario.

- "Publicar en web" se marca en cualquier estado: la web la muestra solo mientras está disponible.
- La vista previa (`/propiedades/<id>/vista-previa`) muestra la propiedad como la vería un visitante (fotos para la web, dirección y precio según la publicación) aunque no esté publicada. No está en el menú de la ficha.

**Detalles**: cada bloque se edita en el lugar y guarda con su propio caso de uso, con el diff en el historial.

- Operaciones: venta, alquiler y temporario, cada una con precio, moneda, "precio a consultar" y comisión (0 a 100 %, con dos decimales). Al menos una. Cada cambio de precio va al historial de precios y emite `PropertyPriceChanged`. Cada operación se muestra como una tarjeta con el precio, el precio por m² (sobre la superficie total) y la comisión estimada (el porcentaje aplicado al precio). Con permiso de edición, las operaciones que faltan aparecen juntas en una tarjeta ("Agregar venta", etc.) y abren la edición con esa operación ya sumada.
- Condiciones: exclusividad, permuta, escritura inmediata, financiación, apto crédito y expensas (en pesos).
- Características: ambientes, superficies y medidas, antigüedad, orientación, estado de conservación y disposición. La superficie cubierta más la semicubierta no supera la total. **Cochera** (#268): cubierta, descubierta o no tiene; con cochera y sin cantidad se toma 1, y "no tiene" deja 0. **Superficie total = cubierta + semicubierta + descubierta**: se calcula sola al cargar las partes (se puede corregir a mano) y, si se guarda vacía, el dominio la completa con la suma. Se muestran los atributos que el tipo de propiedad tiene habilitados en Mi empresa.
- Ubicación: dirección real (privada), dirección para publicar (vacía: se sugiere), ubicación del catálogo y coordenadas. Si cambia la dirección y no hay coordenadas cargadas a mano, se ubica de nuevo en el mapa. Al lado, la tarjeta **Mapa** (solo lectura) muestra el pin; sin coordenadas, un aviso de cómo cargarlas.
- Título para portales y descripción. La **descripción admite formato**: el editor (Tiptap) ofrece tamaño de letra (chica, normal, grande, muy grande), negrita, cursiva, subrayado y listas con viñetas o numeradas. Se guarda como HTML saneado con una lista blanca (`sanitizeRichText` en el shared kernel: solo esas etiquetas y, como único estilo, el tamaño de letra); las de Tokko, que traen `<div>`, `<span style>` y `&nbsp;`, se muestran con su formato y se limpian al guardarlas. Lo que no admite formato recibe texto plano (`htmlToText`): la web, MercadoLibre, el agente de IA y los PDF. Zonaprop recibe el HTML saneado. El mínimo de 50 caracteres cuenta solo el texto visible. Servicios, ambientes y adicionales como checklists del catálogo. Etiquetas. Atributos personalizados (se definen en Mi empresa → Propiedades: texto, número, sí o no, o lista; no se borran ni cambian de tipo, se desactivan). **Ocultos (#50)**: Norde no creó ninguno en Tokko; con `CUSTOM_ATTRIBUTES_ENABLED=false` (por defecto) no se muestran ni en Mi empresa ni en la ficha.
- **Completar con IA** (#268): junto a la descripción, si gestion tiene `OPENAI_API_KEY`. Arma un borrador con lenguaje sencillo a partir de lo **guardado** en la ficha (tipo, operación, ubicación, dirección para publicar, características y servicios; nunca el precio ni la dirección exacta), con tres largos (~80, ~150 o ~250 palabras) y tres estilos (cercano, profesional, entusiasta) que cambian las instrucciones del modelo (`descriptionPrompt` en el dominio). El texto va al editor para revisarlo y se guarda con "Guardar", como cualquier cambio. Lo pide quien puede editar la propiedad; el modelo se elige con `OPENAI_DESCRIPTION_MODEL`. El consumo no se registra en Logs de IA.
- Información interna (comparte fila con servicios, ambientes y adicionales): código de referencia (editable, sin repetir), captador (`properties:change-producer`), información legal y comentarios internos. Tasadores, usuario de mantenimiento, ubicación de las llaves y la comisión de las operaciones están ocultos (`PROPERTY_INTERNAL_EXTRAS_ENABLED=false`, #268): Norde no los usa, y lo ya cargado se conserva.
- **Servicios, ambientes y adicionales** (#268): las opciones van en orden alfabético, con un buscador en la tarjeta (busca en el servidor, en los tres grupos). Los servicios activos son solo agua corriente, agua potable, electricidad, gas natural, energía trifásica, cable, losa radiante y WiFi; los adicionales suman los que pidió Norde que faltaban (migración `0073`, auditada como `system:import`). Lo repetido entre grupos queda una sola vez: lavadero y quincho son ambientes, y amoblado es la marca de Características. Los ítems desactivados siguen a la vista en las propiedades que ya los tienen.
- **Datos que piden los portales** (#268): los campos sin los que MercadoLibre o Zonaprop rechazan un aviso llevan "(obligatorio)" en rojo junto a la etiqueta, en el alta y en la ficha: precio (no "a consultar"), ubicación, coordenadas y descripción, y según el tipo las superficies, ambientes, dormitorios y baños que exige MercadoLibre (`portalRequiredFields` en el dominio). Guardar sin ellos no se impide: aparece el aviso "Puede que no se pueda publicar en sitios externos por falta de información requerida. ¿Querés avanzar de todas formas?" con "Volver y completar" y "Avanzar igual".
- Propietarios (#107): se ven con enlace a su ficha de contacto. Con el mismo permiso que el captador ("Cambiar el productor o los propietarios") se suman y se quitan de a uno, hasta 20: un contacto en la papelera o unificado no se puede sumar, y quitarlo no borra el contacto. Cada cambio queda en el historial de la propiedad (`property.owner_added`, `property.owner_removed`, filtro "Captador, propietarios y etiquetas") con el contacto en `client_ids`, así la supresión lo borra. La unificación de contactos mueve los vínculos y la supresión los quita (§3.3.2 y §3.3.4).

**Multimedia**: fotos y planos (JPG, PNG o WebP, hasta 15 MB, hasta 100 ítems por propiedad), videos de YouTube por link. Al subir, **"Agregar marca de agua"** (marcado por defecto, #268) decide si la foto lleva el logo de Mi empresa → Marca de agua en la web, los portales y el PDF; sin la marca, no se genera la copia con logo. Las fotos anteriores y las importadas la llevan. Los recorridos 360 (Matterport, Kuula, Roundme) están construidos pero ocultos (`TOURS_360_ENABLED=false`): Norde hoy no los usa.

- Se suben varias a la vez (de a 3). La primera es la portada. Cada foto aparece enseguida como una tarjeta más de la galería, al final (donde queda), con la vista previa del navegador y su estado encima: "En espera", "Subiendo…" y después "Generando variantes", sin que la imagen salte cuando llega la del servidor. Si una no se puede subir, su tarjeta muestra el motivo y deja reintentar o quitarla.
- Se ordenan arrastrando. Por foto: portada, mostrar en la web, incluir en el PDF, es plano, rotar, descripción, bajar la original y borrar.
- La original no se modifica: un job genera la miniatura, la versión web y la copia con marca de agua (ADR 0020). Mientras tanto, la foto se ve "Generando variantes" (ya está subida; no dice "Procesando" para que no parezca que se sigue cargando). Si no se puede (la imagen está dañada, falta la original o el storage no responde), queda "No se pudo procesar"; ante un error del storage, el job la reintenta y, si sale bien, queda lista.
- **Portada "Reservado"**: la portada de cada propiedad tiene además una versión con el banner "Reservado" encima (sobre la copia con marca de agua, si hay). Se genera de antemano, al procesar la portada o al elegir otra, para que reservar la cambie al instante. Si a una portada le falta (propiedades de antes o una falla), se pide al reservar. Cambiar el banner en Mi empresa las regenera todas. La web, el listado del panel, la ficha y el vistazo la muestran mientras la propiedad está reservada; los portales no (el aviso está pausado u offline).

**Archivos**: escrituras, reglamentos y planos (PDF, imágenes, Word o Excel, hasta 25 MB), con "Mostrar en la web", renombrar, bajar y borrar (baja lógica).

**Historial**: cada cambio con quién y cuándo, campo por campo (antes → después), paginado. Se filtra por tipo de cambio (datos, precio, estado, fotos y videos, archivos, publicación, captador y etiquetas, reservas) y por fechas. Los cambios de fotos y archivos aparecen en el historial de la propiedad. Ver el historial de lo propio pide `audit:read`; el de otros, `audit:read-others`.

**Contactos**: potenciales interesados (clientes con búsquedas guardadas que coinciden con la propiedad: misma operación, tipo, ubicación o una que la contiene, ambientes y precio en la misma moneda) e historial de envíos de la ficha con lo que hizo el cliente (abrió, le gustó, no le gustó). Solo los clientes que el usuario puede ver. Los envíos los crea #11.

**Estadísticas**: envíos por email y WhatsApp, interesados, consultas recibidas y publicaciones activas; gráfico mensual (3, 6, 12 o 24 meses, en hora de Buenos Aires); perfil de los interesados por etiqueta y publicaciones por portal.

**PDF** (con `properties:export`, queda en el historial): ficha en el formato que se elige (horizontal o vertical, con o sin mapa, los mismos de "Exportar a PDF" del buscador; se arma con react-pdf, ADR 0051, y se descarga como `<código>.pdf`), vidriera (un afiche de una hoja, con react-pdf: vertical u horizontal; 1 o 3 fotos, que se eligen en orden entre las marcadas para el PDF y si no se eligen van las primeras de la ficha; banda con la operación sobre la foto; código, título, dirección, m², ambientes, dormitorios, baños y cocheras; la descripción con el tamaño de letra elegido, de 30 a 50 en la escala de Tokko, que se achica sola hasta que todo entre en la hoja y, al mínimo, se recorta con "…"; el precio grande; una franja con el WhatsApp, el teléfono, el email y la dirección de la sucursal y los datos del agente; QR a la ficha web si se pide y la propiedad está publicada; colores principal y secundario, por defecto los de la marca; el diálogo recuerda la última elección en el navegador) y reporte al propietario (con react-pdf; un período de hasta un año, con atajos de los últimos 15 y 30 días y desde el alta: la tarjeta de la propiedad con foto, datos clave y precio; una tabla que compara los envíos por email y por WhatsApp y las consultas de los últimos 15 y 30 días y desde el alta; visitas y contactos en los portales, envíos, consultas e interesados del período, con el gráfico mes a mes; las **consultas del período por medio** (formulario o chat de la web, WhatsApp, MercadoLibre, Zonaprop… de la que más a la que menos, sin las borradas; #267); si se piden, las estadísticas de cada portal y cuenta, con lo que significa cada número, y las publicaciones activas con el logo del portal, la operación, el precio y el link a la web y a cada aviso, con la dirección escrita debajo para quien lo lea impreso; al final, "Tu productor" (el productor de la propiedad o quien lo pidió, si van los datos del agente) y el logo y el contacto de la empresa). Todos llevan el logo de Mi empresa (el nombre en texto solo si no hay logo o no se puede leer) y su **color de marca** en títulos, badges, íconos y el gráfico (la vidriera usa su color principal, que propone el de Mi empresa); la ficha y el reporte, además, un pie con el contacto de la sucursal de la propiedad (o la casa central) y el número de página. El contacto es el texto libre de la sucursal; si no tiene, el de Mi empresa; si tampoco, la dirección, los teléfonos y el email de la sucursal. Siguen "Ficha y PDF" de Mi empresa (dirección al descargar, precio, contacto de la empresa y datos del agente: siempre, nunca, o se pregunta al armar el PDF). Los arma un job; el diálogo muestra el estado y se descargan cuando están listos. El reporte se puede mandar por email con el PDF adjunto: el email del propietario no queda en el historial.

**Planilla de tasación** (Más acciones → Exportar, con `properties:export`): el "PDF de tasación" de Tokko, una hoja para imprimir y completar a mano en la visita. Arriba, el código, el tipo, la fecha, la dirección completa (es interna), la ubicación y, solo con `clients:read-owners`, los propietarios con su teléfono, celular y email. Información general y superficies con lo que ya está cargado y una línea para completar lo que falta; el recuadro "Tasación" con $ y U$S para venta, alquiler y alquiler temporario; servicios, ambientes y adicionales del catálogo (hasta 40 por grupo, más los que ya tenga) como casillas, marcadas las que ya están en la ficha; renglones para la descripción, e información interna (tasador, productor, comisión de cada operación, comisión del productor para completar y llaves). Se arma en el momento, sin job, como `Planilla-tasacion-<código>.pdf`; la descarga queda en el historial.

**Pendiente de #6**: compartir por email o WhatsApp (#11) y "Completar con IA". Los interesados, envíos, consultas y publicaciones se ven vacíos hasta que #8, #10, #11 y #14 escriban esos datos. Descripción y PDF solo en español.

### 4.9 Reservas (#13)

Una **reserva** es la seña sobre una propiedad, normalmente de un contacto. Vive en el módulo `properties` porque cambia el estado de la propiedad en la misma transacción.

**Reservar** ("Reservar" en la cabecera de la ficha o en una destacada del contacto, con `reservations:create`):

- Solo una propiedad **disponible**, fuera de la papelera y que ofrezca la operación elegida. Pasa a **reservada**. Sigue en la web (buscador y ficha) con la **portada "Reservado"**: la foto de portada con un banner encima. El banner se carga en Mi empresa (sin cargar, uno de fábrica) y la versión con banner se genera de antemano para la portada, así el cambio es instantáneo. Al volver a disponible, la web vuelve a mostrar la portada original. En los portales el aviso sigue pausado u offline mientras está reservada.
- **Al reservar solo se pide el precio y quién la cerró** (#267): "Cerrada por" (el agente de la reserva) viene con quien está reservando y se puede cambiar; el precio va con su moneda. La operación se elige solo si la propiedad ofrece más de una. Desde una destacada, el contacto viene elegido y la reserva queda atada a la oportunidad de la destacada.
- El resto de los datos se carga después, al **editar** la reserva: contacto, gerente (opcional, cualquier usuario activo), comisión en porcentaje y/o monto con su moneda (todo opcional), fecha estimada de firma y notas. Como el agente no tiene `reservations:update`, el contacto de una reserva que hizo desde la ficha lo carga un gerente o administrador.
- **Sin contacto**: si todavía no se sabe quién reservó, se reserva igual y el contacto se carga después, al editar la reserva. Mientras tanto, la ficha, el listado, el Excel e Inicio muestran "Sin contacto". Una reserva atada a una oportunidad siempre tiene el contacto de esa oportunidad.
- La sucursal de la reserva es la del agente.
- El contacto, si viene, tiene que existir, no estar en la papelera ni unificado, y quien reserva tiene que poder verlo (`clients:read` con su alcance). La oportunidad, si viene, tiene que ser de ese contacto y visible para quien reserva (#222).
- **Una sola reserva activa por propiedad**: lo exige el dominio (la propiedad tiene que estar disponible) y un índice único parcial en la base, también si dos la reservan al mismo tiempo.

**Estados**: activa → caída o firmada. Caída y firmada son finales.

| Acción                                                            | Permiso               | La propiedad                                       |
| ----------------------------------------------------------------- | --------------------- | -------------------------------------------------- |
| Editar (contacto, valor, comisión, fecha, agente, gerente, notas) | `reservations:update` | No cambia                                          |
| Dar por caída (con motivo opcional)                               | `reservations:update` | Vuelve a disponible                                |
| Firmar                                                            | `reservations:update` | Venta → vendida; alquiler o temporario → alquilada |

Al editar, el contacto se carga (si se reservó sin él) o se cambia; quien edita tiene que poder verlo, igual que al reservar. No se quita, y no cambia si la reserva está atada a una oportunidad. La operación no se edita: si cambia, la reserva se da por caída y se reserva de nuevo. De fábrica, gerente y administrador tienen `reservations:*`; el agente, ver y crear.

**Mientras hay una reserva activa**, el estado de la propiedad no se cambia a mano (ficha, edición rápida o masiva, importación de unidades) y no se puede mandar a la papelera.

**En la ficha**: la tarjeta de la reserva activa (debajo de la cabecera, con Editar, Dar por caída y Firmar) y la pestaña **Reservas**, paginada, con todas las de la propiedad (contacto, estado, agente, valor, comisión, fecha de reserva y firma estimada), ordenable por fecha de reserva o de firma.

**Historial**: cada paso queda en el historial de la propiedad (filtro "Reservas") con su diff y el ID del contacto en `client_ids` (vacío si se reservó sin contacto; si el contacto cambió, van el anterior y el nuevo): `property.reserved`, `property.reservation_updated`, `property.reservation_fallen`, `property.reservation_signed`. Al suprimir los datos de un contacto se borran sus reservas; si una estaba activa, la propiedad vuelve a disponible y queda `property.reservation_erased`, sin el contacto.

**Listado `/reservas`** (menú Cartera → Reservas, con `reservations:read`): todas las reservas, activas, caídas y firmadas, incluidas las de propiedades en la papelera. Lo ve todo el que ve reservas, de cualquier agente o sucursal.

- Columnas: propiedad (código, tipo y dirección), cliente y operación, estado (el motivo de la caída al pasar el mouse), agente y gerente, valor, comisión, fecha de reserva y fecha estimada de firma. Cada fila abre la pestaña Reservas de la propiedad.
- Filtros: estado, operación, tipo de propiedad, agente y fecha de reserva, siempre visibles, y, en "Más filtros", gerente, sucursal (la de la reserva) y fecha estimada de firma (desde/hasta, días de Buenos Aires, inclusive). Paginado en la base, ordenable por fecha de reserva (de fábrica, la más nueva primero) o de firma (las que no tienen fecha, al final).
- **Exportar a Excel** (`reservations:export`; de fábrica, gerente y administrador): todas las que cumplen los filtros, hasta 10.000, con todas las columnas más las fechas de firma y caída, el motivo y las notas. Se arma por lotes y queda en la auditoría (`reservation.exported`, con los filtros y la cantidad).
- **Imprimir**: la página que se está viendo, sin el menú, los filtros ni la paginación, siempre en tema claro. Para imprimir más filas, se agranda el tamaño de página.

**No se construye**: la configuración de Reservas de Tokko (etiqueta obligatoria, gerentes de reservas, gerente obligatorio, a quién notificar); por eso el filtro de gerente ofrece cualquier usuario. Las reservas por vencer se ven en Inicio, en "Próximos vencimientos" (§7.0); el aviso por notificación va con #16.

## 5. Alquiler: gestión de contratos

Además de la propiedad publicada en alquiler, cuando se concreta el alquiler se crea un **contrato**:

- **Datos del propietario**: cliente de tipo propietario, datos de contacto, datos bancarios para liquidaciones (si Norde administra el cobro).
- **Datos de la propiedad**: referencia a la propiedad (dirección, unidad, inventario).
- **Datos del inquilino**: cliente de tipo inquilino y **garantes** (tipo de garantía: propietaria, seguro de caución, recibo de sueldo).
- **Contrato de alquiler**:
  - Fecha de inicio y de fin, duración, monto inicial, moneda, día de pago.
  - Depósito, punitorios.
  - Adjuntos: contrato firmado en PDF, inventario, fotos de entrega.
  - Estado: vigente, por vencer, vencido, rescindido o renovado.

### 4.10 Importar propiedades de Tokko (#17)

**Importar** (`/propiedades/importaciones`, permiso `properties:import`, desde "Importar de Tokko" en el buscador): el historial de importaciones, paginado, con su estado (En proceso, Listo, Error). Es parte de la migración desde Tokko; no es la función de Tokko de importar listas de propiedades, que no se construye (§13.1).

1. Se sube la exportación de propiedades de Tokko (`.csv`, también guardada como Excel), de hasta 5 MB y 2.000 filas. El servidor la lee (el navegador no procesa el archivo), verifica que tenga las columnas de Tokko (Ref, Dirección y Tipo de propiedad, como mínimo) y muestra cuántas propiedades trae y qué datos se leen. No hay que elegir columnas: son las de Tokko.
2. Al confirmar se guarda el archivo y un job de `apps/gestion` (`properties.import_requested`) crea una propiedad por fila. Cada fila va en su propia transacción con el avance: si el job se corta, retoma donde quedó. Al terminar se borra el archivo, que tiene datos personales.

Cada propiedad:

- **Código**: el "Ref" de Tokko, en mayúsculas y con guiones en lugar de espacios ("NBU12345 AP1234567" → "NBU12345-AP1234567"). Si ya hay una propiedad con ese código, la fila no se importa ("Ya estaba en Norde con ese código"); si está en la papelera, tampoco. Importar dos veces el mismo archivo no duplica nada.
- **Estado**: disponible. Sin fotos ni descripción (la exportación no las trae; llegan con la API de Tokko) y sin coordenadas (no se geocodifica en la importación).
- **Ubicación** (decidido el 2026-10-20): "Capital Federal" es CABA, con su barrio del catálogo. Las regiones del GBA y la costa son de Buenos Aires: la localidad va bajo su partido (Ramos Mejía, San Justo, Lomas del Mirador y Tablada → La Matanza; Haedo → Morón; Ciudadela → Tres de Febrero; Olivos → Vicente López; Pinamar Norte → Pinamar) y, si no está en la tabla, la localidad es el partido. Si la localidad o el barrio no existen en el catálogo, se crean (auditados). Otro país (Uruguay) queda como texto.
- **Dirección**: calle, altura, piso y unidad ("Belgrano 123, PB", "Rivadavia 9540 4º A", "Piso 4 Departamento A", "3º UF 12"). Lo que no se entiende queda como piso.
- **Operaciones**: venta, alquiler y temporario con su moneda ("USD 130.000", "$ 630.000"); con dos monedas en una celda, la de dólares. Sin ninguna, la fila no se importa.
- **Características**: superficies (0 es "sin dato"), frente, fondo, ambientes, dormitorios, baños, toilettes, cocheras y antigüedad ("-1" es "sin dato"). Si la total es menor que la cubierta más la semicubierta (Tokko redondea), se importa sin la total, con un aviso.
- **Expensas**: en pesos; 0 es "sin expensas".
- **Plantas, ocupación, zonificación y superficie descubierta**: Norde no las modela; van a los comentarios internos, bajo "Datos de Tokko".
- **Productor**: el usuario activo con ese nombre (sin distinguir mayúsculas ni acentos), con su sucursal; "Libre" o un nombre que no es un usuario, quien pidió la importación.
- **Propietario**: el contacto con ese celular o email (la regla de duplicados de contactos; si estaba en la papelera, se restaura) o uno nuevo como propietario vendedor o locador, a cargo del productor. Sin un teléfono ni un email válidos, la propiedad se importa sin propietario, con un aviso.
- **Emprendimiento**: Tokko suma el estado de obra al nombre ("AV. RIVADAVIA 9540 + EN POZO"); sin eso, si hay un emprendimiento activo con ese nombre, la propiedad queda como su unidad (también en el historial del emprendimiento). Si no hay uno, se importa suelta, con un aviso.

El reporte de cada importación muestra las filas, las creadas, las que ya estaban y las que tuvieron errores, y las filas con problemas: los errores (la fila no se importó) y los avisos (se importó con algo ajustado), con un enlace a la propiedad. No guarda datos personales: el número de fila, el motivo, la columna y el ID de la propiedad. Las propiedades quedan auditadas como `property.imported` (`system:import`), agrupadas por la importación, con el propietario en `client_ids`.

**Traer de la API de Tokko** (decidido el 2026-10-20): con la API key de Norde en Tokko configurada (`TOKKO_API_KEY`), el mismo historial muestra "Traer de la API de Tokko". Un job de `apps/gestion` (`properties.tokko_api_import_requested`) trae primero los **emprendimientos** (`/api/v1/development/`) y después las **propiedades** (`/api/v1/property/`), de a 20 y en el orden de Tokko; así las unidades quedan vinculadas en la misma corrida.

**Emprendimientos** (decidido el 2026-10-20). Se buscan por el código de Tokko ("NBU58303") y, si no hay, por el nombre (los cargados a mano en Norde).

- **Si no existe**, se crea con el código de Tokko como código (como las propiedades), el nombre sin el estado que Tokko le suma ("AV. RIVADAVIA 9540 + EN POZO" → "AV. RIVADAVIA 9540"), la dirección, la ubicación del catálogo (con el partido que trae la API; otro país no se importa), el título, la descripción, la financiación, las coordenadas y las fotos. Queda **comercializando** si estaba publicado en la web de Tokko; si no, cargando información. El captador es el usuario a cargo en Tokko con ese nombre o, si no hay, quien pidió la importación.
- **Estado de obra**: Tokko lo da como número; en la cartera de Norde, 3 es "en pozo", 4 "en construcción" y 6 "terminado" (visto contra el estado que escriben en el nombre). Otro número queda sin estado. La entrega es la fecha de obra de Tokko.
- **Si ya existe**, se completa sin pisar nada: la descripción, la financiación, el estado de obra, la entrega y las coordenadas que falten, y las fotos si la galería está vacía (`development.import_completed`).

**Propiedades**, con las mismas reglas que la exportación (código, tipo, ubicación, operaciones, medidas, productor, emprendimiento: primero por el código de Tokko del emprendimiento y después por nombre). Además:

- **Si el código no existe**, crea la propiedad con lo que la exportación no trae: el título para portales, la descripción, las coordenadas, los comentarios internos de Tokko (bajo "Comentarios de Tokko"), todos sus propietarios (Tokko puede tener más de uno) y las fotos. Cada propietario se busca primero por su **ID de contacto de Tokko** (el mismo que guarda la importación de contactos), después por teléfono o email, y si no hay uno se crea; el ID queda guardado. Si en Tokko no tiene un teléfono ni un email válidos, se crea igual **solo con el nombre** (decidido el 2026-10-20: si Tokko lo permite, Norde también); el ID evita duplicarlo en cada unidad. El alta manual de contactos sigue pidiendo un teléfono o un email. Un contacto que pidió la supresión de sus datos no se vuelve a crear. Si la web de Tokko no mostraba el precio, la operación queda "a consultar". La ubicación usa el partido que trae la API ("Argentina | G.B.A. Zona Oeste | La Matanza | Ramos Mejia"); la tabla fija queda para la exportación.
- **Atributos** (decidido el 2026-11-30): los **tags** de Tokko pasan a los servicios, ambientes y adicionales del catálogo de Norde, buscados por su nombre ("Agua Corriente", "Balcón", "Apto mascotas"; con equivalencias como "Cloaca" → Cloacas, "Dependencia" → Dependencia de servicio, "Pileta descubierta" → Pileta). Algunos tags son atributos de sí o no de la ficha: "Apto profesional", "Amoblado", "Escritura inmediata", "Apto crédito", "Acepta permuta" y "Financiación". También se traen la **orientación**, la **disposición** (frente, contrafrente, interno, lateral), el **estado** ("A estrenar" a "A reciclar") y **apto crédito** (solo "Apto crédito" es sí). Un ítem desactivado en el catálogo no se asigna. Los tags sin equivalente ("Luminoso", "Termo eléctrico") van a los comentarios internos, bajo "Otros atributos de Tokko".
- **Si ya existe** (por ejemplo, importada desde la exportación), la **completa sin pisar nada**: la descripción y el título si no tiene descripción, las coordenadas si no tiene, los servicios, ambientes y adicionales que le falten (suma los de Tokko y no quita ninguno), las características vacías (orientación, estado, disposición, cantidades, medidas; si con las medidas de Tokko no cierran, no se completan), los atributos de sí o no que en Tokko están en sí (nunca pasa un sí a no), las expensas si no tiene, los comentarios de Tokko y los otros atributos si no están, el emprendimiento si está suelta y en Tokko es unidad de uno que está en Norde (también en el historial del emprendimiento), los propietarios si no tiene ninguno (`property.owners_imported`), y las fotos si la galería está vacía. Queda auditado como `property.import_completed` con el diff. Lo cargado en Norde no se toca; actualizar lo que cambió en Tokko es del corte (etapa 4).
- **Las fotos** (de propiedades y de emprendimientos) se bajan de los servidores de Tokko (`static.tokkobroker.com`, la original o, si no sirve, la versión web) al storage, en el orden de Tokko, con su portada y los planos como planos; como mucho las 100 de la galería. Quedan "Generando variantes" hasta que el job de siempre las genera. Si alguna no se pudo bajar, queda un aviso.
- **Una sola a la vez**: mientras hay una pendiente o en proceso, no se puede pedir otra (bajarían dos veces las mismas fotos). El job puede tardar horas (unas 2.800 fotos en la cartera actual): se retoma donde quedó si se corta (los emprendimientos, si no terminaron, se vuelven a recorrer), y volver a traerlas no duplica nada. Si Tokko no responde o rechaza la key, la importación queda con error y lo hecho hasta ahí.

En el reporte de una importación desde la API, los emprendimientos tienen sus propios totales; las "Completadas" son las que ya estaban y recibieron algo, y los problemas se listan por el código de Tokko en lugar del número de fila, marcando los de emprendimientos. La key va en la URL de cada pedido (como pide Tokko): nunca se loguea.

### Actualizaciones por IPC con notificación

- Cada contrato define el **índice** (IPC, u otro como ICL o CAC si hiciera falta) y la **periodicidad** de actualización (trimestral, cuatrimestral, semestral, anual).
- **Cálculo automático**: se toma la serie oficial del IPC del INDEC (hay API pública en datos.gob.ar), se calcula el nuevo monto para la próxima fecha de actualización y se guarda el historial de montos.
- **Notificaciones**:
  - N días antes de cada actualización: aviso al administrativo y al agente, y opcionalmente al inquilino y al propietario (mail o template de WhatsApp) con el monto nuevo.
  - Aviso de **vencimiento de contrato**, por ejemplo a los 90, 60 y 30 días, para gestionar la renovación.
- **Revisión humana**: el monto calculado queda "pendiente de confirmar" hasta que alguien lo aprueba, y recién ahí se notifica al inquilino.

> A definir: ¿Norde también administra cobranzas y liquidaciones al propietario (recibos, comisiones)? Es un submódulo grande que no aparece en el diagrama.

---

## 6. Tasaciones

La issue #12 se parte en tres etapas: (1) listado, alta, edición, estados y papelera, (2) resultado (valores sugeridos y comparables), fotos y convertir en propiedad, (3) informe en PDF con la marca de Norde. Las tasaciones se cargan solo en el panel: el pedido que llega por la web o por el agente de IA es un pedido de contacto (consulta u oportunidad de tipo tasación) y no crea la tasación (decisión del 2026-11-04, #111). Esta sección describe las tres etapas.

### 6.1 Listado (`/tasaciones`)

- Grilla paginada en el servidor: código (`TAS0001`, numeración propia de las tasaciones), tipo y dirección, solicitante, estado, productor y tasador, sucursal, visita y alta. Ordena por código, visita o alta.
- Filtros: estado agrupado como en Tokko (**Pendientes** = solicitada o con visita agendada, **Tasadas**, **Descartadas**, **Ingresadas** = convertidas en propiedad), tipo de propiedad, tasador, fecha de alta y fecha de visita, siempre visibles, y, en "Más filtros", productor y sucursal.
- **Quién ve qué**: cada uno ve las tasaciones que produce o que tiene asignadas como tasador. Con "Ver tasaciones de otros" (`appraisals:read-others`, gerencia) ve todas. Una tasación que no ve no existe para él, tampoco en la ficha.
- Papelera con restaurar, con `appraisals:delete`.
- **Exportar a Excel** (#175), con "Exportar tasaciones" (`appraisals:export`): las que cumplen los filtros aplicados y el usuario puede ver, por lotes y hasta 10.000. Lleva las columnas de Tokko (código, estado, tipo, dirección, solicitante, productor, tasador, sucursal, alta y última modificación) más ambientes, superficies, visita y los valores tasados de venta y alquiler (moneda, desde y hasta), que Tokko no exporta. Queda en la auditoría con el filtro y la cantidad.

### 6.2 Alta y ficha (`/tasaciones?panel=new`, `/tasaciones/[id]`)

El alta es un panel lateral ancho sobre el listado, como el de propiedades; al guardarla se abre su ficha, que es pantalla propia. `/tasaciones/nueva` redirige al panel.

- **Solicitud**: solicitante (el cliente propietario, obligatorio), productor (quien trae la tasación; sin elegir, quien la carga), tasador (opcional hasta asignarlo) y visita (día y hora de Buenos Aires). La sucursal es la del productor.
- **Propiedad**: tipo (obligatorio), dirección, superficie total y cubierta (m², hasta dos decimales), ambientes, dormitorios, baños y estado de conservación. Los catálogos son los de las propiedades, para poder convertirla.
- La ficha tiene las pestañas **Datos** (el mismo formulario, editable), **Resultado**, **Fotos** e **Historial** (quién cambió qué y cuándo).
- **Resultado**: valor sugerido de venta y de alquiler, cada uno con mínimo y máximo en su moneda (se cargan los dos o ninguno, y el mínimo no supera al máximo); **comparables**, hasta 20; y observaciones. Los comparables son propiedades parecidas de la zona, publicadas o vendidas, que respaldan el valor: se cargan a mano (dirección, precio y moneda, superficie, link a la publicación y nota), porque suelen ser de portales o de otras inmobiliarias. El panel muestra el valor por m² de cada uno, que calcula el dominio.
- **Fotos** de la visita: hasta 30, JPG, PNG o WebP de hasta 15 MB. Se guarda la original en el storage privado y se sirve desde la ficha a quien ve la tasación. Una foto borrada se saca del storage con un job.
- Editar, cargar el resultado, subir o borrar fotos y cambiar el estado piden `appraisals:update`; borrar y restaurar, `appraisals:delete`. Todo eso además pide ver la tasación (ser productor o tasador, o "Ver tasaciones de otros").

### 6.3 Estados

**Solicitada → Visita agendada → Tasada → Ingresada (convertida)**, y **Descartada**.

| Desde           | Puede pasar a                             |
| --------------- | ----------------------------------------- |
| Solicitada      | Visita agendada, Tasada, Descartada       |
| Visita agendada | Solicitada, Tasada, Descartada            |
| Tasada          | Ingresada (solo al convertir), Descartada |
| Descartada      | Solicitada (se reabre)                    |
| Ingresada       | — (final)                                 |

- Para agendar la visita hace falta su fecha; con la visita agendada, la fecha no se puede borrar.
- Para marcarla **tasada** hace falta un valor sugerido (de venta o de alquiler); una tasada no se puede quedar sin valores.
- "Ingresada" no se elige a mano: la marca la conversión en propiedad. Una tasación ingresada ya no se edita, no cambia de estado y no suma ni borra fotos.
- Una tasación en la papelera no se edita.

### 6.4 Historial, supresión y unificación

- Todo cambio queda en el historial de la tasación (`appraisal.created`, `appraisal.updated` y `appraisal.result_recorded` con solo los campos que cambiaron, `appraisal.status_changed`, `appraisal.photo_added`, `appraisal.photo_deleted`, `appraisal.converted`, `appraisal.report_downloaded`, `appraisal.deleted`, `appraisal.restored`), con el solicitante en `client_ids`. Los montos se guardan en centavos con su moneda.
- Si se suprimen los datos del solicitante, sus tasaciones se borran físicamente por tandas, con su historial, sus fotos y los archivos de las fotos.
- Si se unifica el solicitante con otro contacto, sus tasaciones pasan al principal (`appraisal.client_merged`).

### 6.5 Convertir en propiedad

- "Convertir en propiedad", en la cabecera de una tasación **tasada**, pide `appraisals:update` y `properties:create` (dar de alta propiedades). Convertirla dos veces se rechaza.
- La tasación pasa a **Ingresada**, guarda el ID de la propiedad nueva y emite `AppraisalConverted` en la misma transacción (`appraisal.converted` en su historial).
- Un job de properties reacciona y crea la **propiedad en borrador** con ese ID: tipo, dirección (en la calle; altura, ubicación y coordenadas se completan en la ficha), superficies, ambientes, dormitorios, baños y estado de conservación, **una operación por cada valor sugerido, al máximo**, el productor como captador con su sucursal, el tasador, el **solicitante como propietario** y una copia de las fotos (la primera es la portada; se generan las miniaturas como en cualquier galería). El código de referencia sale de la numeración de Mi empresa. Queda en el historial de la propiedad (`property.created_from_appraisal`, con la tasación de origen).
- Mientras el job crea la propiedad, la ficha dice "Creando la propiedad…"; después muestra su código con el link. Es idempotente: si el evento llega dos veces, la propiedad no se duplica.
- Si las superficies de la tasación no cierran (cubierta mayor que la total), la propiedad se crea sin ellas.
- La ficha de la propiedad muestra la **tasación de origen** en "Información interna": código con link a la tasación, estado y valores sugeridos (#110). Se lee por la API pública de appraisals (`GetSourceAppraisal`, por el ID de la propiedad que guardó la tasación); solo la ve quien puede ver esa tasación (`appraisals:read`, con la regla de productor y tasador). Si la tasación está en la papelera, lo aclara.

### 6.6 Informe en PDF

- "Descargar PDF", en la cabecera, arma el **informe de tasación** para entregárselo al propietario. Está si la tasación está **tasada o ingresada** y tiene un valor sugerido; lo descarga quien puede ver la tasación (`appraisals:read`, con la misma regla de productor y tasador).
- Lleva el logo y el nombre de Mi empresa, el código, el tipo y la dirección, para quién se preparó, quién la tasó, los datos de la propiedad (superficies, ambientes, dormitorios, baños y estado), los **valores sugeridos** (mínimo y máximo de venta y de alquiler mensual), el **valor por m²** del rango sugerido (sobre la superficie total o, si no está, la cubierta), los **comparables** con su precio, superficie y valor por m² y su **promedio por m²** por moneda, las **observaciones**, las **fotos** (la primera arriba, el resto de a dos por fila, recortadas para imprimir), el contacto del tasador y de la sucursal, y un recuadro que aclara el alcance: valores orientativos, no es una tasación judicial ni bancaria. Se arma con react-pdf (ADR 0051), con la tipografía y los colores de los PDF de la ficha.
- Se arma en el momento, sin job: el archivo es `Tasacion-TAS0001.pdf` y no se guarda. Cada descarga queda en el historial (`appraisal.report_downloaded`).

---

## 7. Reportes

### 7.0 Inicio: pendientes y estado de la cartera (#15)

La pantalla de inicio del panel (`/`). Son consultas de solo lectura del módulo `reporting`: un caso de uso por widget, cada uno con su propio límite. Solo se consultan los widgets de la vista elegida.

**Alcance**: Inicio muestra la cartera con el alcance de los permisos de oportunidades. Un agente ve lo suyo, un gerente lo de su sucursal (`opportunities:read-branch`) y quien ve todas las oportunidades (`opportunities:read-all`), todo. Sin ese permiso, cada usuario ve solo lo suyo. Lo "suyo" es lo que tiene a cargo: el agente de la oportunidad y de la reserva, y el captador de la propiedad y del emprendimiento. Los filtros de **agente** (con `users:read`) y **sucursal** (con `branches:read`) achican el resultado, nunca lo amplían.

**Pendientes** (`/`): la pantalla empuja a actuar.

- **Franja de urgencias**: una tarjeta por pendiente, con el total, su urgencia (al día, pide atención, atrasado) y el caso más urgente ("La más vieja es de …, hace 19 días"). Las tarjetas son el filtro: debajo se ve solo la lista de la activa (`?pendiente=consultas|contactar|firmas|avisos`). Sin el param, arranca activa la más urgente.
- **Lista de la tarjeta activa**: sus primeras 5 filas, el total y "Ver las otras N"; "Ver todas" abre el módulo con los mismos filtros. Cada fila lleva su antigüedad pintada con la urgencia y sus acciones.
- **Urgencia** (decisión del 2026-10-19, regla en el dominio de `reporting`): consulta sin asignar u oportunidad sin contactar, ámbar al día y rojo a los 3 días; reserva, roja si la fecha estimada pasó y ámbar si es dentro de 7 días; aviso de portal, rojo con error y ámbar pausado o con pago requerido.

| Widget                  | Qué muestra                                                                                                                                       | Acciones de cada fila                                                                         | Permiso                                                                   |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| Consultas sin asignar   | Las pendientes de la bandeja, la más vieja primero, con su antigüedad y el comienzo del mensaje. Se ven todas y solo las filtra la sucursal       | Asignar (el diálogo de la bandeja) y WhatsApp                                                 | `inquiries:read`                                                          |
| Pendientes de contactar | Oportunidades en la categoría "nuevo", la que más espera primero (desde el último cambio de estado)                                               | WhatsApp, Llamar y "Ya lo contacté" (pasa al primer estado activo de la categoría contactado) | `opportunities:read`                                                      |
| Próximas firmas         | Reservas activas con la firma estimada en los próximos 30 días, incluidas las vencidas                                                            | Ver la reserva                                                                                | `reservations:read` y `properties:read`                                   |
| Avisos con problemas    | Publicaciones con error, pausadas por el portal o esperando un pago (las de Error y Revisar en Difusión), primero las que fallaron, con el motivo | Corregir el aviso (pestaña Difusión de la ficha)                                              | `portals:publish` o `portals:manage`, con la función de portales prendida |

**Estado actual** (`/?vista=estado`):

- Contadores: clientes con al menos una oportunidad abierta (ni ganada ni perdida), propiedades disponibles y emprendimientos en comercialización.
- Oportunidades abiertas por canal de origen, con su porcentaje, y por estado (los estados editables activos de las categorías abiertas, en su orden). En Tokko el contacto _es_ la oportunidad; acá están separados, así que se cuentan oportunidades.
- Propiedades por estado (sin las de la papelera).
- Listados paginados (10 por página, cada uno con su param en la URL) de propiedades disponibles (código, título, tipo y barrio, precio por operación y captador) y de emprendimientos en comercialización (con sus unidades disponibles).

Cada bloque aparece solo con el permiso de su módulo. **No se construye**: la pestaña Performance (va con Reportes) y los widgets de eventos, tareas y visitas autogestionadas. Los vencimientos de contratos de alquiler se suman con `rentals`.

### 7.0.1 Noticias (#16)

El feed de actividad de la empresa (`/noticias`, permiso `news:read`). Se lee del historial (`audit_log`): ningún módulo escribe noticias aparte. El módulo `audit` decide qué entradas son noticia y de qué tipo (`newsKindOf`):

| Tipo                  | Entradas del historial                                                                           |
| --------------------- | ------------------------------------------------------------------------------------------------ |
| Contactos nuevos      | Alta del contacto, también la que registra el agente de IA o la web                              |
| Contactos reasignados | Reasignación de agente, con el agente nuevo                                                      |
| Contactos borrados    | Baja a la papelera                                                                               |
| Nuevas propiedades    | Alta, también la que sale de una tasación                                                        |
| Cambios de estado     | Cambio de estado, con el anterior                                                                |
| Cambios de operación  | Edición que cambia las operaciones ofrecidas (venta, alquiler…), aunque también cambie un precio |
| Cambios de precio     | Edición que cambia un precio o su moneda, con el anterior (sube o baja)                          |
| Reservas              | Reserva, reserva caída y reserva firmada                                                         |

La pantalla es un **resumen por período**, no un feed cronológico:

- **Período**: Hoy (por defecto), Ayer o Últimos 7 días (hoy incluido), en días de Buenos Aires. Va en la URL (`?periodo=ayer`, `?periodo=semana`).
- **Resumen**: una frase con lo que pasó en el período ("Hoy hubo 5 novedades: 2 propiedades nuevas, 1 reserva…"), con enlace a cada sección, y un gráfico de barras con la actividad de los últimos 7 días (cada barra de hoy y ayer lleva a ese día; las demás, a la semana).
- **Secciones**: una por tipo de noticia, en el orden de la tabla de arriba empezando por las de propiedades. Las de propiedades son tarjetas con la foto de portada, una pastilla con lo que cambió (variación del precio, estado nuevo, "Reservada"…), el título, el cambio y su autor. Las de contactos son una lista con nombre, etiquetas, lo que pasó, autor y hora. Las secciones sin novedades no se muestran.
- **Tarjetas**: una por propiedad o contacto, por día y por tipo. Muestran la entidad como está hoy y la novedad más reciente de ese tipo ese día; si hubo más, un enlace "+N cambios" lleva al historial de la ficha. En "Últimos 7 días" cada tarjeta dice también el día.
- **Paginado** en la base por sección (6 tarjetas de propiedades o 5 filas de contactos por tanda), con "Ver N más". El gráfico cuenta por día las mismas tarjetas que las secciones (entidad, día y tipo).
- **Tipos**: el selector "Mostrando N tipos de noticias" se guarda por usuario en una cookie y oculta las secciones que no se eligieron.
- **Alcance**: lo define "Noticias" en Mi empresa → General. Con "Sucursal", cada usuario ve las propiedades y contactos de su sucursal; un usuario sin sucursal ve todo. Las reglas de lectura de propiedades y contactos no se aplican al feed: se ve la novedad aunque no se pueda abrir la ficha.
- Los avisos a cada usuario (lo que le asignan) van en la campana de la barra (§9, #112).

### 7.1 Ventas y orígenes

- Operaciones cerradas (ventas y alquileres) por período, agente, tipo de propiedad y zona.
- **Origen** de cada operación: qué canal trajo al cliente que cerró.
- Montos y comisiones (si se cargan).
- Tiempo promedio de venta o alquiler.

### 7.2 Clientes y orígenes

- Clientes nuevos por período y por origen: bot de WhatsApp, web chat, portales, referido, etc.
- Embudo de conversión por origen (nuevo → contactado → visita → cierre).
- Clientes por agente y tiempo de primera respuesta.
- Catalogación del bot: cuántos fueron venta, alquiler, tasación u otra inmobiliaria.
- Oportunidades en "Aplica a otra inmobiliaria": cuántas hay, cuántas se derivaron a socias y cuántas volvieron a Norde. Sirve para detectar **qué stock falta**, por ejemplo zonas o tipos muy pedidos.
- Clientes que llegaron por **más de un canal**.

### 7.3 Extra sugerido

- **Costo por canal**: tokens de OpenAI y mensajes de WhatsApp por mes. El bot ya registra el uso por turno.
- **Estado de publicaciones en portales**: publicadas, con error, pausadas.

---

## 8. Agente de soporte interno

Un asistente de IA dentro del panel, para el equipo de Norde:

- **Soporte en dudas generales**: responde "¿cómo cargo un emprendimiento?", "¿cómo convierto una tasación en venta?", etc.
  - Se basa en un **manual de uso** del sistema (documentos markdown), con búsqueda sobre el manual (RAG simple, o incluido en el prompt si el manual es corto).
  - Reutiliza el núcleo del agente del módulo 1, con otras instrucciones y otras tools.
- **Derivar a soporte real**: si no sabe responder o hay un error, crea un ticket o envía un mail al soporte técnico (SurisCode) con el contexto: usuario, pantalla y conversación.
- Opcional, más adelante: tools de solo lectura para consultas como "¿cuántas propiedades en alquiler tenemos en Palermo?".

---

## 9. Transversal

- **Bandeja de conversaciones** (del módulo 1):
  - Ver conversaciones de WhatsApp y del web chat.
  - Tomar el control, responder y devolver al bot.
  - Filtrar por agente y por estado.
- **Buscador de la barra superior**: busca contactos, propiedades, emprendimientos y agentes desde cualquier pantalla (también con Ctrl+K).
  - Los íconos a la derecha del input eligen dónde buscar; se pueden marcar varios. Sin ninguno marcado busca en todos. La elección se recuerda en una cookie del navegador.
  - Desde dos letras, despliega los primeros 5 resultados de cada tipo, agrupados, con un link "Ver los N" al listado del módulo filtrado por el texto. Las flechas recorren los resultados y Enter abre la ficha (un agente abre su panel en Usuarios).
  - Reusa el listado de cada módulo (caso de uso `GlobalSearch` en `reporting`): cada uno aplica sus permisos y su alcance (un agente ve sus contactos). Un tipo que el usuario no puede ver no aparece; los agentes requieren `users:read`.
  - En mobile, un botón de lupa abre el buscador arriba de la pantalla.
- **Notificaciones** (la campana de la barra superior, ADR 0040 y 0043), en dos pestañas: "Avisos", lo que le toca a quien entra, y "Procesos", lo que corre en los jobs. El número de la campana suma los avisos sin leer y los procesos en curso; cada pestaña muestra el suyo. Al abrirla va a "Avisos", salvo que no haya avisos sin leer y sí procesos en curso.
- **Avisos** (#112): solo dentro del panel; ni email ni WhatsApp.
  - Hoy avisan las asignaciones: "Te asignaron el contacto…", "…una oportunidad de…" y "…una consulta de…", con el nombre de hoy del contacto. Cada aviso lleva a la ficha del contacto (las oportunidades y las consultas, a su pestaña Búsquedas).
  - No se avisa a quien se asigna algo a sí mismo ni cuando solo cambia la sucursal. Una consulta asignada se anuncia una vez, como consulta, aunque también le cambie el agente al contacto y a la oportunidad.
  - Abrir un aviso lo marca leído; "Marcar todos como leídos" marca los demás. De a 10, con "Ver más" hasta 50. Con la campana cerrada, las no leídas se vuelven a contar cada minuto.
  - Un contacto suprimido se lleva sus avisos; los de un duplicado unificado pasan al contacto que queda.
  - Pendiente (#112): las preferencias por tipo con un interruptor general, y el resto del catálogo (productor y tasador asignados, cambios en contactos y propiedades, unificaciones, búsquedas con coincidencias nuevas, borrados y restauraciones, reservas por vencer, interacción del cliente con las fichas, importaciones).
- **Procesos** (ADR 0040): los procesos que corren en los jobs, para saber qué se está procesando y cuándo termina.
  - Muestra las fotos y planos procesándose (agrupados por ficha y por quien los subió; las que trajo una importación de Tokko, en una sola tarea "Fotos de la importación de Tokko" a nombre de quien la pidió, que sigue en curso después de que la importación termina), las importaciones (contactos, propiedades por planilla o por la API de Tokko, unidades y usuarios de Tokko), las acciones masivas de oportunidades, los PDF de la ficha y de una selección del buscador y, para quien ve todos, las publicaciones en los portales.
  - Cada uno con su estado (En espera, Procesando, Listo, Con error; las fotos dicen "Generando variantes"), su avance si se conoce ("1.200 de 2.780", con barra), las filas con problemas o el motivo del error, y un link: el reporte de la importación, la pestaña Multimedia o Difusión de la ficha, la descarga del PDF, Usuarios o el pipeline.
  - El número de la campana cuenta los que siguen en curso. Mientras hay alguno, vuelve a preguntar cada 15 segundos (cada 5 con el panel abierto); sin nada en curso no pregunta.
  - Cada usuario ve lo que pidió. Con el permiso `background-tasks:read-others` (el administrador lo tiene) aparece "Míos / Todos": lo de los demás, lo del sistema y los portales.
  - Los terminados se muestran una semana o hasta "Limpiar terminados" (se recuerda en una cookie del navegador). De a 10, con "Ver más" hasta 50.
  - Las exportaciones no aparecen: se arman en la misma descarga, no en un job.
- **Tutoriales guiados** (botón "?" de la barra superior, a la derecha del tema): recorren la pantalla paso a paso con driver.js, para que alguien que empieza en Norde aprenda a usarla.
  - Hay uno por pantalla principal: Inicio (que además presenta el menú, el buscador, la campana y la cuenta), Noticias, Oportunidades, Contactos y su ficha, Consultas, Propiedades y su ficha, Emprendimientos y su ficha, Tasaciones y su ficha, Reservas y Difusión. En las demás pantallas (Mi empresa, importaciones, comparar) el botón no aparece.
  - Cada paso resalta un elemento marcado con `data-tour`. Los pasos cuyo elemento no está en pantalla (sin permiso, sin datos, otra vista, otra pestaña o mobile) se saltean solos.
  - Los recorridos viven en `apps/gestion/src/features/shell/tours/panel-tours.ts`; un test verifica que cada paso apunte a un `data-tour` que existe.
  - No se abren solos ni se guarda quién los vio.
- **Sin API interna**: el sitio web, el agente de IA y los jobs llaman a los **mismos casos de uso** de `@norde/core`, contra la misma base (ver [arquitectura.md](../arquitectura.md)).
- **Archivos**: fotos, planos y PDFs en Cloudflare R2 (S3 compatible, ADR 0018), con thumbnails optimizados. El bucket es privado: el panel sirve cada archivo después de autorizarlo.
- **Notificaciones**: los avisos a cada usuario viven en la campana del panel (módulo `notifications`, ADR 0043). Los avisos por mail o WhatsApp a usuarios del panel no se construyen (#112).
- **Tareas programadas**: cálculo de IPC, avisos de vencimiento, sincronización con portales y cruce de oportunidades. Corren como jobs de pg-boss en el proceso `apps/gestion` (ADR 0021).
- **Backups** diarios de la base de datos.

---

## 10. Stack y arquitectura

El stack, la estructura del monorepo, las capas y las reglas están en **[docs/arquitectura.md](../arquitectura.md)**.

Resumen de lo que aplica a este módulo:

- **`apps/gestion`** (Next.js 16) es **solo presentación**: pantallas, Server Actions delgadas y login (Better Auth).
- Toda la lógica de este documento (clientes, oportunidades, propiedades, alquileres, IPC, tasaciones, reportes) vive en **`@norde/core`**, organizada por módulo. La usan también el agente de IA y la web.
- El relay del outbox y los jobs (IPC, vencimientos, portales, alertas) corren en el mismo proceso de **`apps/gestion`**, arrancados desde `instrumentation.ts` (ADR 0021). Dónde entran los webhooks de portales se define en #14.
- Específico del panel:
  - Tablas con TanStack Table y paginación del lado del servidor.
  - Formularios con react-hook-form y los mismos schemas Zod del core.
  - Exportaciones con `exceljs`.
  - Mapa con Leaflet + OpenStreetMap (o Google Maps).

> Alternativa evaluada: armar el sistema de gestión dentro del admin de Payload, que trae alta, baja y modificación, roles y versiones de fábrica. Se descarta porque la idea es usar Payload solo para contenido editorial, y porque la gestión (alquileres, IPC, portales, bandeja de conversaciones) necesita pantallas y flujos a medida.

---

## 11. Plan de trabajo sugerido

| Fase                    | Alcance                                                                                                                            |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| **F1: Base**            | Autenticación, usuarios y roles, auditoría, estructura del panel                                                                   |
| **F2: Propiedades**     | Alta, baja y modificación de venta, alquiler y emprendimientos; fotos; mapa; exportar a Excel; API de lectura para la web y el bot |
| **F3: Clientes**        | Alta, baja y modificación, asignación a agente, orígenes, exportar a Excel; recibir clientes del bot                               |
| **F4: Conversaciones**  | Bandeja y handoff con el agente de IA                                                                                              |
| **F5: Alquileres**      | Contratos, IPC, notificaciones, vencimientos                                                                                       |
| **F6: Tasaciones**      | Alta, baja y modificación, convertir a venta                                                                                       |
| **F7: Portales**        | MercadoLibre primero (API pública), después Zonaprop y Argenprop según el acceso                                                   |
| **F8: Reportes**        | Ventas y orígenes, clientes y orígenes                                                                                             |
| **F9: Soporte interno** | Manual de uso y agente de soporte                                                                                                  |

---

## 12. Preguntas abiertas

1. **Migración**: ✅ Definido. Norde usa **Tokko Broker**; este sistema lo reemplaza y hay que migrar sus datos (ver §13 y la sub-issue de migración).
2. **Cobranzas de alquileres**: ¿están en alcance?
3. **Comisiones**: ✅ Definido. La reserva registra la comisión en porcentaje y/o monto (§4.9); los reportes se definen al final.
4. **Cuántos usuarios** y roles reales tiene el equipo.
5. **Portales**: ¿Norde ya tiene cuentas activas en Zonaprop y Argenprop? ¿Con qué plan o acceso?
6. **"Oportunidades cross platform"**: ✅ Definido (sección 3.3).
7. **Inmobiliarias socias**: ¿se registran en el sistema, con contacto y zonas? ¿Hay acuerdo de comisión por referido que convenga registrar?

---

## 13. Reemplazo de Tokko Broker

El sistema de gestión reemplaza a **Tokko Broker**, el CRM que Norde usa hoy (4.642 contactos y 173 propiedades al 30/09/2026). La referencia funcional es el relevamiento de Tokko (documento privado en claude.ai, enlazado desde la épica). El backlog es la épica [#1](https://github.com/Toffias/norde-propiedades/issues/1), con una sub-issue por módulo:

| Fase                      | Sub-issues                                                                                                                                  |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. Base                   | #19 modelo de datos y migración inicial (va primero) · #2 base del panel · #3 usuarios, roles y sucursales · #4 configuración de la empresa |
| 2. Cartera                | #5 propiedades · #6 ficha de propiedad · #7 emprendimientos                                                                                 |
| 3. Clientes y comercial   | #8 contactos · #9 oportunidades · #10 consultas · #11 seguimiento comercial                                                                 |
| 4. Operaciones y portales | #12 tasaciones · #13 reservas · #14 difusión en portales                                                                                    |
| 5. Tablero y avisos       | #15 inicio · #16 noticias y notificaciones                                                                                                  |
| 6. Migración y corte      | #17 migración desde Tokko (el mapeo se diseña en la fase 1; el corte va al final)                                                           |

### 13.1 Fuera de alcance

Decidido el 01/10/2026: Chat, Red Tokko Broker (y el inventario de Zonaprop en el buscador, redes y asociaciones, comisión compartida con colegas), Calendario y eventos, Tareas, sincronización con Google Calendar y Outlook, Reportes (y la pestaña Performance de Inicio, que se definen al terminar el sistema), Sitios web (los reemplaza `apps/web`), Facturación y API key de Tokko, e integración Asiprop (la reemplaza el módulo `rentals`, §5).

Decidido el 02/10/2026 (#50), porque Norde no las usa ni las configuró en Tokko:

- **No se construyen**: importar listas de propiedades (la función de Tokko; la migración de la cartera desde la exportación de Tokko sí, §4.10), la configuración de Reservas (gerentes de reservas, etiqueta obligatoria para reservar y notificaciones propias; el módulo sigue en #13), la supervisión de propiedades (administradores de cartera), la validación legal o tributaria antes de publicar en portales, un proveedor de email propio (SMTP; los emails salen por Resend), la ficha y el PDF en inglés, y las búsquedas similares automáticas para consultas web.
- **Construidas pero ocultas**, cada una con su variable de entorno apagada por defecto en `apps/gestion`: marca de agua, códigos de referencia por tipo, usuario, equipo o sucursal, equipos y atributos personalizados (§3, §14).
- **Se mantienen**: Roles, aunque hoy hay un solo grupo, y la importación de contactos desde Excel (#8).

### 13.2 Reglas que surgen del reemplazo

- **Mono-tenant**: Norde es la única inmobiliaria. La configuración "por tenant" de Tokko es un único registro de configuración de la empresa.
- **Todas las grillas se paginan en el servidor** (ver `CLAUDE.md`, "Listados: siempre paginados en el servidor").
- **Cliente y oportunidad separados** (§3). En Tokko el contacto _es_ la oportunidad; acá un cliente tiene varias oportunidades y el pipeline muestra oportunidades.
- El modelo de datos del relevamiento (C# / EF Core, multi-tenant) es solo referencia de campos: se rediseña en Drizzle por módulo.
- Las capturas del relevamiento tienen datos reales de clientes: no se copian al repo, ni a issues ni a PRs.

---

## 14. Mi empresa: configuración de la empresa (#4)

Módulo `settings`. Es un único registro de configuración (mono-tenant). Todo cambio queda en el historial con su diff. La configuración la ve y la cambia solo el Administrador (`settings:*`).

### 14.1 Secciones

"Mi empresa" se despliega en el sidebar con seis grupos, y cada grupo muestra sus secciones como pestañas (un grupo de una sola sección no lleva pestañas). Cada grupo lleva a su primera sección, que nunca es una de las ocultas por flag. La config vive en `apps/gestion/src/features/shell/company-navigation.ts`.

| Grupo        | Secciones                                                                 |
| ------------ | ------------------------------------------------------------------------- |
| General      | Datos (`/general`), Email, Marca de agua\*, Códigos\*                     |
| Publicación  | Portales, Ficha y PDF                                                     |
| Catálogos    | Propiedades, Ubicaciones, Servicios y ambientes, Etiquetas, Oportunidades |
| Equipo       | Usuarios, Roles, Sucursales, Equipos\*                                    |
| Archivos     | Archivos                                                                  |
| Agente de IA | Logs de IA                                                                |
| Sistema      | Logs de errores                                                           |

\* Ocultas por flag (#50).

| Sección (`/mi-empresa/…`) | Qué guarda                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| General                   | Nombre, logo (si está cargado, reemplaza al isotipo de Norde en el sidebar y lo ve cualquier usuario; los PDF usan siempre este), **logo para fondos oscuros** (opcional: se usa en el sidebar, que es oscuro en los dos temas, y en el tema oscuro de la web; sin cargar, se usa el logo), zona horaria (por defecto `America/Argentina/Buenos_Aires`), alcance de Noticias, **cotización del dólar** (pesos por dólar, a mano; el buscador de la web la usa para comparar precios en pesos y en dólares, y vacía no convierte; #207). También guarda la URL de propiedades y de emprendimientos en la web (con `{id}` o `{slug}`), pero por ahora no se edita desde el panel |
| Marca de agua             | Logo, tamaño (5 % a 50 % del ancho), posición (9), opacidad. Se aplica a las fotos de portales y PDF; hay vista previa sobre una foto de muestra, sin guardar                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Propiedades               | Columnas del buscador, tipos de propiedad y la **portada de las reservadas**: el banner "Reservado" (PNG, JPG o WebP de hasta 2 MB; sin cargar, una franja roja de fábrica). Va pegado al borde izquierdo de la portada, a un quinto del alto, con el 65 % del ancho (sin pasar el 30 % del alto).                                                                                                                                                                                                                                                                                                                                                                             |
| Portales                  | Pie de la descripción con variables: `{codigo}`, `{telefono_sucursal}`, `{email_sucursal}`, `{whatsapp_sucursal}`, `{url_web}`. Otra variable es un error                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Email                     | Nombre del remitente y dirección de respuesta. La dirección de envío y la API key de Resend van por entorno. Botón de email de prueba (queda en el historial)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Códigos                   | Prefijos por tipo de propiedad y exclusivos por usuario, equipo o sucursal                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| Ficha y PDF               | Contacto de la empresa (con un texto libre de hasta 6 renglones que reemplaza a los datos de la sucursal, salvo que la sucursal tenga el suyo), datos del agente (mostrar, no mostrar o preguntar al armar el PDF), precio, dirección al enviar y al descargar (exacta, aproximada u oculta), fotos del emprendimiento en las unidades, color de marca de todos los PDF (con contraste de al menos 3:1 con el blanco)                                                                                                                                                                                                                                                          |
| Logs de IA                | No guarda nada: muestra el consumo del agente de IA y cada vez que un tope dejó a alguien sin respuesta, con la variable de entorno que lo configura (ADR 0058). Ver la sección 14.5                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Logs de errores           | No guarda nada: muestra los errores que loguearon el panel, el agente y el sitio (ADR 0061). Ver la sección 14.6                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Archivos                  | Gestor de archivos de la empresa                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

> **Ocultas (#50).** Códigos (`REFERENCE_CODES_ENABLED`): Norde usa solo el prefijo general. Apagada (por defecto), la pestaña no se muestra y su ruta responde 404, y toda alta recibe el prefijo general. La marca de agua (`WATERMARK_ENABLED`) está prendida por defecto desde #268: Norde pone su logo abajo al centro de las fotos.

### 14.2 Códigos de referencia

- Si aplican varios prefijos, gana el más específico: usuario, equipo, sucursal, tipo de propiedad y, por último, el general (`P`), que siempre existe y no se borra.
- Cada prefijo tiene su propio correlativo; el código es el prefijo + 4 dígitos (`CAS0012`). Dos numeraciones no pueden compartir prefijo.
- El número se toma de forma atómica: dos altas en paralelo nunca reciben el mismo. La numeración saltea los códigos ya cargados a mano; puede haber huecos, nunca repetidos.
- Cambiar un prefijo no cambia los códigos ya entregados.
- La edición manual del código en la ficha llega con #5.

### 14.3 Gestor de archivos

- Carpetas en árbol (hasta 8 niveles), con nombre único dentro de cada carpeta. Archivos de hasta 25 MB: PDF, documentos, planillas, imágenes y ZIP.
- Borrar un archivo lo manda a la papelera, que es paginada y permite restaurar. Una carpeta se borra solo sin subcarpetas ni archivos activos; sus archivos de la papelera pasan a la raíz.
- Permiso `company-files`: el Administrador hace todo; Gerente y Agente ven, descargan y suben.

### 14.4 Diferencias con Tokko

- Fuera de alcance: facturación y plan, API key, redes y asociaciones, tipos de evento. La configuración de oportunidades, propiedades, reservas, respuestas rápidas y seguimientos vive en la sub-issue de cada módulo.
- Las credenciales del proveedor de email no se cargan en el panel: van por variables de entorno.

---

### 14.5 Logs de IA (ADR 0058)

Pantalla de administrador (`/mi-empresa/logs-ia`, permiso `ai-monitoring:read`) para saber si el agente de WhatsApp o el chat del sitio están dejando gente sin respuesta y qué variable subir.

- **Consumo de las últimas 24 h**: gasto estimado en OpenAI contra `AGENT_DAILY_BUDGET_USD`, turnos del agente (con los fallidos y los audios transcritos), envíos de WhatsApp contra `LIMIT_WHATSAPP_OUTBOUND_PER_DAY` y respuestas del chat contra `LIMIT_WEB_CHAT_REPLIES_PER_DAY`. Se pone ámbar desde el 80 % y rojo al alcanzar el tope.
- **Topes y variables**: cada tope con su variable, la app en cuyo `.env` está, el valor con que arrancó esa app y cuántas veces se alcanzó en 24 h y en 7 días. Los valores los informa cada app: el agente al arrancar y la web con el primer mensaje del chat. Hasta entonces dicen "Sin informar".
- **Topes alcanzados**: grilla paginada, filtrable por tope, con una fila por tope, persona y hora (cuántas veces, desde cuándo). Muestra a quién frenó: el contacto de WhatsApp con el teléfono enmascarado (link a su ficha si ya es contacto), la IP del visitante sin su última parte o "Todos" en los topes de todo el canal.
- Solo muestra: para cambiar un tope se edita el `.env` de la app y se la reinicia. No avisa en la campana.

### 14.6 Logs de errores (ADR 0061)

Pantalla de administrador (`/mi-empresa/logs-errores`, grupo **Sistema**, permiso `system-health:read`) para ver qué falló en el sistema sin entrar al servidor.

- **Qué muestra**: todo lo que el panel, el agente de IA y el sitio loguearon con nivel `error` o `fatal`: excepciones de pantallas, Server Actions y rutas, jobs, webhooks, tools del agente y llamadas a APIs externas que fallaron. Lo de nivel `warn` no aparece.
- **Grilla** paginada en la base, los más recientes primero (orden por fecha), con filtros por app (Panel, Agente de IA, Sitio web), nivel (Error, Fatal) y rango de fechas. Cada fila muestra el mensaje y el error; en mobile, la app y el nivel van debajo del mensaje.
- **Detalle** en el panel lateral: app, nivel, mensaje, tipo y error, el **contexto** (ruta, cola, componente…) y el **stack**.
- **Datos personales**: emails, teléfonos y documentos se guardan enmascarados (`[email]`, `[número]`).
- Se guardan **30 días** y como mucho 30 errores por minuto por app: un error en bucle no llena la tabla. Solo lectura: no se marcan como resueltos. Los errores del navegador siguen yendo solo a Sentry.

## 15. Caja chica (#164)

Reemplaza a `norde-caja`, la app aparte con la que la oficina lleva el efectivo. Módulo `cash`. La etapa 1 deja el dominio, la base y los permisos; la pantalla (`/caja`) llega en la etapa 2.

### 15.1 Cajas y movimientos

- Dos cajas fijas e independientes: **Caja de oficina** y **Caja Osvaldo**. Cada una tiene sus movimientos, saldos y cierres. Agregar una es un cambio de código.
- Un movimiento es un **ingreso** o un **egreso** en pesos, con fecha (día de Buenos Aires, no futura y de los últimos 5 años: algo más viejo es un error de tipeo que obligaría a cerrar miles de meses, #222), concepto (obligatorio, hasta 255 caracteres) y observaciones (hasta 500). El monto se escribe como en la planilla: `125000`, `125.000` o `125.000,50`.
- La caja se ve por **mes calendario**. El saldo inicial de un mes es el acumulado de todos los meses anteriores; la planilla muestra el saldo después de cada movimiento, en orden de fecha y de carga.

### 15.2 Qué se puede hacer en cada mes

| Acción                                  | Mes vigente   | Mes cerrado                          |
| --------------------------------------- | ------------- | ------------------------------------ |
| Cargar                                  | `cash:create` | `cash:create` + `cash:manage-closed` |
| Editar (también cambiarlo de mes)       | `cash:update` | `cash:update` + `cash:manage-closed` |
| Anular el **último** movimiento cargado | `cash:void`   | `cash:void` + `cash:manage-closed`   |
| Borrar cualquier movimiento             | `cash:delete` | `cash:delete`                        |

- Al editar se controlan el mes de antes y el de después: quien no tiene `cash:manage-closed` no puede llevar un movimiento a un mes cerrado.
- Si alguien cargó otro movimiento mientras tanto, anular falla: no se anula algo distinto de lo que se confirmó.
- Anular y borrar no eliminan la fila: el movimiento queda inactivo, deja de sumar y figura en su historial.

### 15.3 Cierre mensual

- Un mes anterior al vigente está **cerrado**. La primera vez que alguien abre la caja en el mes nuevo, se guarda el cierre de los meses que falten, en orden: saldo inicial, ingresos, egresos y saldo final. Cada mes se cierra una sola vez aunque entren dos personas a la vez.
- Si se carga, edita, anula o borra algo de un mes cerrado, se recalculan ese cierre y los siguientes de la misma caja.
- Los cierres quedan seguidos, del primer mes con movimientos al anterior al vigente.

### 15.4 Rol Control de caja y permisos

- Rol de sistema **Control de caja** (`cash-control`): `cash:read`, `cash:create`, `cash:update`, `cash:void` y `cash:export`. El Administrador tiene `cash:*`. Se ajusta desde el ABM de roles.
- `cash:audit` (ver el log de la caja) y `cash:export` (Excel) se usan en la etapa 3.
- Quien solo tiene permisos de caja entra directo a la caja, sin el menú del panel; quien tiene caja y otros permisos ve "Caja" en el menú (etapa 2).

### 15.5 Historial

- Cada movimiento registra su alta, sus ediciones (solo los campos que cambiaron) y su anulación o borrado en `audit_log` (`cash_movement.recorded`, `.updated`, `.voided`, `.deleted`). Cada cierre registra su alta y sus recálculos (`cash_closing.closed`, `.recalculated`). No aparecen en Noticias.
- La caja no emite eventos de dominio: ningún otro módulo reacciona a sus cambios.

### 15.6 Diferencias con `norde-caja`

- Montos en centavos, sin decimales de punto flotante.
- Los usuarios son los del panel: el rol ADMIN / USUARIO de `norde-caja` pasa a ser permisos `cash:*`.
- El log propio se reemplaza por `audit_log`.
- Arranca vacío. Cuando salga a producción se importa una copia de la base MySQL de `norde-caja` (issue aparte).

## 16. Servidor MCP (ADR 0057)

El panel expone un servidor MCP en `/api/mcp` para leer y editar datos desde Claude (Claude Code o Claude Desktop) u otro cliente MCP, sin pasar por las pantallas.

### 16.1 Acceso

- Se habilita con `MCP_API_TOKEN` y `MCP_ACTOR_USER_ID` en el `.env` del panel. Sin ellos, el endpoint no existe.
- El cliente manda el token como `Authorization: Bearer <token>`.
- Actúa como el usuario configurado: tiene sus permisos y cada cambio aparece en el historial a su nombre. Si el usuario se suspende, el MCP deja de funcionar.

Ejemplo con Claude Code:

```bash
claude mcp add --transport http norde-gestion https://<panel>/api/mcp --header "Authorization: Bearer <token>"
```

### 16.2 Qué se puede hacer

- **Propiedades**: buscar (filtros y código), ficha, historial, alta, ubicación, código, operaciones y precios, estado, características, condiciones comerciales, servicios, descripción, atributos personalizados, etiquetas, captador, propietarios, información interna, publicación, papelera y restaurar. Catálogos: ubicaciones, servicios, etiquetas y atributos.
- **Emprendimientos**: buscar, ficha, historial, alta, datos generales, ubicación, detalles, estado, amenities, agentes y chances (con `DEVELOPMENT_CHANCES_ENABLED`), etiquetas, alta de unidades, papelera y restaurar.
- **Contactos**: buscador global (también encuentra agentes), buscar, ficha, historial, actividad, duplicados, alta, edición, reasignación, etiquetas, notas, papelera y restaurar.
- **Portales** (con `PORTALS_ENABLED`): cuentas, créditos y paquetes; publicaciones de una propiedad o un emprendimiento con su estado y último error; estadísticas de un aviso; publicar una propiedad o un emprendimiento, pausar, reanudar, dar de baja, resincronizar y cambiar a simple o destacado o de plan; avisos online de la cuenta y vincularlos; activar o desactivar una cuenta; resumen de Difusión, publicaciones por grupo y alertas; diagnóstico de avisos de MercadoLibre. Conectar y desconectar cuentas se hace en el panel.
- **Diagnóstico** (ADR 0060, permiso `system-health:read`, del Administrador): estado del sistema (eventos pendientes del outbox y jobs de pg-boss por cola en las últimas 24 horas), jobs fallidos (hasta 14 días, por cola), eventos que no llegaron a la cola, procesos en segundo plano, logs de IA y logs de errores (ADR 0061: lo que las apps loguearon como `error` o `fatal`, con stack y contexto). Los errores vuelven con los emails y teléfonos enmascarados, sin los datos del job ni del evento.
- **Configuración** (solo lectura): Mi empresa, configuración de propiedades, códigos de referencia, usuarios y sus permisos, roles, sucursales y equipos.

### 16.3 Reglas

- Cada tool es un caso de uso: mismas validaciones, permisos y auditoría que el panel.
- Las ediciones de una sección de la ficha la reemplazan entera, como el formulario: el cliente lee la ficha y manda todos los valores.
- Los montos se mandan como texto en unidades ("150000") y vuelven en centavos.
- Los listados son paginados en el servidor, como en el panel.
