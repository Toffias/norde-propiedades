# MercadoLibre: los avisos que creamos se cierran solos

Bitácora de la investigación, para retomarla sin releer todo. Última actualización: 2026-12-11.

**Estado: sin resolver, pero acotado.** ML acepta el aviso, lo activa y **2,4 segundos después** alguien lo cierra. Nuestro sistema no manda nada en ese momento (§3.2). El contenido y la documentación están descartados. Falta saber qué aplicación o proceso ejecuta el cierre (§7).

**Canales externos agotados** (2026-12-11):

- **Tokko** dice que su integración no da de baja publicaciones creadas desde otras integraciones. No está probado, pero no hay a quién más preguntarle: no se le vuelve a consultar.
- **El ejecutivo de cuentas de ML** no nos da soporte técnico porque no somos parte del Developer Partner Program. No se le pide nada más.

Queda probarlo nosotros (§8).

**Atención: UAT quedó conectado a la cuenta de prueba de ML (3773207548), no a la de Norde** (§10). Hay que volver a vincular la de Norde al terminar.

## 1. El problema

- La integración crea el aviso en la cuenta de MercadoLibre de Norde y ML responde bien (HTTP 201, estado `not_yet_active`, "Publicación pendiente" en el panel).
- Entre 1 minuto 40 y 17 minutos después, el aviso pasa a `closed`. El panel de ML dice "Inactiva · Finalizaste la publicación".
- La firma del cierre es siempre la misma: `status: closed`, `sub_status: ["pack_quota_assigned"]`, `tags: []`, sin moderación, sin infracciones, `stop_time` reescrito al momento del cierre y `end_time` intacto.
- Un aviso finalizado a mano desde el panel queda con esa misma firma (probado con `MLA2372094093`). O sea: tiene forma de cierre explícito sobre la cuenta, no de vencimiento ni de moderación.
- `pack_quota_assigned` es normal: lo tienen también los avisos activos de Tokko.

## 2. Entorno

| Dato                  | Valor                                                                                   |
| --------------------- | --------------------------------------------------------------------------------------- |
| Entorno de prueba     | UAT (`appuat.nordepropiedades.com.ar`), con la **cuenta real** de ML de Norde           |
| Cuenta de ML          | `seller_id` 781149187, tipo `real_estate_agency`, tags `brand`, `eshop`                 |
| Tienda Oficial        | 58922 "Norde Propiedades", estado **`offline`** (`status_id` 3), cuenta `LINKED`        |
| Aplicación            | "APZ Inmobiliarias", App ID 4781940428730805                                            |
| Paquete               | "Pack 240 AMBA Mensual", activo hasta 2027-01-03, con cupo Plata libre                  |
| Propiedades de prueba | P0002 (Carhue al 100, Liniers), P0003 (Miralla al 400), P0006 (Miralla al 600, Liniers) |

Lecturas de la cuenta de Norde (diagnóstico del 12-11):

- Estado: `site_status: active`, `required_action: null`, `list.allow: true` y `sell.allow: true` sin códigos, `billing.allow: true`, `seller_experience: ADVANCED`.
- Tags: `nsm_high`, `business`, `brand`, `eshop`, `messages_as_seller`, `real_estate_agency`.
- Paquete `31000930` "Pack 240 AMBA Mensual" (`PMLARE30P240T1`, categoría `MLA1459`, `rotary`, `quota_type: reusable`): 240 avisos Plata, 159 usados, 81 libres, vence 2027-01-03.
- Paquete `30907976` "5 Destaques Oro Premium Free": 5 libres, vence 2026-12-31.
- Tienda `58922`: creada 2023-09-25, categoría `MLA1459`, `tienda.mercadolibre.com.ar/norde-propiedades`.
- `/users/{id}/applications` devuelve solo nuestra aplicación (autorizada el 2026-12-02), con permisos `publish-sync` de lectura y escritura para Mercado Libre y para VIS, `comunication`, `metrics`, `offline_access`.

Reglas de trabajo en UAT:

