# Modelo de datos

Tablas del esquema `core` de PostgreSQL, por módulo. El código está en `packages/infra/src/db/schema/` (un archivo por módulo) y las migraciones en `packages/infra/src/db/migrations/`. La `0000_agent_foundation` creó la base del agente; la `0001_management_data_model` suma todo el sistema de gestión (#19).

## Convenciones

- **Mono-tenant**: sin `tenant_id`. La configuración es una tabla de **fila única** por módulo (PK `id boolean default true` + `check (id)`); la migración inserta la fila con sus valores por defecto.
- PK `uuid` v7 generado por la app. `created_at` / `updated_at` los setea la app con `Clock`.
- **Autoría** (`created_by`, `updated_by`): ID del usuario o actor de sistema (`system:agent-ia`). Las tablas de vínculo, que nunca se editan, solo tienen `created_at` y `created_by`. En las tablas de la `0000` son nullable hasta el backfill.
- **Papelera** (`deleted_at`, `deleted_by`) en `clients`, `properties`, `developments`, `saved_searches`, `inquiries`, `appraisals`, `branches` y `company_files`. Los índices de listados son parciales `where deleted_at is null`. `attachments` solo tiene `deleted_at`.
- Plata: `*_cents bigint` + `*_currency text`. Porcentajes `numeric(5,2)`, superficies `numeric(10,2)`, coordenadas `numeric(9,6)`.
- Enums como `text`, validados con Zod al mapear en infra.
- `jsonb` solo para configuración y criterios que no se filtran por SQL.
- **Foreign keys solo dentro de un módulo**. Entre módulos se guarda el ID sin FK, con el comentario `/** <Entidad> del módulo <x>: solo el ID, sin foreign key entre módulos. */`.
- Helpers de columnas comunes: `packages/infra/src/db/schema/columns.ts`.

## Búsqueda de texto

- Extensiones `pg_trgm` y `unaccent` (en `public`), creadas por la `0001`.
- `core.search_normalize(text)`: minúsculas y sin acentos. Es `IMMUTABLE` (usa el diccionario `public.unaccent` explícito), así que se puede usar en columnas generadas.
- `search_text` es una columna generada con índice GIN trigram en `clients` (nombre, email, teléfono, empresa, documento), `properties` (código, título, dirección, calle, barrio, ciudad) y `developments` (código, nombre, dirección publicada, desarrolladora). `locations.normalized_name` también tiene índice trigram.
- Para buscar: `search_text like '%' || core.search_normalize($1) || '%'`.

## Tablas por módulo

Entre paréntesis, los IDs de **otros módulos** que guarda cada tabla (sin FK).

### `identity` (`identity.ts`)

| Tabla                                                            | Qué es                                                                                    |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `users`                                                          | Usuarios del panel. Modelo de usuario de Better Auth (D5) con los campos propios de Norde |
| `sessions` · `accounts` · `verifications`                        | Tablas de Better Auth, con FK a `users` en cascada                                        |
| `roles` · `role_permissions` · `user_roles` · `user_permissions` | Roles y permisos del sistema (ver "Roles y permisos del sistema")                         |
| `branches`                                                       | Sucursales (D8: se modelan aunque haya una sola)                                          |
| `teams` · `team_members`                                         | Equipos                                                                                   |
| `user_favorites`                                                 | Favoritos por usuario (`entity_id` de clientes, propiedades, emprendimientos o búsquedas) |

### `settings` (`settings.ts`)

| Tabla                      | Qué es                                                                 |
| -------------------------- | ---------------------------------------------------------------------- |
| `company_settings`         | Configuración general (fila única); el logo en `logo_storage_key`      |
| `reference_code_sequences` | Numeración de códigos (`CAS0012`), prefijo único, `update … returning` |
| `file_folders`             | Carpetas de archivos de la empresa (árbol con `path` materializado)    |
| `company_files`            | Archivos de la empresa (`uploaded_by`)                                 |

### `clients` (`clients.ts`)

| Tabla                                                          | Qué es (IDs de otros módulos)                                                                                                                                        |
| -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `clients`                                                      | Clientes. `phone_e164` y `email` son los principales y la base de la deduplicación (`agent_id`, `branch_id`). Un unificado queda en la papelera con `merged_into_id` |
| `client_channels`                                              | Canales por los que llegó (WhatsApp, portales)                                                                                                                       |
| `client_phones` · `client_emails`                              | Teléfonos y emails adicionales. `client_phones.phone_match_key` deduplica contra todos                                                                               |
| `client_relations`                                             | Relaciones entre clientes (trabaja en, miembro de, relacionado); las declara `client_id`                                                                             |
| `client_tag_groups` · `client_tags` · `client_tag_assignments` | Etiquetas                                                                                                                                                            |
| `client_activities`                                            | Actividad de la ficha (notas, envíos, reacciones). Reemplaza a `opportunities.notes`                                                                                 |
| `opportunities`                                                | Oportunidades. `status` es la categoría y `stage_id` el estado editable (ADR 0013) (`property_id`, `development_id`, `agent_id`, `branch_id`)                        |
| `opportunity_stages` · `opportunity_close_reasons`             | Estados editables y motivos de cierre                                                                                                                                |
| `opportunity_status_changes`                                   | Historial de estados, para vigencia y conversión. `source_event_id` (único) marca el evento de una regla automática: un cambio por evento                            |
| `opportunity_bulk_operations`                                  | Acciones masivas sobre oportunidades encoladas como job (más de 100): acción, filtro, totales y cursor para retomar                                                  |
| `opportunity_settings`                                         | Estado de cada regla automática (fila única)                                                                                                                         |
| `inquiries`                                                    | Consultas entrantes, idempotentes por (`channel`, `external_id`) (`property_id`, `development_id`, `branch_id`, `assigned_agent_id`)                                 |
| `inquiry_assignment_rules` · `inquiry_assignment_rule_agents`  | Reglas de asignación de consultas: condiciones (jsonb), prioridad, `cursor` del reparto ponderado; sus agentes con peso y orden (`user_id`, `position`)              |
| `inquiry_settings`                                             | Horario de atención y guardia (fila única) (`on_call_user_id`)                                                                                                       |
| `saved_searches`                                               | Búsquedas guardadas (`location_ids`)                                                                                                                                 |
| `featured_listings`                                            | Propiedades destacadas para un cliente (`property_id`)                                                                                                               |
| `shared_listings` · `shared_listing_items`                     | Envíos de propiedades por link, con aperturas y reacciones (`property_id`)                                                                                           |
| `quick_replies`                                                | Respuestas rápidas                                                                                                                                                   |
| `follow_up_settings`                                           | Seguimiento automático (fila única)                                                                                                                                  |

### `properties` (`properties.ts`)

| Tabla                                                                                                | Qué es (IDs de otros módulos)                                                                                                     |
| ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `properties`                                                                                         | Propiedades, con los atributos estándar como columnas (ADR 0014) (`producer_user_id`, `branch_id`, `maintenance_user_id`)         |
| `property_operations` · `property_price_changes`                                                     | Operaciones con su precio, y el historial de precios                                                                              |
| `locations`                                                                                          | Ubicaciones jerárquicas con `path` materializado                                                                                  |
| `property_type_settings` · `property_settings`                                                       | Tipos habilitados y columnas de la grilla (fila única)                                                                            |
| `features` · `property_features` · `development_features`                                            | Catálogo de servicios, ambientes y amenities                                                                                      |
| `property_owners` · `property_appraisers`                                                            | Propietarios y tasadores (`client_id`, `user_id`)                                                                                 |
| `property_tag_groups` · `property_tags` · `property_tag_assignments` · `development_tag_assignments` | Etiquetas de propiedades y emprendimientos                                                                                        |
| `property_custom_attributes` · `property_custom_attribute_values`                                    | Atributos personalizados (EAV, ADR 0014)                                                                                          |
| `favorite_property_searches`                                                                         | Búsquedas favoritas de cada usuario del buscador (filtros con un nombre); no son las de un cliente (`user_id`)                    |
| `media_items` · `attachments`                                                                        | Fotos, planos, videos y documentos de una propiedad **o** un emprendimiento (`check`)                                             |
| `developments`                                                                                       | Emprendimientos (`commercial_contact_client_id`, `producer_user_id`, `branch_id`)                                                 |
| `reservations`                                                                                       | Reservas (D3), con una sola activa por propiedad (`client_id`, `opportunity_id`, `agent_user_id`, `manager_user_id`, `branch_id`) |
| `reservation_settings` · `reservation_managers`                                                      | Configuración (fila única) y gestores (`required_client_tag_id`, `notify_user_ids`, `user_id`)                                    |

### `appraisals` (`appraisals.ts`)

| Tabla              | Qué es (IDs de otros módulos)                                                                                                                                             |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `appraisals`       | Tasaciones. Se convierten en propiedad una sola vez (`requester_client_id`, `appraiser_user_id`, `producer_user_id`, `branch_id`, `location_id`, `converted_property_id`) |
| `appraisal_photos` | Fotos de la tasación                                                                                                                                                      |

El código de la tasación (`TAS0001`) sale de la secuencia `core.appraisal_code_seq` (migración `0030`): las tasaciones tienen numeración propia, separada de los códigos de referencia de las propiedades.

El resultado vive en la fila de la tasación: los valores sugeridos en `sale_*_cents` / `rent_*_cents` con su moneda, y los comparables en `comparables` (jsonb, una lista de `{ address, priceCents, currency, surfaceM2?, url?, note? }` con los centavos como texto). Las fotos (`appraisal_photos`) guardan la clave de la original en el storage privado (`appraisals/<tasación>/photos/<foto>/original`). Al convertir, `converted_property_id` apunta a la propiedad que crea properties, que copia las fotos a su galería y suma al solicitante en `property_owners`.

### `cash` (`cash.ts`)

| Tabla            | Qué es                                                                                                  |
| ---------------- | ------------------------------------------------------------------------------------------------------- |
| `cash_movements` | Ingresos y egresos de las cajas de la oficina (`box`: `office` / `osvaldo`). Anular o borrar no elimina |
| `cash_closings`  | Cierre de cada mes de cada caja (único por `box` + `period`). El alta es el cierre; se recalcula        |

Los montos van en centavos (`amount_cents`, `*_cents`) con `currency` = `ARS`. `period` (`AAAA-MM`) sale de `date` y agrupa la planilla. Solo los movimientos con `status = 'active'` suman al saldo: `voided` es el último del mes anulado y `deleted` uno borrado con permiso. El saldo de cada fila de la planilla se calcula en la consulta, con una suma acumulada por fecha y orden de carga. La migración `0046` crea el rol de sistema `cash-control` (Control de caja) y le da `cash:*` al administrador.

### `portals` (`portals.ts`)

| Tabla                        | Qué es (IDs de otros módulos)                                                      |
| ---------------------------- | ---------------------------------------------------------------------------------- |
| `portal_accounts`            | Cuenta en cada portal, con las credenciales cifradas                               |
| `portal_listings`            | Publicación de una propiedad o un emprendimiento (`property_id`, `development_id`) |
| `portal_listing_daily_stats` | Vistas, contactos y favoritos por día                                              |

`portal_accounts` tiene una fila por portal del catálogo (`mercadolibre` y `mercadolibre_developments`), que se crea al conectar la cuenta; sin fila, la cuenta nunca se conectó. `settings` guarda la cuenta vinculada (`externalAccountId`, `accountName`) y `credentials_encrypted` los tokens de OAuth, cifrados con AES-256-GCM y `PORTALS_SECRET_KEY` (ADR 0022). `portal_listings.portal` apunta a esta tabla, así que un aviso existe solo para una cuenta conectada.

`portal_listings` (migración `0034`, ADR 0024) es un aviso por portal, propiedad y **operación** (`operation`), con un índice único sobre los tres. Un check exige la operación cuando hay `property_id`: los emprendimientos no la llevan.

- `status` dice cómo quedó en el portal: `pending`, `published`, `paused`, `error` o `unpublished`.
- `intent` dice lo que se pidió: `active`, `paused` o `closed`.
- `external_id` y `permalink` son el aviso en el portal, y `last_error` el último rechazo.
- `content_hash` es la huella de lo último que se mandó: si no cambió, la sincronización no llama al portal.

### `notifications` (`notifications.ts`)

| Tabla                      | Qué es (IDs de otros módulos)                                                            |
| -------------------------- | ---------------------------------------------------------------------------------------- |
| `notifications`            | Notificaciones, idempotentes por (`source_event_id`, `user_id`) (`user_id`, `entity_id`) |
| `notification_preferences` | Preferencias por tipo (`user_id`)                                                        |

Los avisos de la campana (ADR 0043, migración `0042`) guardan el tipo (`client.assigned`…), la entidad (`entity_type`, `entity_id`) y en `client_ids` los clientes de los que hablan (el primero, el de la ficha; índice GIN para la supresión y la unificación). No guardan texto: la campana lo arma con el nombre de hoy del contacto. No llevan autoría ni se auditan. La lista de cada usuario usa `notifications_user_created_idx` y el contador de no leídas, `notifications_user_read_created_idx`.

### `conversations` (`conversations.ts`)

`conversations` y `conversation_messages`, de la `0000` (`client_id`).

### `audit` y plataforma (`platform.ts`)

| Tabla                                                   | Qué es                                                                                                                                                                                                                      |
| ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `outbox`                                                | Eventos de dominio pendientes de publicar en pg-boss                                                                                                                                                                        |
| `audit_log`                                             | Historial de cambios con el diff, `source`, `correlation_id` y `client_ids`. Solo de inserción                                                                                                                              |
| `idempotency_keys`                                      | Claves de idempotencia de las altas con el resultado guardado (solo IDs). Técnica, sin auditoría (ADR 0050)                                                                                                                 |
| `error_logs`                                            | Errores que loguearon las apps (`error` y `fatal`), enmascarados. Técnica, sin auditoría; se borran a los 30 días (ADR 0061)                                                                                                |
| `erasure_records`                                       | Constancia de una supresión de datos, sin datos personales                                                                                                                                                                  |
| `import_jobs` · `import_job_errors` · `import_mappings` | Importaciones (Tokko y planillas de contactos, `kind = clients_xlsx`): corridas con su archivo, mapeo y totales, filas que no se importaron (sin datos personales) y equivalencia de IDs (`erased_at` marca los suprimidos) |

## Historial de cambios (`audit_log`)

- Lo escribe cada command en su transacción con el puerto `AuditLog` y los helpers `auditCreated`, `auditUpdated` y `auditAction` (`packages/core/src/shared/application/audit.ts`).
- `changes` es `{ campo: { before, after } }` con valores crudos. Los `bigint` se guardan como `{ "$bigint": "…" }` (`packages/infra/src/db/json.ts`).
- `client_ids` lleva los clientes cuyos datos aparecen en la entrada: la supresión borra por ese índice (GIN).
- **Solo de inserción, por código**: el puerto `AuditLog` solo tiene `record()` y ningún repositorio actualiza ni borra entradas. La única excepción es el caso de uso de supresión de datos (ADR 0015).
- Índices: por entidad (`entity_type`, `entity_id`, `occurred_at`), por tipo de entidad para Noticias (`entity_type`, `occurred_at desc`), `client_ids` y `correlation_id`.

## Roles y permisos del sistema

Es el modelo de ASP.NET Identity, en el módulo `identity`. No tiene nada que ver con los usuarios de Postgres: los tres procesos comparten un solo usuario de base (ADR 0015).

| Tabla              | Equivale a         | Qué es                                                            |
| ------------------ | ------------------ | ----------------------------------------------------------------- |
| `roles`            | `AspNetRoles`      | Grupos de permisos editables desde el panel                       |
| `role_permissions` | `AspNetRoleClaims` | Permisos de cada rol, `recurso:acción` (`recurso:*` otorga todas) |
| `user_roles`       | `AspNetUserRoles`  | Roles de cada usuario (pueden ser varios)                         |
| `user_permissions` | `AspNetUserClaims` | Permisos propios de un usuario: `grant` suma uno, `deny` lo quita |

Permisos efectivos de un usuario: la unión de los permisos de sus roles, más sus `grant`, menos sus `deny`. Esa regla vive en el dominio de `identity` (#3), y con el resultado se arma el `Actor` al iniciar sesión. Los casos de uso deciden con `actor.can(...)`.

Un rol asignado a algún usuario no se puede borrar (`user_roles.role_id` es `on delete restrict`). Al borrar un usuario se borran sus roles y permisos propios.

## Columnas a retirar en la migración contract

Se dejan en la `0001` porque había código que las leía. Se pasan a las tablas nuevas con un backfill y se borran cuando ya nadie las lea.

Las de `properties` (`operation`, `price_cents`, `currency`, `amenities` e `image_urls`, con los índices `properties_listing_idx` y `properties_price_idx`) ya se retiraron: la `0044` las dejó de escribir y la `0045` las borró (#33). La operación y el precio viven en `property_operations`, los servicios y amenities en `property_features`, y las fotos en `media_items`.

| Columna                                                           | Reemplazo                    |
| ----------------------------------------------------------------- | ---------------------------- |
| `opportunities.notes`                                             | `client_activities`          |
| `notifications.title`, `notifications.body`, `notifications.link` | El tipo y los IDs (ADR 0043) |

Después del backfill, también pasan a `not null` las columnas de autoría (`created_by`, `updated_by`) de las tablas de la `0000` y `opportunities.stage_id`.
