# Módulo 1: Agentes de IA

> Documento de detalle del módulo "Agentes de IA" de [diagrama-general.md](../diagrama-general.md).
> Base técnica: el MVP en `C:\APZ-WP-BOT`, que ya está probado y funcionando.

## 1. Objetivo

Atender a los clientes potenciales las 24 horas por dos canales:

- **WhatsApp**: el mismo enfoque que el MVP de APZ-WP-BOT.
- **Web Chat**: el mismo agente de IA, embebido en el sitio de Norde, sin la parte de WhatsApp.

En los dos canales, el agente sigue el flujo del diagrama:

1. **Captar datos del cliente**: nombre, qué busca, zona, presupuesto, etc.
2. **Ofrecer propiedades disponibles**, buscando en el stock real del Sistema de Gestión.
3. **Derivar al equipo interno** cuando hace falta una persona: visitas, negociación, reservas, consultas fuera de alcance.
4. **Catalogar al cliente**, con dos resultados posibles:
   - **Venta / Alquiler / Tasación**: el cliente queda como oportunidad para Norde.
   - **Aplica a otra inmobiliaria**: Norde no tiene hoy nada para ofrecerle. El agente lo registra igual, con la oportunidad en ese **estado**, para que el equipo interno revise si se le puede ofrecer algo de una **inmobiliaria socia**. Al cliente no se le menciona el estado: se le dice que un asesor va a revisar opciones y lo va a contactar.

**Fuente de datos:** toda la información de propiedades sale del **Sistema de Gestión** (módulo 3), donde el equipo carga las propiedades en venta, en alquiler y los emprendimientos. El agente no tiene stock propio.

---

## 2. Qué se reutiliza del MVP (APZ-WP-BOT)

El MVP ya es un bot inmobiliario para Argentina (CABA/GBA, español rioplatense), así que la mayor parte se copia casi tal cual.

### Stack

| Pieza         | Tecnología                                                                                                  |
| ------------- | ----------------------------------------------------------------------------------------------------------- |
| Runtime       | Node.js 22+, TypeScript (ESM, strict)                                                                       |
| Servidor HTTP | Fastify 5                                                                                                   |
| IA            | OpenAI Agents SDK (`@openai/agents`), modelo configurable (default `gpt-5-mini`)                            |
| Base de datos | PostgreSQL + Drizzle ORM                                                                                    |
| Validación    | Zod (env y parámetros de tools)                                                                             |
| Logs          | pino                                                                                                        |
| Tests         | Vitest                                                                                                      |
| Deploy        | VPS Linux + systemd + Nginx + certbot (sin Docker). En Norde se unifica con **PM2**, junto a las otras apps |

### Piezas que se copian sin cambios importantes

- **Agente e instrucciones** (`src/agent/`): el prompt tiene rol, tono rioplatense, relevamiento mínimo (operación, tipo y zona), formato de resultados (máximo 3 propiedades), reglas de derivación y límites de seguridad (defensa contra prompt injection, no dar asesoramiento legal ni financiero).
- **Tools del agente**:
  - `search_properties`: busca con filtros (operación, tipo, zona, precio, moneda, ambientes, apto crédito, amenities). Apto crédito incluye las propiedades con el dato marcado y las que lo publican en el título ("APTO CRÉDITO"), salvo que el título lo niegue ("NO APTO CRÉDITO"): las importadas de Tokko no traen el dato.
  - `get_property`: trae el detalle de una propiedad.
  - `show_photo`: muestra la foto de una propiedad.
  - `offer_buttons`: ofrece opciones cerradas con botones.
  - `create_lead`: registra el lead y dispara la derivación.