- Solo se tocan los avisos propios de prueba. Nunca los de Tokko.
- No vincular ni desconectar la cuenta sin que lo pida el usuario.
- Republicar consume un cupo Plata: solo con el OK del usuario.

## 3. Avisos de prueba

Horas en UTC (Argentina = UTC-3).

| Aviso                                 | Creado         | Cerrado  | Vivió       | Qué tenía de nuevo                                                       |
| ------------------------------------- | -------------- | -------- | ----------- | ------------------------------------------------------------------------ |
| `MLA4267074504` (P0002)               | 12-02 15:31:20 | 15:37:35 | 6 min 15 s  | Primera prueba                                                           |
| `MLA2347660829` (P0003)               | 12-04 01:42:39 | 01:45:01 | 2 min 22 s  |                                                                          |
| `MLA4273081902` (P0003)               | 12-04 01:47:59 | 01:49:39 | 1 min 40 s  |                                                                          |
| `MLA2354398509` (P0002)               | 12-05 18:44:42 | 18:46:23 | 1 min 41 s  | Reenvío de la descripción aparte                                         |
| `MLA2366882565`                       | 12-09 12:24:55 | 12:26:34 | 1 min 39 s  |                                                                          |
| `MLA4301870564` (P0002)               | 12-10 15:51:35 | 16:09:04 | 17 min 29 s | Paquete recién pagado                                                    |
| `MLA4301902314`                       | 12-10 16:25:01 | 16:38:16 | 13 min 15 s |                                                                          |
| `MLA4302203738`                       | 12-10 17:37:54 | 17:46:31 | 8 min 37 s  | Atributos al nivel de Tokko (primera tanda)                              |
| `MLA4303292876` (P0006)               | 12-10 23:13:01 | 23:14:42 | 1 min 41 s  | Expensas, mascotas, bauleras; contacto con área separada. Calidad 0,25   |
| `MLA4303756966` (P0006)               | 12-11 01:02:45 | 01:04:30 | 1 min 45 s  | Los 30 atributos de Tokko, horario, unidad, email                        |
| `MLA4304113042` (P0006)               | 12-11 02:07:04 | 02:08:46 | 1 min 42 s  | **Tienda Oficial 58922 enviada** (antes iba `null`). Calidad 0,5         |
| `MLA4304091296` (P0006)               | 12-11 02:19:17 | 02:24:12 | 4 min 55 s  | Tópico `items` activado: llegan notificaciones                           |
| `MLA4304268826` (alquiler, Mataderos) | 12-11 02:49:26 | 02:51:09 | 1 min 43 s  | Registro completo: **se activó a las 02:51:07 y se cerró 2,4 s después** |

Avisos de contraste:

- **`MLA2372094093`**: creado desde Tokko en la misma cuenta, misma categoría (MLA401686) y Plata. ML lo procesó (calidad 0,25) y seguía vivo a los 4 min 32 s, cuando el usuario lo finalizó a mano porque era un aviso falso.
- **Cuenta personal del usuario** (sin Tienda Oficial, sin paquete): con nuestra misma aplicación y el mismo código, el aviso quedó en "falta de pago", se pagó y **quedó publicado**.

### 3.1 Primera prueba con notificaciones (`MLA4304091296`)

Todavía sin poder leer el estado en cada notificación (ML rechazaba la lectura con 403):

| Hora          | Evento                                                                    |
| ------------- | ------------------------------------------------------------------------- |
| 02:19:17      | Alta. `not_yet_active`, `pack_quota_pending` + `picture_download_pending` |
| 02:19:18 a 19 | 4 notificaciones `items`                                                  |
| 02:20:01      | Lectura: sigue pendiente                                                  |
| 02:20:55      | 1 notificación, a los **98 s** del alta (no se pudo leer el estado)       |
| 02:24:10 a 13 | 4 notificaciones                                                          |
| 02:24:12      | `stop_time` del cierre                                                    |

### 3.2 La prueba con registro completo (`MLA4304268826`)

Departamento en alquiler en Mataderos, categoría `MLA1473`, Plata, ARS 900.000, 8 fotos, descripción de 540 caracteres, con Tienda Oficial 58922.

| Hora (UTC)    | Evento                                                                                           |
| ------------- | ------------------------------------------------------------------------------------------------ |
| 02:49:26.47   | Nuestro `POST /items` → 201. `not_yet_active`, `pack_quota_pending` + `picture_download_pending` |
| 02:49:26.82   | Nuestro `POST /items/{id}/description` → 201. **Última escritura nuestra**                       |
| 02:49:27 a 29 | 4 notificaciones `items` (el alta)                                                               |
| 02:50:03      | Lectura: sigue pendiente, sin cambios                                                            |
| 02:51:06.6    | Notificación `items`                                                                             |
| 02:51:07.5    | Lectura: **`active`**, `pack_quota_assigned` (ML terminó de procesar: 101 s)                     |
| 02:51:08 a 10 | 3 notificaciones `items`                                                                         |
| 02:51:09.9    | `stop_time` del cierre: **2,4 s después de activarse**                                           |
| 02:52:03      | Lectura: `closed`                                                                                |

Conclusiones de esta prueba:

- **El aviso llega a activarse.** ML lo acepta, le asigna cupo y lo publica. El cierre es un paso posterior.
- **El cierre llega 2,4 segundos después de la activación.** Eso explica todos los tiempos anteriores: los ~100 s son lo que tarda ML en activar; los avisos que vivieron más son los que tardaron más en activarse.
- **Nuestro sistema no cierra el aviso**: entre el alta y el cierre solo mandó dos escrituras (el alta y la descripción), las dos en el primer segundo.
- Algo reacciona a la activación. Dos candidatos: un proceso interno de ML, u otra aplicación con permiso sobre la cuenta (Tokko) que recibe la misma notificación y da de baja un aviso que no reconoce como propio. A favor de lo segundo: en la cuenta personal, sin Tokko, el aviso vivió; y el aviso creado por Tokko vive. No está probado.

Log de UAT de esa prueba (líneas de `MercadoLibre`, sin datos personales):

```text
02:49:26.474 write sent        POST /items → 201  fields: title, price, currency_id, pictures, attributes, location,
                               seller_contact, official_store_id, seller_custom_field, category_id, available_quantity,
                               buying_mode, condition, listing_type_id, channels, description
02:49:26.478 listing created   MLA4304268826 officialStoreId 58922 not_yet_active
                               [pack_quota_pending, picture_download_pending] stopTime 2027-03-10T04:00:00Z
02:49:26.628 rejected          GET /items/MLA4304268826/description → 404 not_found
02:49:26.818 write sent        POST /items/MLA4304268826/description → 201  fields: plain_text
02:49:27.377 notification      items MLA4304268826
02:49:28.182 notification      items MLA4304268826
02:49:28.231 notification      items MLA4304268826
02:49:29.384 rejected a read   /items (multiget) → 403
02:49:29.434 notification      items MLA4304268826
02:49:29.542 listing not active  not_yet_active [pack_quota_pending, picture_download_pending] lastUpdated 02:49:28.959
02:50:03.801 listing not active  (igual, lastUpdated 02:49:28.959)
02:51:06.635 notification      items MLA4304268826
02:51:07.502 rejected a read   /items (multiget) → 403
02:51:07.665 listing active    active [pack_quota_assigned] lastUpdated 02:51:07.517
02:51:08.138 notification      items MLA4304268826
02:51:09.073 notification      items MLA4304268826
02:51:09.994 notification      items MLA4304268826
02:52:03.548 rejected a read   /items (multiget) → 403
02:52:03.697 listing not active  closed [pack_quota_assigned] lastUpdated 02:51:09.927 stopTime 02:51:09.900
```

Cómo quedó el aviso en ML después del cierre (diagnóstico):