- **Las tools no envían mensajes**: marcan en un contexto del turno lo que quieren mostrar, y al final se arma **un solo mensaje** de respuesta. Esto es clave para controlar el costo en WhatsApp.
- **Memoria de la conversación**: el historial completo se guarda en JSONB, se recorta a N ítems y se reinicia después de 24 h de inactividad.
- **Integración con WhatsApp** (Meta Cloud API directa, sin SDK):
  - Verificación del webhook y firma HMAC calculada sobre el body crudo.
  - Idempotencia y descarte de mensajes viejos.
  - Agrupación de mensajes seguidos en un solo turno (debounce) y cola secuencial por usuario.
    - Un lote de más de 50 mensajes se registra en partes y se responde una sola vez, según lo que decide la última parte. El nombre del perfil se recorta a 120 caracteres. Así no se pierde ningún lote.
    - Si el lote trae más de un mensaje (el cliente contó su pedido en partes), el agente cierra su respuesta con una frase que sugiere mandar todo en un solo mensaje: qué busca, operación, zona y presupuesto. Como máximo una vez por contacto cada `CONVERSATION_IDLE_RESET_HOURS` (en memoria: un reinicio del agente lo vuelve a habilitar), porque cada respuesta tiene un costo (#265).
  - Límites por usuario y globales, y un circuit breaker si el agente falla varias veces seguidas.
- **Lecciones aprendidas que hay que respetar**:
  - `maxTokens` incluye los tokens de razonamiento: usar alrededor de 3000 con `reasoning.effort: 'low'`.
  - Nunca reintentar un envío que falló con 4xx (se cobraría doble).
  - Usar un token de System User que no expire.
  - La app de Meta tiene que estar en modo **Live**, suscripta solo al campo `messages`.

---

## 3. Arquitectura propuesta: un núcleo y dos canales

La idea es **separar el agente del canal**. El núcleo (agente, tools, memoria, leads) es el mismo, y cada canal es un adaptador de entrada y salida.

```
                  ┌──────────────────────────────┐
  WhatsApp  ───►  │  Adaptador WhatsApp          │──┐
  (Meta Cloud)    │  webhook, firma, debounce,   │  │
                  │  cola, límites, envío        │  │
                  └──────────────────────────────┘  │     ┌─────────────────────────┐
                                                    ├──►  │  NÚCLEO DEL AGENTE      │
                  ┌──────────────────────────────┐  │     │  agente + instrucciones │
  Web Chat  ───►  │  Adaptador Web Chat          │──┘     │  tools                  │
  (widget en      │  API HTTP/SSE, sesión        │        │  memoria (conversación) │
  el sitio)       │  anónima, rate limit por IP  │        │  leads / catalogación   │
                  └──────────────────────────────┘        └───────────┬─────────────┘
                                                                      │
                                                                      ▼
                                                        ┌──────────────────────────┐
                                                        │  SISTEMA DE GESTIÓN      │
                                                        │  (módulo 3)              │
                                                        │  propiedades, clientes,  │
                                                        │  agentes, notificaciones │
                                                        └──────────────────────────┘
```

### 3.1 Núcleo compartido

- `ConversationRunner`, agente, instrucciones y tools, igual que en el MVP.
- **Instrucciones por canal**: una base común y un bloque específico de cada canal.
  - WhatsApp: formato `*negrita*`, sin markdown y un solo mensaje por turno.
  - Web: se puede usar markdown liviano y mostrar tarjetas de propiedad.
- **Salida por canal**: `buildOutbound` pasa a ser una función por canal.
  - WhatsApp: se mantiene la lógica actual (foto > botones > texto). Un texto de más de 4096 caracteres (el máximo de WhatsApp) se recorta, para no quedarse sin respuesta.
  - Web: devuelve una respuesta estructurada (texto, tarjetas de propiedades, botones), que el widget dibuja.

### 3.2 Adaptador WhatsApp

Es el del MVP sin cambios: webhook, firma, parser de entrada, batcher, cola por usuario, límites, breaker y cliente de envío.

### 3.3 Adaptador Web Chat

La diferencia con WhatsApp es que **no hay costo por mensaje**. Solo se paga el uso del LLM, así que se pueden relajar algunas restricciones: mostrar más de una foto, varias tarjetas por respuesta, etc.

Primera versión hecha (ADR 0037):

| Tema               | Cómo quedó                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Transporte         | El navegador llama a una Server Action de `apps/web`, que manda el mensaje firmado (HMAC) a `POST /chat/messages` de `apps/agent`. La respuesta vuelve entera, sin streaming (por ahora)                                                                                                                                                                                                                                                                                                   |
| Identidad          | Sesión anónima en una cookie `httpOnly` de la web (`norde_chat`, 30 días). Cuando el visitante deja teléfono o email, `register_client` vincula la conversación al cliente                                                                                                                                                                                                                                                                                                                 |
| Widget             | Burbuja flotante abajo a la derecha en todas las páginas. Al abrirse se transforma en el panel en su mismo lugar, y al cerrarse (desde la barra del chat o con Esc) vuelve a ser burbuja con la animación inversa. En mobile el chat ocupa la pantalla. En desktop se agranda solo cuando el agente muestra propiedades; el visitante puede achicarlo o agrandarlo desde la barra                                                                                                          |
| Respuesta          | Texto con markdown liviano (negrita, listas, links a las fichas), la foto y los botones de respuesta rápida que pide el agente en su respuesta estructurada                                                                                                                                                                                                                                                                                                                                |
| Tarjetas           | Cada propiedad que el agente nombra con el link de su ficha se dibuja como tarjeta debajo del mensaje: portada, operación y precio, nombre, ubicación, ambientes, dormitorios y m², y "Ver propiedad" en otra pestaña. Si el agente responde en inglés, las etiquetas fijas (tarjetas y link al listado) van en inglés; el título va como se publicó                                                                                                                                       |
| Búsqueda guiada    | Si una búsqueda trae más de 6 resultados, el agente muestra igual las 3 que mejor encajan y hace una pregunta para acotar (presupuesto, ambientes, zona más precisa, amenities), con botones cuando hay opciones claras. Vale para todos los canales                                                                                                                                                                                                                                       |
| Listado en la web  | Cuando el agente buscó en el turno y encontró algo, el chat suma "Ver todas las opciones en la web": abre en otra pestaña `/propiedades` con la operación, el tipo, la zona, el precio, los ambientes (exactos o el rango pedido) y los dormitorios de esa búsqueda (los filtros que el listado no tiene, como amenities, apto crédito o el tope de expensas, no se pasan y el chat lo avisa junto al link; la cochera sí). Si las tarjetas ya muestran todo lo que encontró, no se agrega |
| Historial visible  | Lo guarda el navegador (`localStorage`, últimos 50 mensajes). La memoria del agente está en la conversación, como en WhatsApp. "Conversación nueva" borra los dos. Pasado el período de inactividad del agente (`CHAT_IDLE_RESET_HOURS`, el mismo valor que `CONVERSATION_IDLE_RESET_HOURS`), el chat muestra lo viejo atenuado con el aviso "Esta charla quedó inactiva" y un botón "Nueva charla", y no deja escribir hasta tocarlo                                                      |
| Anti-abuso         | 40 mensajes por IP cada 10 minutos en la web (`CHAT_MESSAGES_PER_10_MIN`), los límites por sesión del core (`LIMIT_CONTACT_MESSAGES_*`) y un tope diario de respuestas del canal (`LIMIT_WEB_CHAT_REPLIES_PER_DAY`)                                                                                                                                                                                                                                                                        |
| Debounce           | No hace falta: en web el usuario envía mensajes completos. La cola por sesión evita dos turnos a la vez                                                                                                                                                                                                                                                                                                                                                                                    |
| Contexto de página | Pendiente: pasar el `propertyId` cuando el chat se abre desde una ficha                                                                                                                                                                                                                                                                                                                                                                                                                    |
| Pasar a WhatsApp   | Pendiente: al derivar, ofrecer "seguir por WhatsApp" con un link `wa.me` y un código de conversación                                                                                                                                                                                                                                                                                                                                                                                       |

---

## 4. Cambios necesarios respecto del MVP

El MVP resolvió lo principal, pero dejó algunos huecos que para Norde sí hacen falta.

### 4.1 Modelo de datos

Las tablas del MVP se reparten entre los módulos de `@norde/core` (ver [arquitectura.md](../arquitectura.md)).

- **Módulo `conversations`** (reemplaza `conversations` y `messages` del MVP):
  - Se agrega `channel` (`whatsapp` | `web`).
  - El `phone` único se reemplaza por `(channel, external_id)`, donde `external_id` es el teléfono o el ID de sesión web.
  - Se agrega `client_id`, que se completa cuando se identifica al cliente.
  - El estado (`active`, `handed_off`, `closed`) se modela como máquina de estados en el dominio.
- **Módulo `clients`** (reemplaza `leads` del MVP): cliente, canales de contacto y **oportunidades**, con la catalogación del diagrama (venta, alquiler, tasación, aplica a otra inmobiliaria), búsqueda, canal de origen y agente asignado. Detalle en el módulo 3, sección 3.
- `processed_messages` (idempotencia) queda como detalle de infraestructura del canal WhatsApp.

### 4.2 Tools nuevas o modificadas

| Tool                           | Cambio                                                                                                                                              |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `search_properties`            | Busca en el **Sistema de Gestión**, solo propiedades publicadas y disponibles. Reemplaza al `mock.provider.ts` y al stub `http.provider.ts` del MVP |
| `create_lead`                  | Se amplía con los campos de catalogación y se renombra a algo como `register_client`. Crea o actualiza el cliente en el Sistema de Gestión          |
| `list_owner_intent` (opcional) | Para propietarios que quieren vender o alquilar con Norde. Se puede cubrir con `register_client`                                                    |

### 4.3 Toma de control humana (handoff)

Es lo más importante que falta. En el MVP, el estado `handed_off` se guarda pero nunca se lee, así que el bot sigue respondiendo después de derivar.

Qué hay que construir:

1. **Mientras la conversación está en `handed_off`, el bot no responde.** Solo registra los mensajes y avisa al agente asignado.
2. **Bandeja de conversaciones en el Sistema de Gestión**: ver el historial completo, **responder desde el panel** (por la API de WhatsApp o por el web chat) y **devolver la conversación al bot**.
3. **Pausa automática**: si un asesor contesta desde el panel, el bot queda pausado N horas.
4. **Notificación al equipo**: se reemplaza el webhook genérico del MVP por la creación del cliente en el Sistema de Gestión y un aviso al asesor asignado (email, WhatsApp interno o notificación en el panel).

### 4.4 Integración con el Sistema de Gestión

**No hay API HTTP entre el agente y la gestión.** Son dos procesos separados (`apps/agent` y `apps/gestion`) que usan los **mismos casos de uso** de `@norde/core`, contra la misma base.

| Necesidad                          | Caso de uso (módulo)                                                                                                  |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Buscar propiedades                 | `SearchProperties`, `GetPropertyDetail` (`properties`)                                                                |
| Registrar cliente y oportunidad    | `RegisterContact` (`clients`): deduplica por teléfono o email, agrega el canal y deja la consulta en la bandeja (#45) |
| Derivar a humano o devolver al bot | `HandOffConversation`, `ReturnConversationToBot` (`conversations`)                                                    |
| Asignar agente y notificar         | Handler del evento `OpportunityCreated` (`clients`), en un job                                                        |

- Las tools del agente llaman a estos casos de uso con `actor = system:agent-ia`, que tiene permisos acotados.
- La bandeja de conversaciones del panel usa las queries del módulo `conversations`.
- Para responder desde el panel por WhatsApp, `apps/gestion` llama a un caso de uso que encola el envío. El envío real lo hace `apps/agent`, que es el único proceso que habla con Meta.

### 4.5 WhatsApp: temas pendientes

- **Plantillas (templates)**: hacen falta para escribirle al cliente pasadas las 24 h. Por ejemplo, para un seguimiento, un aviso de propiedad nueva que coincide con su búsqueda o una respuesta del asesor fuera de la ventana. Se aprueban en Meta y tienen otro costo.
- **Audios**: se transcriben con OpenAI (`gpt-4o-mini-transcribe`) y el agente los lee como texto, marcados con "(audio)" (ADR 0045). Si no se pueden transcribir, se responde el aviso de contenido no soportado. Una reentrega de Meta ya registrada no se vuelve a transcribir, con el tope de gasto alcanzado no se transcribe, y cada transcripción suma al tope (`OPENAI_PRICE_PER_AUDIO_USD`). Pendiente (#222): hoy se transcribe antes de registrar, así que un contacto pasado de su límite o una conversación derivada igual pagan el audio.
- **Ubicación**: aceptar un pin de ubicación como zona de búsqueda.
- **`criteria` guardado**: hoy se guarda pero no se usa. Se puede inyectar en el prompt para retomar la búsqueda anterior.

### 4.6 Escalabilidad

La cola, el batcher y los contadores de avisos viven en memoria, así que el bot funciona en **una sola instancia**. Para el volumen de una inmobiliaria alcanza. Si en algún momento hace falta más de una instancia, pasarlos a Redis o a locks en PostgreSQL.

---

## 5. Control de costos

**WhatsApp** (desde el 1/10/2026 Meta cobra por mensaje de servicio entregado; en Argentina, aproximadamente 0,026 USD):

- Un solo mensaje por turno, con agrupación de mensajes seguidos.
- No responder a "gracias" ni "🙏". Un "ok", "dale" o "👍" tampoco se responde, salvo que conteste una pregunta del bot (la última respuesta terminó en pregunta u ofreció botones): ahí es una respuesta y pasa al agente (#150).
- Límites por usuario (30 por hora, 120 por día) y un tope global diario.
- Estimación del MVP: alrededor de 0,17 USD por conversación de 6 respuestas.

**OpenAI:**

- Modelo chico con razonamiento bajo.
- Cache de prompts: las instrucciones son texto fijo y lo que cambia por turno (fecha, nombre) va al final, con `prompt_cache_key` compartido, así todas las conversaciones reutilizan el mismo prefijo (#150).
- Respuesta estructurada (`text`, `buttons`, `photoPropertyId`) en lugar de las tools `offer_buttons` y `show_photo`: cada llamada a una tool costaba otra vuelta al modelo con todo el contexto (#150).
- Historial recortado y compactado (#151): los dos últimos turnos van completos; en los anteriores se quita el razonamiento y los resultados de `search_properties` y `get_property` quedan en id, título, precio y link.
- Uso por turno con tokens cacheados y de razonamiento, guardado con cada respuesta junto con la versión del prompt (`PROMPT_VERSION`). El log `Agent turn` trae el costo estimado (`costUsd`).
- Tope de gasto en USD de las últimas 24 h (`AGENT_DAILY_BUDGET_USD`, 10 USD si no se configura; ADR 0046), sumando los dos canales, los turnos que fallan (hasta 8 llamadas al modelo) y las transcripciones de audios: al llegar, WhatsApp no responde y el chat del sitio contesta "no disponible".
- **Logs de IA** (ADR 0058): el gasto de cada turno y de cada transcripción, y cada vez que un tope (presupuesto, breaker, por contacto, por canal o por IP del chat) deja a alguien sin respuesta, quedan en la base. El panel los muestra en Mi empresa → Agente de IA → Logs de IA, con la variable de entorno de cada tope y el valor con que arrancó la app.
- Si una tool falla, el modelo recibe un texto genérico, nunca el error crudo (un error de la base trae el SQL y sus parámetros, y quedaría en la memoria). Los logs de errores del agente guardan solo el nombre y la primera línea del mensaje (#222).

**Web chat**: solo el costo del LLM. Límites por IP, configurables en el `.env` de la web: 40 mensajes cada 10 minutos (`CHAT_MESSAGES_PER_10_MIN`), 150 mensajes en 24 horas (`CHAT_MESSAGES_PER_DAY`) y 10 conversaciones nuevas en 24 horas (`CHAT_NEW_SESSIONS_PER_DAY`; así "Nueva conversación" no reinicia los límites del agente). Viven en memoria: se vacían al reiniciar la web. Cuando uno corta, el log de la web dice cuál (`limit`) y queda en **Logs de IA** del panel con la IP enmascarada (ADR 0058). Para probar el chat muchas veces desde un mismo IP (UAT), hay que subir los tres.

---

## 6. Plan de trabajo sugerido

| Fase                           | Alcance                                                                                                                |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------- |
| **F1: Base** ✅                | Copiar APZ-WP-BOT al nuevo repo. Separar núcleo y canal. Agregar `channel` al modelo. Probar con `scripts/simulate.ts` |
| **F2: Conexión al core** ✅    | Tools que llaman a `SearchProperties` y `RegisterContact` de `@norde/core`, en lugar del provider mock                 |
| **F3: WhatsApp en producción** | Número de Norde, app de Meta en Live, token de System User, deploy en el VPS                                           |
| **F4: Handoff**                | Estado respetado por el bot, bandeja en el panel, responder desde el panel, devolver al bot                            |
| **F5: Web Chat** ◐             | Endpoint, widget React en el sitio y sesión anónima (ADR 0037). Falta streaming y contexto de propiedad                |
| **F6: Mejoras**                | Audios, templates de seguimiento, alertas de propiedades nuevas                                                        |

---

## 7. Preguntas abiertas

1. **"Aplica a otra inmobiliaria"**: ✅ Definido. Es un estado de la oportunidad para que el equipo revise opciones con inmobiliarias socias (ver sección 1).
2. **Asignación de agente**: ¿round-robin, por zona, por tipo de operación o manual desde el panel?
3. **Canal de aviso al asesor**: ¿email, WhatsApp personal del asesor, notificación en el panel o varias?
4. **Horario**: ¿el bot responde siempre, o fuera de horario promete contacto al día hábil siguiente?
5. **Web chat anónimo**: ✅ Definido. El teléfono o el email se piden recién al derivar, para no cortar la conversación (ADR 0037).
6. **Número de WhatsApp**: ¿se usa un número nuevo o el actual de Norde? El número no puede seguir usándose en la app de WhatsApp.

---

## 8. Estado de la implementación

### 8.1 Hecho (F1 y F2)

El agente de WhatsApp hace lo mismo que el MVP, sobre la arquitectura del proyecto:

- **Core**:
  - `properties`: `SearchProperties` y `GetPropertyDetail`. Solo ofrecen propiedades disponibles y publicadas en la web, con las mismas reglas que la web (precio oculto, dirección aproximada, fotos publicadas). La foto que manda `show_photo` es la portada, por la ruta pública del sitio (`/fotos/...`).
  - `clients`: `RegisterContact`, que deduplica por teléfono o email y abre la oportunidad o suma el pedido a la que está abierta. Incluye el estado "Aplica a otra inmobiliaria" y `NotifyTeamOfOpportunity`.
  - `conversations`: `ReceiveInboundMessages`, que registra los mensajes de forma idempotente y decide el plan de respuesta, y `SendReply`.
- **`@norde/agent-kit`**: el runner del MVP sobre el OpenAI Agents SDK (ADR 0009).
- **`apps/agent`**:
  - Instrucciones del MVP adaptadas a Norde, con un bloque por canal.
  - Las tools `search_properties`, `get_property`, `search_locations` y `register_client`. `search_locations` busca la zona del cliente en el catálogo de ubicaciones, para que `register_client` deje su búsqueda guardada en el contacto con la ubicación correcta (módulo 3, §3.3.10). Los botones y la foto salen de la respuesta estructurada del agente (`CustomerReplySchema`).
  - Canal WhatsApp completo: firma, debounce, cola por contacto, límites, breaker y un mensaje por turno.
  - Canal web chat (F5, ADR 0037): `POST /chat/messages` firmado por `apps/web`, cola por sesión, los mismos límites y breaker, y la respuesta en la misma petición. El widget vive en `apps/web`.
    - Antes del primer mensaje, el widget muestra un consejo discreto (contar en un solo mensaje qué busca, la operación, la zona y el presupuesto) y tres ejemplos ("Quiero comprar", "Quiero alquilar", "Quiero tasar"), con zonas del oeste de CABA y GBA. Tocar un ejemplo carga un mensaje completo en el campo para que el visitante lo adapte; no se envía solo (#265).
- **Jobs**: outbox → pg-boss → aviso al equipo por webhook (Slack, Teams, n8n) o, sin webhook configurado, al log. Desde el ADR 0021 corren en `apps/gestion`, no en el agente.
- **Herramientas**:
  - `pnpm db:seed` carga las 28 propiedades de prueba del MVP.
  - `pnpm --filter @norde/agent simulate` permite chatear por consola con el agente real, sin WhatsApp.

### 8.2 Decisiones tomadas al implementar

- **Handoff**: el bot no responde si la conversación está `handed_off`. Lo decide el core, que devuelve el plan `silent`.
  - Hoy nada la pone en ese estado: registrar al cliente **no** silencia al bot, así el cliente sigue atendido hasta que exista la bandeja (F4).
  - Tras 24 h de inactividad, la conversación arranca de cero y vuelve al bot.
- **Deduplicación por teléfono**: el mismo celular con o sin el 9 de móvil (`+54 9 11…` en WhatsApp, `11…` en un formulario) es el mismo cliente (`Phone.matchKey`). La base lo garantiza con índices únicos.
- **Tasaciones**: se registran como oportunidad de tipo `appraisal` (`register_client`) con los datos de contacto y la descripción de la propiedad. El agente no crea la tasación: se hace a mano y se carga en el panel (decisión del 2026-11-04, #111).
- **Topes de uso**: ventanas móviles (última hora y últimas 24 h) en lugar del día calendario UTC del MVP.
- **Auditoría**: se auditan los cambios de estado (conversación iniciada o vinculada a un cliente, cliente registrado, oportunidad abierta o actualizada). Cada mensaje no se audita: el registro de mensajes ya es su traza.
- **Memoria del agente**: se guarda en la conversación y es opaca para el core. Si el turno falla, no se guarda.
- **Defensas contra prompt injection y phishing** (#150):
  - El nombre de perfil de WhatsApp lo elige el cliente: entra en las instrucciones saneado (solo letras, espacios, apóstrofos, puntos y guiones; hasta 40 caracteres), al final y presentado como dato.
  - Las respuestas solo pueden llevar links al sitio de Norde y a `wa.me`. El agente quita los demás antes de responder (y lo loguea en `warn`). El widget del sitio, además, muestra como texto cualquier link a otro dominio.
  - `register_client` registra una sola vez por turno y no le dice al modelo si el teléfono o el email ya eran de un cliente: en el chat del sitio los escribe cualquiera.
  - En el chat del sitio esos datos no están verificados (#221): si apuntan a un cliente que no llegó por esa charla, o la charla ya registró a otro cliente, no se toca ninguna ficha (no se restaura de la papelera, no se le suma el canal ni se completan sus datos) y la conversación no se vincula. Queda una consulta pendiente en la bandeja, sin oportunidad, que el reparto automático no asigna: la revisa y la asigna una persona. Al visitante se le responde igual que siempre.
- **Ajustes de baja prioridad** (#152):
  - El chat del sitio firma la fecha junto con el body (`x-norde-timestamp`) y el agente rechaza mensajes de más de 5 minutos.
  - El verify token del webhook de WhatsApp se compara en tiempo constante.
  - Cada canal tiene su breaker: fallas en el chat del sitio no apagan WhatsApp.
  - Si el agente no puede responder en WhatsApp (breaker abierto o tope de gasto), manda un aviso fijo una vez por hora por contacto, en lugar de dejarlo sin respuesta.
  - Los resultados de búsqueda no repiten el precio ni una superficie cubierta igual a la total.
- **Privacidad y abuso** (#151, ADR 0046):
  - OpenAI no guarda las conversaciones (`store: false`); el razonamiento viaja cifrado en la memoria.
  - Cada mensaje pasa antes por la moderación de OpenAI (`AGENT_MODERATION`). Si la frena, se responde un texto fijo sin llamar al modelo ("Perdón, no pude procesar ese mensaje…") y se loguea en `warn` qué categorías la frenaron, sin el texto.
  - Solo frenan las categorías graves: contenido sexual (y con menores), odio, acoso o violencia con amenaza e instrucciones de autolesión. La violencia común, el acoso, lo ilícito y la autolesión sin instrucciones pasan al agente: daban falsos positivos con mensajes del rubro, como el barrio "Mataderos" o "un precio que mata".
  - La nota de una consulta (de cualquier canal) se guarda con el DNI, el CUIT/CUIL y las tarjetas ocultos.
  - Los argumentos de las tools van al log de depuración sin nombre, email, teléfono ni notas.
  - Si la respuesta menciona un monto que no salió de las tools ni del cliente, se loguea en `warn` (posible precio inventado).
- **Fluidez** (#151):
  - Si va a responder el agente, WhatsApp muestra "escribiendo…" junto con el acuse de lectura.
  - Una foto con botones sale en un solo mensaje: botones con la foto de encabezado.
  - Tras el período de inactividad (`CONVERSATION_IDLE_RESET_HOURS`, 24 h) la charla arranca de cero. Si el primer mensaje sigue la charla anterior ("la segunda", "lo de ayer", un "dale" suelto o un botón viejo), el agente avisa que solo conserva la conversación ese tiempo y pide que le vuelvan a contar qué busca. Si es un saludo o un pedido nuevo que se entiende solo, responde sin mencionarlo. No retoma la búsqueda anterior ni las propiedades vistas. Sigue sabiendo si el contacto ya es cliente.
  - La conversación guarda también las últimas propiedades que vio el contacto (hasta 9, la más reciente primero). Sobreviven al recorte (`AGENT_MAX_MEMORY_ITEMS`), y el agente las recibe en cada turno para resolver "la segunda" o "la que me pasaste".
  - Los resultados se numeran de corrido entre páginas (la segunda arranca en 4), así "la 5" no es ambigua.
  - Si el contacto toca un botón de un mensaje de WhatsApp anterior a la última respuesta, el agente lo recibe marcado ("(botón de un mensaje anterior)") y pregunta en lugar de tomarlo como respuesta.
  - El agente encuentra una propiedad por el link de su ficha, por el código que muestra la web, por un aviso de MercadoLibre (id del ítem) o de Zonaprop (número del link, que se busca en el permalink guardado) y por la calle de la dirección publicada. Un aviso que no es de Norde se informa como tal.
  - El agente nunca le pide al cliente un id ni un código de propiedad: la identifica por la charla ("la 2", "la que me pasaste"), ofrece botones si hay varias posibles, acepta el link de una ficha y, si igual no la identifica, registra la consulta sin propiedad con la referencia en la nota para el asesor.

- **Auditoría del chat** (27/11/2026):
  - **Reservadas**: la búsqueda y la ficha del agente ofrecen solo lo disponible. Antes de cada turno se revalida el estado de las propiedades que el contacto ya vio (`GetOfferAvailability`): las que se reservaron, vendieron o despublicaron después llegan marcadas y no se vuelven a ofrecer desde la memoria. Si el cliente pregunta por una reservada (por código, link o calle), `get_property` devuelve su ficha con estado "Reservada" y el agente lo informa sin ofrecerla ni proponer visita.
  - **Alquiler con expensas**: si el cliente da un tope sin aclarar, el agente pregunta si incluye las expensas. Con "sí", la búsqueda filtra por alquiler + expensas en pesos (`maxPriceIncludesExpenses`). Cada resultado de alquiler en pesos trae el total mensual ya sumado (`monthlyTotalWithExpenses`): el modelo no hace la cuenta, y si el total pasa el tope lo dice con la diferencia.
  - **Mascotas**: valen solo las características de la ficha ("Apto mascotas"), nunca la descripción. Si la característica no está tildada, el agente dice que no figura y que lo confirma un asesor: es un dato que tiene que cargar el administrador.
  - **Lo que no está en la ficha** (distancias, servicios incluidos en las expensas, ajuste del contrato, accesibilidad, ruido, rentabilidad): no se agregan campos. El agente dice que el dato no está publicado y ofrece derivar a un asesor.
  - **Contacto oficial**: ante una posible estafa o una urgencia, o si se lo piden, el agente da las vías oficiales en el mismo mensaje (`AGENT_CONTACT_WHATSAPP`, `AGENT_CONTACT_PHONE`, `AGENT_CONTACT_EMAIL` y la página de contacto del sitio). Nunca redacta textos en nombre de Norde (aprobaciones, reservas, señas), ni como ejemplo.
  - **Ficha abierta**: el widget manda el slug de la ficha desde la que escribe el visitante; el agente la toma como la propiedad de la que habla ("este depto") y no le pide el código.
  - **Otras reglas**: responde en el idioma del cliente; distingue ambientes de dormitorios y aclara antes de buscar si el pedido no cierra; al cambiar un criterio vuelve a buscar con todos los vigentes; no amplía la zona sin que el cliente lo acepte; entiende montos abreviados ("700 lucas", "95k"); distingue preferencias de requisitos; no propone subir un tope que el cliente dio como fijo; busca un aviso nombrado por la calle sin los filtros anteriores y, si hay varios candidatos, los ofrece; distingue superficie total y cubierta.
- **UAT de compra y alquiler** (01/12/2026):
  - **Propiedad nombrada por la calle**: `search_properties` con `includeReserved` busca en lo que muestra la web (incluidas las reservadas, marcadas "Reservada", sin tarjeta). El agente identifica la ficha por calle y precio e informa su estado; la búsqueda de opciones sigue sin reservadas.
  - **Cochera y apto profesional**: la amenity "cochera" (o garage, estacionamiento) también coincide con las cocheras de Características, y "apto profesional" con ese dato, aunque la ficha no tenga la característica con ese nombre. La ficha del agente trae las cocheras de Características (`parkingSpaces`) y si es apta profesional; si la descripción dice otra cosa, muestra los dos valores.
  - **Dormitorios sin cargar**: si una búsqueda con dormitorios mínimos no encuentra nada, la tool trae como `toConfirm` las que cumplen el resto y tienen 0 dormitorios (o sin dato) con más de un ambiente, con su descripción. El agente las muestra aparte, como opción a confirmar, si la descripción dice que cumplen.
  - **Código compuesto**: el código con espacio en lugar del guion ("NBU66090 AP7398662") encuentra la ficha (`GetPropertyDetail` prueba con guion y sin separador).
  - **Tope de expensas**: `maxExpenses` filtra por las expensas solas (sin expensas cargadas, entra). La tarjeta del chat del sitio muestra alquiler, expensas y total por mes. Si la búsqueda usó filtros que el listado de la web no tiene (tope de expensas, expensas incluidas, apto crédito, superficie, amenities salvo la cochera), el link dice "Ver opciones parecidas en la web" y aclara qué no filtra.
  - **Adelanto y depósito**: si la ficha dice cuántos meses pide y no el monto, el agente lo estima con el alquiler publicado y aclara que es un estimado; lo que no figura no lo toma como $0.
  - **Contexto y marcadores**: si el cliente nombra una propiedad que no se le mostró, el agente pide calle, código o link sin cambiarla por otra de la charla. Los marcadores sin completar ("⟦?⟧") se quitan de la respuesta.

### 8.3 Pendiente

| Tema                           | Detalle                                                                                                                   |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------- |
| **F3: WhatsApp en producción** | Número de Norde, app de Meta en modo Live, token de System User, webhook en `https://<dominio>/webhooks/whatsapp`, deploy |
| **F4: Handoff**                | Bandeja en `apps/gestion`, `HandOffConversation` y `ReturnConversationToBot`, responder desde el panel                    |
| **F5: Web Chat**               | Hecho lo básico (ADR 0037). Falta: respuesta en streaming, contexto de la ficha y "seguir por WhatsApp" al derivar        |
| Asignación de asesor           | Pregunta abierta 2 (sección 7). Hoy la oportunidad nace sin asesor y el aviso va al canal del equipo                      |
| Alta de propiedades            | El stock sale del seed de desarrollo hasta que el panel tenga el ABM de propiedades                                       |