- `status: closed`, `sub_status: ["pack_quota_assigned"]`, `tags: []`, `health: null`.
- `date_created 02:49:26.328`, `start_time 02:49:25.994`, `stop_time 02:51:09.900`, `last_updated 02:51:09.927`, `end_time 2027-03-10T04:00:00`, `expiration_time 2027-03-01`.
- `condition: used`, `buying_mode: classified`, `listing_type_id: silver`, `channels: ["marketplace"]`, `official_store_id: 58922`, `seller_custom_field` = ID de la publicación.
- Ubicación: barrio Mataderos, ciudad y provincia Capital Federal, con coordenadas; sin `zip_code`.
- Contacto guardado (solo la forma): `country_code "+549"`, área y teléfono cargados; `country_code2 "549"`, área y teléfono cargados; email cargado; sin página web ni otros datos.
- Fotos: 8, todas procesadas, tamaño máximo entre 900x1200 y 1200x900.
- Moderación: sin datos. Infracciones: 0. Tipos de aviso disponibles: lista vacía.
- `/items/{id}/health` y `/health/actions`: 403 `PA_UNAUTHORIZED_RESULT_FROM_POLICIES` (ML no le da ese recurso a nuestra aplicación).
- 85 atributos guardados: `HAS_BALCONY`=Sí, `HAS_BEDROOM_SUITE`=No, `HAS_DINNING_ROOM`=Sí, `HAS_DRESSING_ROOM`=No, `HAS_GARDEN`=Sí, `HAS_GRILL`=No, `HAS_HALF_BATH`=Sí, `HAS_KITCHEN`=Sí, `HAS_LIVING_ROOM`=No, `HAS_MAID_ROOM`=No, `HAS_PATIO`=Sí, `HAS_PLAYROOM`=No, `HAS_ROOF_GARDEN`=No, `HAS_STUDY`=No, `HAS_TERRACE`=No, `FURNISHED`=No, `HAS_NATURAL_GAS`=Sí, `HAS_TAP_WATER`=Sí, `HAS_TELEPHONE_LINE`=No, `PROFESSIONAL_USE_ALLOWED`=No, `HAS_AIR_CONDITIONING`=No, `HAS_BUSINESS_CENTER`=No, `HAS_CISTERN`=No, `HAS_COMMON_LAUNDRY`=No, `HAS_FRONT_DESK`=No, `HAS_GUEST_PARKING`=No, `HAS_GYM`=No, `HAS_HEATING`=No, `HAS_INDOOR_FIREPLACE`=No, `HAS_INTERNET_ACCESS`=Sí, `HAS_JACUZZI`=No, `HAS_LIFT`=No, `HAS_MULTIPURPOSE_ROOM`=No, `HAS_PARTY_ROOM`=No, `HAS_PLAYGROUND`=No, `HAS_SECURITY`=No, `HAS_SWIMMING_POOL`=No, `HAS_TENNIS_COURT`=No, `BALCONY_AREA`=0 m², `CONDO_VALUE`=0, `IPTU_TAX`=0, `APARTMENTS_PER_FLOOR`=0, `APARTMENT_PROPERTY_SUBTYPE`=Departamento, `BEDROOMS`=2, `CONTACT_SCHEDULE`=(cargado), `COVERED_AREA`=50 m², `DISPOSITION`=Frente, `FACING`=Norte, `FLOORS`=0, `FULL_BATHROOMS`=2, `MAINTENANCE_FEE`=120000 ARS, `PARKING_LOTS`=0, `PROPERTY_AGE`=10 años, `ROOMS`=3, `TOTAL_AREA`=53 m², `UNIT_FLOOR`=1, `WAREHOUSES`=0, `OPERATION`=Alquiler, `PROPERTY_TYPE`=Departamento, `HAS_BASKETBALL_COURT`=No, `HAS_BOILER`=No, `HAS_BREAKFAST_BAR`=No, `HAS_CABLE_TV`=Sí, `HAS_CINEMA_HALL`=No, `HAS_CLOSETS`=No, `HAS_ELECTRIC_GENERATOR`=No, `HAS_FRIDGE`=No, `HAS_GOOD_QUALITY`=No, `HAS_LAUNDRY`=No, `HAS_MULTIPLE_USE_COURT`=No, `HAS_PADDLE_COURT`=No, `HAS_SAUNA`=No, `IN_GATED_COMMUNITY`=No, `IS_SUITABLE_FOR_PETS`=Sí, `ITEM_CONDITION`=Usado, `ORIGINAL_PUBLICATION_DATE`=2026-12-11T02:49:26.328Z, `PROPERTY_CODE`=P0007, `SOCIAL_STRATUM`=0, `TOWER_NUMBER`=0, `WHEELCHAIR_RAMP`=No, `WITH_GREEN_AREA`=No, `WITH_LAUNDRY_CONNECTION`=Sí, `WITH_SOCCER_FIELD`=No, `WITH_SOLAR_ENERGY`=No, `WITH_VIRTUAL_TOUR`=No.

### 3.3 Qué notifica ML y qué no

- Desde que se tildó el tópico `items`, ML avisa a nuestra aplicación cada cambio de los avisos de la cuenta. La notificación dice qué aviso cambió, no qué cambió ni quién lo hizo.
- ML notifica a toda aplicación autorizada por la cuenta. Tokko recibe las mismas notificaciones, en el mismo momento.
- Nuestro sistema tarda menos de un segundo entre recibir la notificación y leer el aviso (02:51:06.6 → 02:51:07.5). Una reacción automática de otra aplicación en 2 a 3 segundos es posible.
- Hasta el 12-11 02:56 UTC solo llegaron notificaciones de nuestros avisos de prueba (el tópico llevaba menos de una hora activo, de noche). Falta ver llegar una de un aviso de Tokko: confirmaría que ML avisa a una aplicación los cambios hechos por otra.
- **Hoy no se puede ver en el log.** El handler (`apps/gestion/src/features/portals/mercadolibre-notification-handler.ts`) solo registra la notificación `items` cuando el aviso es de una publicación nuestra: la de un aviso de Tokko, o la de cualquier aviso de una cuenta que no está conectada (hoy la de Norde, §10), se contesta 200 sin dejar rastro. Para hacer la prueba hay que registrar también esas (ID del aviso y cuenta, sin datos personales).
- Ningún campo del aviso ni de la notificación dice quién ejecutó un cambio. Ese dato solo lo tiene ML. La documentación de Notificaciones lo confirma: los cambios pueden venir "del front-end, Seller Central u otras aplicaciones".

Hallazgo aparte: ML rechaza a nuestra aplicación la lectura de varios avisos a la vez (`GET /items?ids=`) con 403 `ResourceDeprecated - client no longer allowed to consume this resource`. La lectura de un aviso solo (`GET /items/{id}`) funciona. Pasa también con la cuenta de prueba, así que es una restricción sobre la aplicación y no sobre la cuenta de Norde. Afecta la conciliación diaria, la búsqueda del aviso ya creado y la lectura de la clave interna en las consultas; hay que pasar esas lecturas a pedidos individuales o al recurso que ML indique. Sin corregir. También da 403 `/visits/items`.

## 4. Hipótesis descartadas

| Hipótesis                                                                      | Por qué se descartó                                                                                           |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| Falta contenido obligatorio                                                    | El alta siempre dio 201; los atributos requeridos de la categoría van                                         |
| Fotos                                                                          | ML las descarga (tamaños y `max_size` cargados)                                                               |
| Paquete vencido o sin cupo                                                     | Paquete activo y con cupo libre en cada prueba                                                                |
| Nuestro sistema cierra el aviso                                                | Sin acción en el historial de auditoría antes de ningún cierre; el log de UAT no muestra escrituras de cierre |
| Pie de descripción con datos de contacto                                       | El pie de Mi empresa está vacío (lo que se ve es el placeholder)                                              |
| Descripción ausente                                                            | ML guarda la descripción (se reenvía aparte, ver §6)                                                          |
| Reenvío de la descripción durante el pendiente                                 | Avisos sin reenvío también se cerraron                                                                        |
| Moderación o infracciones                                                      | `last_moderation` sin datos, infracciones en 0                                                                |
| Cuenta bloqueada o con validación pendiente                                    | `list.allow: true`, sin códigos, `required_action: null`, sin avisos de ML al vendedor                        |
| Ubicación mal resuelta                                                         | ML guardó barrio, ciudad, provincia y coordenadas, igual que en el aviso de Tokko                             |
| Faltan atributos (los "obligatorios" de la guía y los ~30 opcionales de Tokko) | El aviso salió con todos y se cerró igual                                                                     |
| Formato del contacto (área separada, email, teléfono)                          | Salió como el de Tokko y se cerró igual                                                                       |
| El aviso no llega a publicarse (ML lo rechaza al procesar)                     | Llega a `active` con cupo asignado; el cierre es posterior (§3.2)                                             |
| `official_store_id` en `null`                                                  | Se corrigió (ver §5); salió con 58922 y se cerró igual                                                        |

## 5. Lo que se corrigió en el camino

Todo está en `uat`. Código en `packages/infra/src/adapters/portals/mercadolibre/`.

- **Tienda Oficial**: la cuenta es `brand` y la guía exige `official_store_id`. La tienda figura `offline` y el código solo aceptaba `active`, así que todos los avisos salían con `null`. Ahora solo se descarta una tienda dada de baja.
- **Atributos al nivel de Tokko**: expensas en 0 para viviendas sin dato, los ~30 atributos opcionales con sus valores por defecto, filtrados por lo que admite cada categoría (`mercadolibre-features.ts`). Queda afuera el número de unidad cuando la propiedad no lo tiene.
- **Horario de atención de la sucursal**: campo nuevo (migración 0078), va como `CONTACT_SCHEDULE`.
- **Contacto**: objeto `seller_contact` completo; país, área y número separados como Tokko (`+54`/`11`/número y `549`/`11`/número).
- **`SECURITY_TYPE` de casa en venta**: usaba un ID de valor que no existe en esa categoría.
- **Republicar**: el alta ya no adopta un aviso viejo cerrado de la misma publicación (PR #296).
- **Búsqueda del aviso ya creado**: se consulta con `sku` y con `seller_sku`.
- **Formulario de sucursal**: al reabrir "Editar" mostraba datos de antes de guardar, y un segundo guardado borraba email, teléfono y dirección. Por eso un aviso salió sin email.
- **Diagnóstico** (`diagnose_portal_listings` del MCP): ubicación, forma del contacto sin datos personales, calidad de fotos, estado de la cuenta, tiendas (`brands`), aplicaciones, avisos al vendedor.
- **Registro**: lo que ML contesta al crear, cada notificación `items`, cada escritura a ML (método, ruta, campos) y relectura directa del aviso cuando ML rechaza el multiget con 403.
- **Aplicación de ML**: se activó el tópico de notificaciones `items` (estaba sin tildar).
- **WhatsApp con el formato de la guía** (12-11, sin deployar): `country_code2: "54"` y el resto del número junto en `phone2` (`91166000000`), sin `area_code2` (`whatsappContact` en `mercadolibre-listing.ts`). El teléfono principal sigue separado como Tokko.

## 6. Diferencias que siguen abiertas

| Diferencia                   | Nosotros                                                                   | Tokko / guía                                                  | Nota                                                                                 |
| ---------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `seller_custom_field`        | ID de la publicación                                                       | vacío                                                         | También iba en la cuenta personal, donde el aviso vivió                              |
| `condition`                  | `not_specified` (ML lo muestra "usado")                                    | `new`                                                         | Ídem. El ejemplo de alta de la guía usa `not_specified`; el de Tienda Oficial, `new` |
| `zip_code`                   | no se manda                                                                | El ejemplo de la guía lo manda; el aviso de Tokko no lo tiene |                                                                                      |
| Destacado                    | se crea directo como `gold_premium`                                        | La guía de paquetes dice crear en Plata y después destacar    | Todas las pruebas fueron en Plata                                                    |
| Descripción                  | va en el `POST /items`, pero ML responde 404 al leerla y se reenvía aparte |                                                               | Pasa en todas las altas                                                              |
| Aplicación que crea el aviso | APZ Inmobiliarias (no certificada)                                         | Tokko                                                         | Es la diferencia que no podemos cambiar                                              |

Errores vistos y no corregidos (no afectan a departamentos): se manda `PROPERTY_CODE` en alquiler de PH, `MAINTENANCE_FEE` en galpón en venta y `COVERED_AREA` en terrenos, y esas categorías no los tienen.

## 7. Lo que apunta a la cuenta y no al contenido

- La misma aplicación y el mismo código publican bien en una cuenta sin Tienda Oficial.
- Un aviso de Tokko, hoy idéntico en contenido al nuestro, vive en la cuenta de Norde.
- Cinco avisos se cerraron entre 1 min 39 s y 1 min 45 s: regularidad de proceso automático, justo cuando ML termina de procesar el aviso (asigna cupo y descarga las fotos).
- El cierre llega 2,4 s después de la activación, sin ninguna escritura nuestra en el medio (§3.2). Los avisos que vivieron más tardaron más en activarse.
- Un cierre decidido por ML deja rastro (motivo en `sub_status`, moderación, infracción o aviso al vendedor). Acá no hay ninguno, y el panel dice "Finalizaste la publicación": es la forma de un cierre pedido en nombre de la cuenta, desde el panel o desde una aplicación con permiso.
- **Hipótesis principal (sin probar):** Tokko recibe la notificación de activación, no reconoce el aviso como propio y lo da de baja al sincronizar. Explica los dos contrastes: en la cuenta personal (sin Tokko) el aviso vivió, y el aviso creado por Tokko vive. **Tokko lo niega** (dice que no da de baja avisos de otras integraciones), pero sigue siendo lo que mejor encaja con los datos; solo se descarta con la prueba de la cuenta de prueba (§10).
- Alternativa: un proceso interno de ML que actúa al activar. La documentación no describe ninguno: los cierres de ML dejan motivo (`expired` por ciclo de vida, baja por paquete terminado), y acá no hay.
- La lectura `/users/{id}/applications` solo devuelve nuestra aplicación: no confirma ni descarta que otra integración actúe sobre la cuenta.

## 8. Próximos pasos

Ya no se sugiere preguntarle a Tokko ni al ejecutivo de ML: los dos canales están agotados (ver el estado, arriba).

1. **Confirmar quién cierra**, con pruebas propias:
   - publicar con el usuario de prueba 3773207548 (sin Tokko) cuando ML le asigne el paquete (§10). Es la prueba que decide;
   - registrar en el log las notificaciones `items` de avisos ajenos (§3.3), editar un dato menor de una propiedad en Tokko y buscar la notificación en UAT. Prueba que ML avisa los cambios de otra aplicación; no gasta cupo.
2. Opcional, un cupo: publicar sin `seller_custom_field` y con `condition: new`, para cerrar los dos grises de §6. Quitar el identificador afecta cómo se evita un aviso duplicado cuando el alta se corta (ADR 0024): solo como prueba.
3. ~~Volver el WhatsApp al formato de la guía~~: hecho el 12-11 (§5), falta deployar a UAT.
4. Revisar en ML "Aplicaciones conectadas" de la cuenta de Norde (qué integraciones tienen permiso).
5. Corregir la lectura de varios avisos a la vez (403 `ResourceDeprecated`).
6. **Volver a vincular la cuenta de Norde en UAT** cuando termine la prueba con la cuenta de prueba.

## 9. Cómo investigar

- **Diagnóstico**: tool `diagnose_portal_listings` del MCP `norde-gestion` (apunta a UAT), hasta 5 avisos por llamada. Solo lectura, no gasta cupo.
- **Logs de UAT**: logs de PM2 de `norde-gestion` en el VPS (`docs/deploy.md`). Mensajes útiles: `MercadoLibre listing created`, `MercadoLibre write sent`, `MercadoLibre item notification received`, `MercadoLibre listing not active`, `MercadoLibre listing active`, `MercadoLibre account has no usable official store`.
- **Documentación de ML**: el sitio rechaza lecturas automáticas (403), pero se lee con el MCP `mercadolibre-devsite-mcp` (`search_documentation` y `get_documentation_page`, `es_ar`, `MLA`). Solo tiene la documentación: no lee la cuenta ni los avisos. Páginas revisadas: Publica Inmuebles, Tiendas Oficiales para Inmuebles, Ciclo de vida, Localizar Inmuebles, Atributos, Paquetes, Novedades, Actualiza tus publicaciones, Notificaciones, Permisos funcionales, Bloqueo de aplicaciones, Realiza pruebas, Developer Partner Program. Ninguna describe un cierre automático al activar.
- **Leer un aviso sin token**: `GET /items/{id}` sin token da 403 `PA_UNAUTHORIZED_RESULT_FROM_POLICIES`. Hace falta el diagnóstico con la cuenta conectada.
- **Logs por SSH**: la clave `norde_uat_deploy` no entra como `norde`; el acceso al VPS lo tiene que habilitar el usuario.
- **Definición de atributos por categoría** (pública, sin token): `GET https://api.mercadolibre.com/categories/<id>/attributes`.
- **Leer los logs ordenados**: filtrar las líneas con `MercadoLibre` del archivo `norde-gestion-out-<n>.log` más nuevo (el número cambia con cada deploy) y ordenarlas por el campo `time` (milisegundos). Enmascarar teléfonos y mails si aparecen.
- **Novedades de ML revisadas** (no explican el cierre): obligatoriedad de `country_code2` y `phone2` desde 2026-10-01 (se cumple); separación de permisos entre Mercado Libre y Mercado Pago (postergada, la aplicación solo tiene permisos de ML); identificadores de agendas en Chile (no aplica).

## 10. Cuenta de prueba de ML

Para probar sin gastar cupo de Norde y en una cuenta donde no actúa Tokko.

| Dato              | Valor                                                                                                                                      |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Usuario de prueba | ID `3773207548` (creado por API al empezar la integración; la contraseña solo se muestra al crearlo)                                       |
| Estado            | Sin paquete (`/classifieds_promotion_packs` → 404), sin Tienda Oficial (`/brands` → 404)                                                   |
| Conectado en      | **UAT**, desde el 12-11 02:57 UTC (reemplazó la conexión de Norde)                                                                         |
| Aviso de prueba   | `MLA4304270074`, departamento en alquiler (`MLA1473`). El alta dio **402** (falta de pago): ML crea el aviso pero no lo activa sin paquete |

Trámite con ML (formulario de soporte del DevCenter → Inmuebles → Accesos → "Paquete de anuncios - Inmuebles y automóviles"), enviado el 12-11:

- Usuario: `3773207548` (validado como usuario de test). Tipo: Real Estate. Ítem: `MLA4304270074`. Categoría: `MLA401686`.
- La categoría enviada es la de venta y el aviso es de alquiler (`MLA1473`). Los paquetes se asignan sobre `MLA1459`, así que probablemente no importe; si ML lo rechaza, reenviar con `MLA1473`.
- La respuesta llega por mail. Al cierre del 12-11 la cuenta seguía sin paquete (el diagnóstico y los paquetes devuelven `PortalUnavailable`).

Camino que documenta ML ("Pasos rápidos para publicar un inmueble de prueba"): crear el usuario de prueba, registrarlo como inmobiliaria, pedir la activación como empresa por el formulario (opción de activar usuario) y contratar un paquete desde la cuenta de prueba, que no se cobra.

Qué mirar cuando ML responda:

1. Que la cuenta tenga paquete (el diagnóstico hoy falla con esta cuenta porque no tiene paquetes).
2. Si `MLA4304270074` se activa solo o hay que republicar.
3. Si el aviso **sobrevive** a la activación. Si vive, el cierre es propio de la cuenta de Norde (Tokko u otra integración). Si se cierra igual, es de nuestra aplicación con cuentas con paquete.

Mientras UAT esté conectado a la cuenta de prueba: no entran las consultas de ML de Norde, y la conciliación diaria puede marcar como cerrados en el sistema los avisos anteriores (no toca nada en ML).
