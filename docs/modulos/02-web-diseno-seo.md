# Módulo 2: Web + Diseño + SEO

> Documento de detalle del módulo "Web + Diseño + SEO" de [diagrama-general.md](../diagrama-general.md).
> Base técnica: el enfoque Next.js + Payload CMS de `C:\DS-DESIGN-Landing`.

## 1. Objetivo

El sitio público de Norde Propiedades:

- **Rediseño** completo del sitio.
- **Blog + SEO + GEO**, para posicionar en Google y en buscadores de IA (ChatGPT, Perplexity, Gemini, AI Overviews).
- **Sugerencias al ingresar y Destacados**: un modal promocional con un emprendimiento o una unidad que Norde quiera publicitar, más los destacados en la home.
- **Oportunidades por mail**: alertas de propiedades nuevas según la búsqueda de cada persona.
- **Web Chat**: el widget del agente de IA del módulo 1.

### División de responsabilidades

| Qué                                                          | Dónde se administra                                                                                              |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------- |
| Blog: artículos, categorías, autores                         | **Payload CMS** (admin en `/admin` del sitio)                                                                    |
| Páginas institucionales: home, nosotros, servicios, contacto | **Payload CMS** (page builder por bloques)                                                                       |
| Header, footer, redirecciones, formularios                   | **Payload CMS**                                                                                                  |
| **Propiedades, emprendimientos, destacados**                 | **Sistema de Gestión** (módulo 3). Se cargan en el panel; la web solo los **lee**, con los casos de uso del core |
| Clientes, consultas, suscripciones a alertas                 | **Sistema de Gestión**. La web solo **envía** los datos                                                          |

> Payload queda como CMS de **contenido editorial**, no como sistema del negocio. Así no se duplican propiedades ni clientes en dos lugares.

---

## 2. Stack (reutilizado de DS-DESIGN-Landing)

| Pieza           | Tecnología                                                               |
| --------------- | ------------------------------------------------------------------------ |
| Framework       | **Next.js 16** (App Router), React 19, TypeScript                        |
| CMS             | **Payload 3.85** embebido en el mismo Next.js                            |
| Base de datos   | PostgreSQL (`@payloadcms/db-postgres`), con migraciones versionadas      |
| Editor          | Lexical: headings, bloques embebidos, tablas, links internos             |
| Plugins Payload | `seo`, `redirects`, `nested-docs` (categorías), `search`, `form-builder` |
| UI              | Tailwind v4 + shadcn/ui + Radix + lucide-react                           |
| Imágenes        | `sharp`, con tamaños predefinidos (thumbnail … xlarge y **og 1200x630**) |
| Sitemaps        | `next-sitemap` + sitemaps dinámicos por route handler                    |
| Analítica       | Google Tag Manager, más eventos de click propios (WhatsApp, redes)       |
| Paquetes        | pnpm                                                                     |
| Deploy          | VPS Hostinger + PM2 + Nginx + Certbot, con deploy por GitHub Actions     |

### Qué se copia tal cual

- **Colección `Posts`**:
  - Pestañas de contenido, meta y SEO.
  - Borradores con autoguardado, publicación programada, hasta 50 versiones y live preview (mobile, tablet, desktop).
  - `relatedPosts` elegidos a mano, categorías y **autores con bio**, que es una señal E-E-A-T.
  - Revalidación del caché al publicar o despublicar.
- **`constants/business.ts`**: una única fuente para los datos del negocio (nombre, teléfono, WhatsApp, dirección, coordenadas, redes). La usan la metadata, el JSON-LD y `llms.txt`.
- **`generateMeta`**: title, description, canonical, Open Graph y Twitter card.
- **JSON-LD**:
  - `Organization` con `@id` en todas las páginas.
  - `BlogPosting` con autor `Person`.
  - `FAQPage` en el bloque de preguntas frecuentes.
  - `AggregateRating` y `Review` en el bloque de reseñas.
- **Sitemaps** separados para páginas y posts, con caché por tag.
- **`llms.txt`** generado por una ruta.
- **Headers de seguridad**: HSTS, `nosniff`, `X-Frame-Options`, Referrer-Policy, Permissions-Policy.
- **Preview seguro** con `PREVIEW_SECRET` y draft mode.
- **Procedimiento editorial** de `content/blog/README.md`:
  - Sin H1 en el cuerpo del artículo.
  - Foto de portada real y autor real.
  - Preguntas frecuentes al final.
  - Frecuencia sugerida: 2 posts por semana.
- **Skills de redacción** (`skills/blog`, `skills/blog-anti-ia`), adaptadas al rubro inmobiliario.

### Qué NO copiar o hay que corregir (problemas detectados en DS-DESIGN-Landing)

| Problema                                                                                           | Corrección en Norde                                                                                                                               |
| -------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Imágenes en disco local (`public/media`)                                                           | Adapter de nube (`@payloadcms/storage-s3`, compatible con S3 y Cloudflare R2). Es el mismo "servicio en la nube para IMGs" del sistema de gestión |
| La paginación usa botones con `router.push`, que los buscadores no pueden seguir                   | Paginación con `<a href>` reales                                                                                                                  |
| Se pre-generan `ceil(total/10)` páginas pero se listan 12 por página                               | Una sola constante de tamaño de página                                                                                                            |
| No hay páginas de categoría                                                                        | `/blog/categoria/[slug]` con su metadata y su lugar en el sitemap                                                                                 |
| El plugin de búsqueda está configurado pero no hay página `/search`                                | Página de búsqueda del blog, o sacar el plugin                                                                                                    |
| Textos en inglés ("Author", "Date Published", autores unidos con "and")                            | Todo en español                                                                                                                                   |
| La imagen OG por defecto no existe                                                                 | Imagen OG real de la marca Norde                                                                                                                  |
| La URL de los posts en el plugin SEO (`generateURL`) arma `/slug` en lugar de `/posts/slug`        | Corregir la ruta                                                                                                                                  |
| Falta `BreadcrumbList`                                                                             | Implementarlo en blog y propiedades                                                                                                               |
| No hay fecha visible de "última actualización"                                                     | Mostrarla en los posts                                                                                                                            |
| Husky y lint están rotos (scripts inexistentes, ESLint circular) y el test E2E está desactualizado | Dejar lint, typecheck y tests funcionando desde el día 1                                                                                          |
| El blog vive en `/posts`, con redirección desde `/blog`                                            | Usar **`/blog`** como ruta principal (mejor para SEO en español)                                                                                  |

---

## 3. Rediseño: páginas del sitio

| Página                                                             | Contenido                                                                                                                                                                          | Fuente de datos             |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| **Home**                                                           | Hero con buscador (operación, tipo, zona), Destacados, sugerencias, emprendimientos, servicios (tasaciones, administración de alquileres), reseñas, últimos posts                  | Payload (bloques) + core    |
| **Listado de propiedades** `/propiedades`                          | Filtros (operación, tipo, zonas, precio con conversión de moneda, ambientes, dormitorios, baños, m², antigüedad, características), orden, vista de **lista y de mapa**, paginación | Core (`properties`)         |
| **Ficha de propiedad** `/propiedades/[slug]`                       | Galería, datos, mapa, descripción, botón "Consultar por WhatsApp", **web chat con contexto de la propiedad**, propiedades similares                                                | Core (`properties`)         |
| **Emprendimientos** `/emprendimientos` y `/emprendimientos/[slug]` | Ficha del desarrollo, unidades disponibles, avance de obra                                                                                                                         | Core (`properties`)         |
| **Landings por zona y operación**                                  | Por ejemplo, `/alquiler/departamentos/palermo`: texto editorial más el listado filtrado (ver 4.3)                                                                                  | Payload + core              |
| **Tasaciones** `/tasar-mi-propiedad`                               | Formulario de contacto (nombre, teléfono, email y descripción), que entra como consulta en la bandeja                                                                              | Formulario → core           |
| **Vender o alquilar con Norde**                                    | Propuesta de valor para propietarios                                                                                                                                               | Payload                     |
| **Blog** `/blog`                                                   | Listado, categorías, artículo, autor                                                                                                                                               | Payload                     |
| **Nosotros y contacto** `/contacto`                                | Historia (línea de tiempo), cifras, equipo con foto y matrícula (señal E-E-A-T), reseñas de Google elegidas, formulario, WhatsApp y canales                                        | Payload + formulario → core |
| **Política de privacidad** `/privacidad`                           | Texto fijo (Ley 25.326): datos que se recolectan, asistente de IA, proveedores, derechos, cómo pedir la supresión. La URL la pide Meta para WhatsApp. Link en el pie de página     | Código (sin Payload)        |

**Transversal a todo el sitio:**

- Botón flotante de WhatsApp, salvo con el chat de IA prendido: su burbuja lo reemplaza (un solo botón flotante).
- Widget de web chat.
- Tema claro y oscuro con tokens semánticos.
- Diseño mobile-first.

**Diseño:**

- La identidad de Norde (paleta, tipografía, tono) está en [diseno-web.md](../diseno-web.md). El `DESIGN.md` de DS-DESIGN-Landing describe otro producto y no se usa.
- Se mantienen las reglas útiles: solo tokens semánticos (`bg-card`, `text-foreground`), extender los componentes de shadcn en lugar de reescribirlos y probar en claro y oscuro.

**Performance** (impacta en SEO):

- Las fichas de propiedad se generan con **ISR** (render estático con revalidación).
- Cuando cambia una propiedad, el sistema de gestión llama a un webhook de revalidación de la web (`revalidateTag('property:<id>')`).
- Imágenes con `next/image` y tamaños responsivos.
- El logo de Mi empresa pasa por el optimizador de `next/image` (WebP al ancho que se muestra), salvo que sea SVG.
- El video de entrada de la home no se baja en la carga: empieza 2,5 s después de `load` (no con red lenta ni "ahorro de datos") o al acercarse al botón "Ver propiedades".
- **Pantalla de carga**: en la primera visita de la sesión, el logo con una barra que va y viene tapa la página hasta que el navegador termina de bajar los recursos (`load`), con un mínimo de 0,9 s y un máximo de 4,5 s. No vuelve al navegar dentro del sitio ni en la misma sesión. Sin JS no se muestra y, si el script falla, se esconde sola a los 6 s.

---

## 4. Blog + SEO + GEO

### 4.1 Blog

- Misma estructura de Payload que DS-DESIGN-Landing, con las correcciones de la sección 2.
- **Categorías sugeridas**: Comprar, Alquilar, Vender, Inversión, Barrios, Créditos hipotecarios, Legales y contratos, Mercado inmobiliario.
- **Temas con alta intención y alta citabilidad por IA**:
  - Guías de barrios ("Vivir en Palermo: precios, transporte, seguridad").
  - Costos ("¿Cuánto cuesta escriturar en CABA en 2026?").
  - Alquileres ("Cómo se calcula el aumento por IPC").
  - Créditos hipotecarios, pasos para vender, tasación.
- **Enlazado interno**: los artículos enlazan a las landings de zona y a las propiedades, y las fichas de propiedad enlazan a la guía del barrio.

### 4.2 SEO técnico

- **Metadata** por página (title, description, canonical, OG) con `generateMeta`.
- **JSON-LD específico del rubro**:
  - `RealEstateAgent` (en lugar de `FurnitureStore`) para la organización, con dirección, `geo`, `sameAs` y horario.
  - **Ficha de propiedad**: `RealEstateListing` con `Offer` (precio y moneda), y un `Accommodation`, `Apartment` o `House` con `address`, `geo`, superficie y ambientes.
  - `BreadcrumbList` en fichas, landings y blog.
  - `FAQPage` en los posts y en las landings de zona.
  - Agentes del equipo como `Person` con `worksFor`.
- **Sitemaps**:
  - Páginas y posts, como en DS-DESIGN-Landing.
  - **Propiedades** y **emprendimientos**, generados desde el core (solo publicadas).
  - Landings por zona.
- **Propiedades vendidas o dadas de baja**: devolver `410` o redirigir a propiedades similares. Nunca un `404` masivo.
- **`robots.txt`**: bloquear `/admin` y las rutas de filtros con parámetros infinitos. Permitir explícitamente los crawlers de IA (GPTBot, ClaudeBot, PerplexityBot, Google-Extended).

### 4.3 Landings programáticas por zona

- Una combinación de **operación, tipo y zona** tiene página propia solo si hay stock suficiente (por ejemplo, 3 o más propiedades). Así se evitan páginas vacías o "thin content".
- El contenido editorial de la landing (intro, preguntas frecuentes del barrio) se carga en Payload con una colección `Zonas` (nombre, slug, texto, FAQ, imagen). El listado se trae del core.

### 4.4 GEO (buscadores de IA)

- **`llms.txt`** con la descripción del negocio, zonas donde opera, servicios, links a las categorías de propiedades y a las guías del blog.
- Contenido **citable**:
  - Respuestas directas en el primer párrafo.
  - Datos concretos (precios promedio, costos, plazos) con fecha.
  - FAQ al final de cada artículo.
- **Autoridad de marca**:
  - Google Business Profile.
  - Perfiles consistentes en redes y portales (`sameAs`).
  - Reseñas.
- Auditoría GEO inicial y mensual con los skills `geo-*` disponibles. DS-DESIGN-Landing arrancó en 64/100; conviene medir el punto de partida de Norde.

---

## 5. Sugerencias al ingresar y Destacados

- **Destacados**: propiedades marcadas como "Destacada" en el sistema de gestión. Se muestran en la home y en los listados (primeras posiciones o un bloque aparte).

### Sugerencias al ingresar: modal promocional

Al abrir la web, aparece un **modal con un emprendimiento o una unidad a la venta** que Norde quiera publicitar.

> **Implementado: emprendimiento destacado** (módulo 3, §4.4). `GetFeaturedDevelopment` (con caché, tags de emprendimientos y propiedades) y `FeaturedDevelopmentModal` en el layout:
>
> - Aparece una vez por sesión (`sessionStorage`, por emprendimiento: si cambia el destacado, se vuelve a ver), medio segundo después de la pantalla de carga. No sale en la ficha del propio emprendimiento ni en un envío (`/e/…`).
> - **Desktop y tablet** (desde 768 px): ventana con un collage de hasta 5 fotos apiladas e inclinadas que rotan solas (y con un click), sobre el fondo del tema; a la derecha, nombre, ubicación, tipo, entrega, unidades, el comienzo de la descripción, el "desde", "Consultar por WhatsApp" y "Ver emprendimiento". La X aparece a los **2 segundos**, con un anillo que se completa; hasta entonces el click afuera no cierra. **Esc cierra siempre** (accesibilidad).
> - **Mobile**: banner chico abajo (fotos, nombre, precio y WhatsApp), que deja libre el botón flotante. Sin interstitial.
> - Con `prefers-reduced-motion`, sin animaciones ni rotación.
> - Pendiente: promociones de unidades o propiedades, vigencia, imagen propia y métricas (GTM).

**Se configura en el Sistema de Gestión** (ver módulo 3, sección 4.4), porque lo que se promociona es una propiedad o un emprendimiento de ahí:

- Qué promocionar: un emprendimiento, una unidad o una propiedad.
- Imagen propia del modal (opcional). Si no se carga, se usa la portada de la propiedad.
- Título, texto corto y botón de acción ("Ver emprendimiento", "Consultar por WhatsApp").
- Vigencia (desde y hasta) y activo o inactivo.
- Opcional: más de una promoción activa, con rotación o prioridad.

**Comportamiento en la web:**

- Aparece 1 o 2 segundos después de cargar la página, no antes de mostrar el contenido.
- Se muestra **una vez por sesión** (o cada N días), con un registro en `localStorage`, para no molestar al que ya lo cerró.
- Se cierra con una X visible, con Esc o tocando afuera. Es accesible (foco atrapado, `role="dialog"`).
- **En mobile**: conviene un banner inferior o una tarjeta chica en vez de un modal a pantalla completa, porque Google penaliza los "interstitials intrusivos" en mobile.
- Se registran vista, click y cierre (GTM y eventos de click) para medir si la promoción funciona.
- Se carga con el caso de uso `GetActivePromotion` del core, cacheado y revalidado cuando cambia la promoción en la gestión.

---

## 6. Oportunidades por mail

Alertas de propiedades nuevas que coinciden con la búsqueda de cada persona.

**Implementado (#208, ADR 0054)**: el listado ofrece "Suscribirme a esta búsqueda" (nombre, email y frecuencia: cada 3 días, semanal o mensual), con doble confirmación en `/suscripcion/<token>`. El contacto queda en el panel con una búsqueda con envío automático y el resumen lo manda el panel (módulo 3, §3.4). Lo de abajo es el planteo original: la ficha, el web chat y el blog todavía no ofrecen suscribirse, y no hay envío inmediato.

1. **Suscripción**: el visitante deja su email y su búsqueda desde:
   - Un formulario "Avisame cuando haya algo así" en el listado o en la ficha.
   - El web chat (el agente puede ofrecerlo).
   - La suscripción al blog.
2. La suscripción se guarda en el **sistema de gestión** como cliente con una búsqueda guardada (origen = web).
3. **Cruce**: una tarea programada del sistema de gestión detecta propiedades nuevas o bajas de precio que coinciden con cada búsqueda guardada (ver módulo 3, sección 3.4).
4. **Envío**: un mail con las propiedades (plantilla con la marca Norde), con frecuencia **inmediata, diaria o semanal** a elección del usuario.
5. **Cumplimiento**:
   - **Doble opt-in**.
   - Link de baja en cada mail.
   - Registro del consentimiento (Ley 25.326 de Protección de Datos Personales).
   - Dominio propio con SPF, DKIM y DMARC configurados.

**Servicio de mailing** (costo en "Otros costos"). Opciones:

- **Resend** o **Postmark**: transaccionales, simples y baratos.
- **Brevo**: incluye campañas y newsletter.
- **Hostinger Reach**: si todo queda en Hostinger.

Recomendación: usar un servicio transaccional para las alertas y, si más adelante se quiere un newsletter del blog, evaluar Brevo o Reach.

---

## 7. Integración con el Sistema de Gestión

La web **no consume una API de la gestión**. Llama directamente a los casos de uso de `@norde/core` desde Server Components y Server Actions (ver [arquitectura.md](../arquitectura.md)).

| Uso                                      | Caso de uso (módulo)                                                                                                                                                                               | Modo                                                             |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Listado y filtros                        | `SearchProperties` (`properties`): filtros, orden y página; la misma búsqueda que usa el agente                                                                                                    | Server Component, con caché                                      |
| Ficha                                    | `GetPropertyDetail` (`properties`) por slug. `PropertyNotListed` (vendida o despublicada; una reservada se muestra con la portada "Reservado") → 200 con `noindex`; borrador → 404                 | ISR con tag `property:<id>`                                      |
| Emprendimientos                          | `SearchPublishedDevelopments` y `GetPublishedDevelopment` (`properties`); sus unidades, con `SearchProperties` y `developmentId`                                                                   | Listado con caché; ficha ISR, tags `developments` y `properties` |
| Destacados y similares                   | `SearchProperties` con `featuredOnly`, o con `excludePropertyId` y los filtros de la ficha                                                                                                         | Con caché                                                        |
| Modal promocional                        | `GetActivePromotion` (`promotions`)                                                                                                                                                                | Con caché, tag `promotions`                                      |
| Mapa                                     | `GetPublicPropertyMap` (`properties`): los pines con los filtros del listado (hasta 300), con lo que muestra su tarjeta                                                                            | Con caché                                                        |
| Formularios (contacto, tasación, alerta) | `RegisterContact` (`clients`), `SubscribeToAlerts` (`clients`)                                                                                                                                     | Server Action con rate limit y Turnstile, `actor = system:web`   |
| Fotos                                    | `GetPublicPhoto` (`properties`) en `/fotos/<id>/<versión>`                                                                                                                                         | Route handler, caché inmutable                                   |
| Revalidación                             | `property_changed`, `development_changed`, `media_changed` o `media_deleted` → job `RevalidatePublicProperty` o `RevalidatePublicDevelopment` en `apps/gestion` → `POST /api/revalidate` de la web | Webhook firmado (ADR 0023)                                       |

- La web se conecta con el mismo usuario de base que las otras apps (ADR 0015). Lo que puede hacer lo limita su `Actor`: `system:web`, con `properties:read`.
- **Qué se publica** lo decide el dominio (`properties/domain/public-listing.ts`):
  - Solo propiedades disponibles, con "Publicar en web" y al menos una operación.
  - El precio de cada operación, salvo que la propiedad oculte el precio en la web o la operación sea "a consultar".
  - La dirección exacta solo si la propiedad lo permite; si no, la dirección aproximada (`publish_address`). Lo mismo con el pin del mapa, que se redondea a la manzana.
  - Las fotos y planos marcados "Mostrar en la web" que ya tienen su versión web, con marca de agua si Mi empresa la activó. La original nunca.
  - Las fotos se sirven en `/fotos/<id>/<versión>`. La versión cambia cuando cambia la foto, así se cachean para siempre ([ADR 0023](../adr/0023-fotos-publicas-y-revalidacion-de-la-web.md)).
  - La web lee el mismo bucket privado que el panel, con su propia clave de solo lectura. El panel ve todo; la web, solo lo publicado.
- **Qué se publica de un emprendimiento** (`properties/domain/public-development.ts`):
  - Solo los que están en "Comercializando" y fuera de la papelera. "Cargando información" no se publica.
  - La dirección para publicar y la zona del mapa (siempre aproximada). La dirección exacta, el desarrollista y el contacto comercial nunca salen de la consulta.
  - Las unidades que cuenta, lista y cotiza son las que se publicarían solas: disponibles y con "Publicar en web".
  - El "desde" es el menor precio de venta visible de esas unidades. Si hay unidades en dólares y en pesos, manda el dólar (no se comparan monedas).
  - Las fotos de su galería salen por la misma ruta `/fotos/<id>/<versión>` que las de las propiedades.
- **Revalidación** ([ADR 0023](../adr/0023-fotos-publicas-y-revalidacion-de-la-web.md)):
  - Cualquier cambio de una propiedad, de un emprendimiento o de sus galerías emite un evento.
  - Un job de `apps/gestion` llama a `POST /api/revalidate` de la web, firmado con el secreto compartido (`WEB_REVALIDATE_SECRET` en gestión, `REVALIDATE_SECRET` en la web). El cuerpo lleva `propertyId` o `developmentId`.
  - La web invalida `property:<id>` y `properties`, o `development:<id>` y `developments`. Las lecturas de emprendimientos declaran los dos tags de listado: un cambio de una unidad llega como cambio de propiedad y también rearma la ficha del emprendimiento.
  - Como respaldo, las consultas cacheadas expiran cada hora.
  - Con un `propertyId`, la web además precalienta sus fotos: las pide a `/_next/image` en los anchos que usa el sitio, una a la vez, para que la primera visita las encuentre convertidas ([ADR 0042](../adr/0042-fotos-de-la-web-en-webp-y-precalentadas.md)).
- **Optimización de fotos** ([ADR 0042](../adr/0042-fotos-de-la-web-en-webp-y-precalentadas.md)): `next/image` entrega solo WebP y pocos anchos (`src/lib/images/sizes.ts`). El visor de la ficha baja la foto anterior y la siguiente mientras se mira la actual.
- Los datos personales **no** se guardan en Payload. La colección `ContactMessages` de DS-DESIGN-Landing no se replica.

---

## 8. Deploy (lecciones de DS-DESIGN-Landing)

- VPS Hostinger, PM2 y Nginx (`client_max_body_size` alto para las fotos) con SSL por Certbot.
- **Deploy automático por GitHub Actions**: primero CI (instalar, `generate:types`, `migrate`, `build`); si pasa en `main`, deploy por SSH con `pm2 reload`.
- Lecciones a mantener:
  - Build en el VPS con `--max-old-space-size=2048` y swap de 4 GB.
  - Correr `payload migrate < /dev/null`, porque el prompt interactivo colgó un deploy.
  - **Nunca** correr Payload en modo dev contra la base de producción.
  - Los `defaultValue` no completan globals que ya existen: hacen falta scripts de corrección.

---

## 9. Plan de trabajo sugerido

| Fase                          | Alcance                                                                                                                                  |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| **F1: Base**                  | Proyecto Next.js + Payload a partir de DS-DESIGN-Landing, limpio y con las correcciones de la sección 2. Storage en la nube. CI y deploy |
| **F2: Diseño**                | Identidad de Norde, `DESIGN.md`, componentes base, header y footer, home                                                                 |
| **F3: Propiedades en la web** | Listado, filtros, mapa, ficha y emprendimientos consumiendo los casos de uso del core, más revalidación                                  |
| **F4: Blog**                  | Posts, categorías, autores, paginación y JSON-LD. Primeros 8 a 10 artículos                                                              |
| **F5: SEO y GEO**             | JSON-LD del rubro, sitemaps de propiedades, landings por zona, `llms.txt`, auditoría GEO inicial                                         |
| **F6: Conversión**            | Formularios hacia la gestión, widget de web chat (módulo 1), sugerencias y destacados                                                    |
| **F7: Alertas por mail**      | Suscripción, doble opt-in, envío periódico                                                                                               |

### Estado de implementación

**Hecho (base de F2, F4 y F5):**

- **Admin de Payload** (`/admin`), grupo "Blog":
  - **Artículos** (`posts`): pestañas Contenido, Preguntas frecuentes y SEO. Borradores con autoguardado, publicación programada (la ejecuta el cron de jobs de Payload), 50 versiones y live preview (mobile, tablet, desktop). Editor sin H1, con H2 a H4, listas, citas, tablas, imágenes y links internos a otros posts. Autores, categorías y hasta 3 artículos relacionados.
  - **Categorías** (`categories`): nombre, descripción (intro y meta description) y slug.
  - **Redirecciones** (grupo "Configuración"): 301 hacia un post o una URL.
  - **Usuarios**: nombre, cargo, bio y foto. El sitio muestra solo esos datos (nunca el email).
  - Slugs sin acentos ni eñes (`como-se-calcula-el-ipc`), con `pagina` y `categoria` reservados.
- **Blog**: `/blog`, `/blog/pagina/<n>`, `/blog/categoria/<slug>` (con su paginación) y `/blog/<slug>`. Paginación con `<a href>` y una sola constante de tamaño (`POSTS_PER_PAGE`).
- **Post**: fecha de publicación y de última actualización visibles, tiempo de lectura, autores con bio, FAQ con `<details>`, artículos relacionados.
- **SEO**:
  - `buildMetadata` (title, description, canonical, Open Graph y Twitter card) en todas las páginas.
  - JSON-LD: `RealEstateAgent` y `WebSite` sitewide, `BlogPosting` con autores `Person`, `BreadcrumbList` y `FAQPage`.
  - `sitemap.xml` (home, blog, categorías con posts y posts), `robots.txt` (crawlers de IA permitidos explícitamente), `llms.txt` e imagen OG por defecto en `/og-image.png`.
  - Headers de seguridad y `X-Robots-Tag: noindex` en el admin.
- **Home**: hero con buscador (operación, tipo y zona, hacia `/propiedades` con query params en español), servicios, últimos artículos y llamado para propietarios.
- **Caché**: ver [ADR 0011](../adr/0011-web-render-on-demand-sin-base-en-el-build.md). Al publicar, los hooks invalidan el tag `blog` y el cambio se ve en la próxima visita.
- **Identidad** ([diseno-web.md](../diseno-web.md)): dirección "Barrio claro" con el wordmark y la línea escalonada del logo. Tema en `packages/ui/src/themes/web.css`; fuentes autoalojadas.
- **Header, footer y WhatsApp flotante**: el WhatsApp aparece cuando Norde confirme el número en `src/constants/business.ts`. El footer muestra, bajo el logo y la descripción, los íconos de las redes (`BUSINESS.sameAs`) y "Dejanos tu reseña"; en la columna de contacto, un mapa chico de OpenStreetMap con el pin de la oficina (`BUSINESS.geo`).
  - **Logo**: el que Norde cargó en Mi empresa (sin logo, el dibujado con texto). Si cargó también el **logo para fondos oscuros**, ese reemplaza al común en el tema oscuro (`/logo/dark/<versión>`). Su alto se ajusta en el admin, global **Apariencia** (grupo Sitio): encabezado de 24 a 72 px en computadora (en el celular, el 80 %) y pie de 32 a 120 px. Vacío: 48 y 56 px.
- **Barra superior** (arriba del header, no fija): teléfono, email, horario y redes sociales, todo desde `src/constants/business.ts`. El horario se carga una vez en `openingHours` (formato schema.org, también va al JSON-LD) y se muestra en texto ("Lun. a Vie. 10 a 18 h"); las redes salen de `sameAs` (Facebook, Instagram, LinkedIn y YouTube, por la URL); el teléfono se muestra con `telephoneLabel`. Muestra solo lo confirmado y sin datos no aparece; en mobile quedan el teléfono y las redes.
- **Menú principal** (`src/lib/layout/site-nav.ts`): "Propiedades" despliega el listado completo y cada tipo de propiedad; "Operación" despliega Comprar, Alquilar, Emprendimientos y Tasaciones; después, Blog y Contacto. En desktop son desplegables accesibles por teclado; en mobile, grupos dentro del menú `<details>`. El header suma el botón de tema claro/oscuro (luna/sol), que se guarda en el navegador.
- **Nosotros y contacto** `/contacto`: una sola página que cuenta quién es Norde y termina en el contacto.
  - Portada con la foto de la fachada (`src/assets/fachada-norde.jpg`) en parallax y el H1 "Somos Norde".
  - Historia como línea de tiempo que se pinta al bajar, con fotos en parallax, y cifras que cuentan al aparecer. Salen del global de Payload **Nosotros** (presentación, hasta 8 hitos y hasta 4 cifras); una sección sin datos no se muestra.
  - Equipo: colección de Payload **Equipo** (nombre, cargo, área, matrícula, foto, WhatsApp propio opcional, orden y "mostrar en el sitio"), hasta 24 tarjetas. Cada integrante sale en el JSON-LD como `Person` con `worksFor`. Sin WhatsApp propio, el botón usa el de la inmobiliaria.
  - Reseñas de Google: colección de Payload **Reseñas de Google**, cargadas a mano (autor, foto opcional, detalle tipo "Local Guide · 45 reseñas", estrellas, texto, fecha, link a la reseña, orden y "mostrar en el sitio"), hasta 12 tarjetas con el formato de Google ("hace 3 meses", "Más" para textos largos). El global **Nosotros** suma un link opcional a la ficha de Google para "Ver todas en Google". "Dejanos tu reseña" abre la ficha de Norde en Google Maps (`BUSINESS.googleMapsUrl`) y aparece junto a las reseñas, en la tarjeta de la oficina de /contacto y en el footer, junto a los íconos de las redes. Sin JSON-LD `Review`: Google no muestra reseñas propias de un negocio (self-serving) como rich results.
  - Contacto: el formulario de consulta (el mismo de la ficha, sin propiedad) y los canales de `BUSINESS`, con teléfono y WhatsApp en dos tarjetas lado a lado.
  - El movimiento es un extra: el HTML del servidor ya muestra todo, y con "reducir movimiento" no hay parallax, animaciones ni conteo.
- **Tasaciones** `/tasar-mi-propiedad`: formulario de consulta (el mismo de la ficha, sin propiedad) y los canales que Norde haya confirmado en `BUSINESS`. Tasaciones suma los pasos, preguntas frecuentes (`FAQPage`) y JSON-LD `Service`. El pedido de tasación entra como **consulta** en la bandeja del panel, no como tasación: la tasación se hace a mano y se carga en el panel (decisión del 2026-11-04, #111).
- **Home**: hero a todo el ancho con la fachada de la oficina y "Ver propiedades" (entra por la puerta en video hacia el listado; el buscador quedó solo en el listado), la banda de tasación (lo primero que sube al bajar: oscura en los dos temas, "Pedir tasación" hacia `/tasar-mi-propiedad` y el teléfono para llamar), destacadas (primero las marcadas, después las más nuevas), servicios, blog y llamado a propietarios.
- **Listado** `/propiedades`: filtros en la URL en español (`operacion`, `tipo`, `ubicacion`, `zona`, `moneda`, `desde`, `hasta`, `ambientes`, `dormitorios`, `banos`, `m2-desde`, `m2-hasta`, `antiguedad`, `amoblado`, `cochera`, `caracteristica`, `orden`, `pagina`), orden, paginación en el servidor con `<a href>` y estado vacío. Indexa operación, tipo, una ubicación del catálogo y página; los filtros finos, más de una zona, una zona en texto libre y un listado sin resultados llevan `noindex` (#207, #222). La canónica nunca lleva el texto libre, y una página más allá de la última responde 404.
  - **Caché**: las lecturas con valores libres de la URL (zona en texto, precio, superficie, área del mapa o IDs de ubicaciones que no existen) no se cachean: cada combinación sería una entrada nueva. El autocompletado cachea solo las ubicaciones sin texto. Una ficha con un slug que no puede existir (mayúsculas, espacios, más de 200 caracteres) da 404 sin consultar la base; en el blog, un slug que no está publicado o una ruta que no es origen de una redirección se responden con la lista cacheada, sin una entrada por URL. El resto del freno es el `limit_req` de nginx (`docs/deploy.md`).
  - **Búsqueda automática**: cada cambio busca solo, sin botón; los campos de número (precio y m²), al salir del campo o con Enter, y muestran los puntos de miles mientras se escribe. Sin JavaScript queda un formulario común con su botón.
  - **Cambiar de operación** (Todas, Comprar, Alquilar) conserva la búsqueda (zona, tipo, ambientes, características, vista y orden) y saca solo el precio, que no sirve de una operación a la otra (auditoría del chat, 27/11/2026).
  - **Filtros aplicados**: arriba de los resultados, un chip por filtro con una × que lo saca, y "Limpiar todo".
  - **Tipo de propiedad**: selección múltiple con la cantidad de cada tipo, contada sin el filtro de tipo (`tipo` repetible). Con más de un tipo, la página no se indexa.
  - Los desplegables de selección múltiple muestran un resumen de una línea ("Casa y 2 más"); cada opción elegida se ve y se saca en los chips de arriba del listado.
  - **Barrio o localidad**: desplegable con buscador y selección múltiple (hasta 10). Al abrirlo muestra los barrios y localidades con más propiedades publicadas (sin provincias) y, al escribir, los que coinciden; cada uno con su cantidad, contando solo la operación elegida: "Mataderos (10)" (`SearchPublicLocations`, `GET /api/ubicaciones?q=&operacion=`, con límite por IP). Cada elegida viaja como `ubicacion` (repetible) e incluye sus barrios; con varias, vale cualquiera. Un texto de un link viejo (`zona`) redirige a la ubicación que mejor coincide; si no coincide ninguna, se busca como texto libre. La migración 0041 vinculó al catálogo las propiedades que solo tenían el barrio en texto.
  - **Ambientes, dormitorios y baños**: desplegables de selección múltiple (como el tipo de propiedad), con cuántas propiedades daría cada una: 1, 2, 3 y "4 ambientes o más"; 1, 2 y "3 o más" dormitorios y baños (`ambientes=1&ambientes=4`). Cada grupo se cuenta sin su propio filtro, así elegir "2 ambientes" no apaga "3 ambientes" (`GetPublicSearchFacets`).
  - **Precio**: en pesos también entran las publicadas en dólares cuyo precio convertido cae en el rango, y al revés. Convierte con la **cotización del dólar** que carga Norde en Mi empresa → General; sin cotización, solo la moneda elegida. Los bordes se redondean para no dejar afuera una que entra. Los precios ocultos nunca entran en un filtro de precio.
  - **Superficie**: desde y hasta, sobre la total o, si no está, la cubierta.
  - **Antigüedad**: a estrenar (0 años o en estado "a estrenar"), hasta 5, 10 o 20 años, o más de 20. Las que no tienen la antigüedad cargada no entran en los rangos por años.
  - **Otras características**: amoblado, con cochera y las 12 características del catálogo más frecuentes entre los resultados, con su cantidad; tiene que tener todas las elegidas.
  - **Vista de mapa** (`vista=mapa`): un pin con el precio por propiedad, agrupados cuando están cerca, y la tarjeta al tocar uno. El pin va donde lo pone la ficha: exacto o redondeado a la manzana. Al mover el mapa, "Buscar en esta zona" agrega el área (`area=sur,oeste,norte,este`), que filtra también la grilla y compara contra las coordenadas publicadas, nunca las exactas. La vista de mapa y el área llevan `noindex`.
  - Los desplegables usan un componente propio con la identidad del sitio (no el `<select>` del sistema). Los campos de formulario tienen 16 px en pantallas táctiles para que Safari de iOS no agrande la página.
- **Ficha** `/propiedades/<slug>`: galería con visor (el mosaico abre la foto tocada; "Ver las N fotos" las muestra todas juntas, una debajo de la otra, en un modal grande sobre la ficha, con pestaña de planos y, al costado, el título, la zona, el precio, el WhatsApp y las características principales (m², ambientes, dormitorios, baños, cocheras; en emprendimientos, entrega y unidades), como MercadoLibre; tocar una la amplía en el visor y al cerrarlo se vuelve al mismo lugar; la de emprendimientos funciona igual), precio de cada operación, características, planos, videos de YouTube dentro de la ficha (miniatura liviana; el reproductor de `youtube-nocookie.com` carga recién al tocar play) y recorridos como link, mapa (pin exacto o zona aproximada), consulta por WhatsApp o por formulario, similares y JSON-LD `RealEstateListing` + `BreadcrumbList`.
  - El formulario manda la consulta firmada al webhook del panel (ADR 0021), con validación y trampa para bots. El límite es compartido entre todos los formularios de consulta (ficha, contacto, tasaciones, favoritos): 5 envíos y 20 consultas cada 10 minutos, y 60 consultas por día. Los límites por IP de la web agrupan los IPv6 por su /64.
  - Una propiedad que ya no se ofrece muestra "ya no está disponible" con otras opciones y `noindex`. Next no permite responder 410 desde una página: responde 200 sin indexar. Un borrador nunca se ofreció: responde 404.
- **Favoritos**: un corazón en cada tarjeta (sobre la foto) y en la ficha ("Guardar en favoritos") guarda la propiedad en el navegador (`localStorage`, sin cuenta), hasta 20. Con al menos uno, el header muestra un corazón con la cantidad a la derecha del botón de tema. Al tocarlo abre un panel lateral con los favoritos (foto, precio, título y zona; se pueden quitar) y un formulario: nombre, teléfono o email y un mensaje opcional.
  - Al enviarlo, cada propiedad entra al panel como **una consulta propia** de la web, con los mismos datos de contacto y la propiedad vinculada: sigue el camino de cualquier consulta de la ficha (reglas de asignación por propiedad, conversión a contacto y oportunidad, historial en la ficha). El mensaje dice que vino de favoritos y cuántas propiedades tenía el envío. Decisión del 2026-11-04: una consulta por propiedad, sin cambiar el modelo de consultas.
  - Mismas defensas que el formulario de la ficha (validación, trampa para bots y el mismo límite), pero cada favorito cuenta como una consulta: un envío de 20 favoritos agota las 20 consultas de los 10 minutos.
- **Chat con el agente**: la cookie de sesión (`norde_chat`) va firmada con HMAC (`PAYLOAD_SECRET`). Una cookie sin firma, alterada o del formato viejo cuenta como sesión nueva y pasa por el tope de 10 sesiones nuevas por IP por día; así no se esquivan los límites por sesión del agente mandando un UUID nuevo en cada mensaje. Un reintento después de un error no duplica las consultas que ya entraron: el `externalId` de cada una sale del ID del envío y de la propiedad.
- **Widget del chat** (auditoría del 27/11/2026): al llegar a un límite de mensajes, el aviso ofrece seguir por WhatsApp o ver las otras vías de contacto, y el mensaje que no se respondió vuelve al campo para reintentarlo a conciencia (también si falla la conexión). Desde los 800 caracteres se muestra un contador, y al llegar a 1.000 un aviso para seguir en otro mensaje. El texto sin enviar se guarda por pestaña (`sessionStorage`) y sobrevive a una recarga. Las pestañas del mismo navegador comparten la charla (una cookie por navegador): si una cambia la charla o empieza una nueva, las otras se actualizan.
  - Enviado, los favoritos se vacían y el corazón del header desaparece.
- **Emprendimientos** `/emprendimientos`: landing de venta, de arriba hacia abajo:
  - **Portada** (banda oscura, con el H1): propuesta, botones a la grilla y a las etapas, cifras (emprendimientos, barrios y terminados; las que dan 0 no se muestran) y un collage con el emprendimiento destacado del panel (el de la ventana de bienvenida). Sin destacado, usa el próximo a entregarse en construcción, después en pozo y, si no, el más reciente (`developmentsLandingHero`). La foto grande rota entre las tres primeras (no con `prefers-reduced-motion`) y en desktop suma dos chicas al costado; en celular la foto va arriba del texto. El texto nombra los tres barrios con más emprendimientos.
  - **Elegí cuándo entrar**: una tarjeta por estado de obra (En pozo, En construcción, A estrenar = terminado) con su cantidad y lo que conviene de cada uno; lleva al listado filtrado. Las etapas sin emprendimientos no se muestran. Los textos de beneficios están para validar con Norde.
  - **Elegí tu barrio**: un panel por barrio con emprendimientos publicados (hasta 8, `ListPublishedDevelopmentLocations`), con la cantidad y una foto. La foto se elige en Payload (colección **Portadas de barrios**, por nombre de barrio, sin importar tildes ni mayúsculas); sin portada, se usa la del emprendimiento más reciente del barrio. En desktop el panel señalado se ensancha; en celular se apilan como franjas. Cada panel lleva al listado filtrado por ese barrio.
  - **Encontrá el tuyo**: los 6 más recientes, con chips por estado de obra que llevan al listado filtrado y "Ver los N emprendimientos".
  - **Cierre**: banda oscura con WhatsApp a un asesor (o Contacto si no hay número) y "Ver todos".
  - Las cifras cuentan con búsquedas de un elemento (`total`), sin traer listas (`developmentsLandingStats`).
- **Listado de emprendimientos** `/emprendimientos/listado`: los que se comercializan, con filtros en la URL (`obra`: en pozo, en construcción, terminado; `tipo`; `ubicacion`: ID de un barrio del catálogo, con sus sub-barrios; `orden`: recientes o próximos a entregarse; `pagina`) como chips que funcionan sin JavaScript, paginación en el servidor y estado vacío. Cada tarjeta muestra el estado de obra, el tipo, el "desde", la zona, las unidades disponibles y la entrega. El orden no se indexa.
- **Ficha de emprendimiento** `/emprendimientos/<slug>`: galería (si tiene fotos), "desde", entrega, características y formas de pago, planos y videos (los de YouTube, como en la ficha de propiedad), mapa de la zona, consulta por WhatsApp o formulario (sin propiedad, con el código del emprendimiento en el mensaje) y sus unidades publicadas de la más barata a la más cara, de a 12 (`/emprendimientos/<slug>/pagina/<n>`). JSON-LD `RealEstateListing` con `AggregateOffer` (cantidad de unidades y `lowPrice`) + `BreadcrumbList`. Uno que ya no se comercializa muestra "ya no está disponible" con otros emprendimientos y `noindex`.
- **Envío a un cliente** `/e/<token>` (#104, ADR 0048): las propiedades que un asesor le mandó desde el panel, con "me gusta" / "no me gusta" por propiedad y el nombre del asesor; nada del cliente. Por request, `noindex`, fuera del sitemap, `/e/` bloqueado en `robots.txt` y sin `Referer`. La apertura la registra el navegador (la vista previa de WhatsApp no cuenta); aperturas y reacciones tienen límite por IP. Vencido (90 días) o revocado, lo dice y lleva al listado.
- **Límite por IP y bloqueo** (ADR 0063): consulta, favoritos y suscripción a una búsqueda cuentan en el grupo **forms** (5 por hora, `IP_GUARD_FORMS`), además de sus límites propios; confirmar una suscripción con el link del email, en **token** (5 cada 10 minutos). En el admin de Payload, el login cuenta en **login** (10 cada 5 minutos), el olvido de contraseña y el alta del primer editor en **account** (5 por hora) y el blanqueo con token en **token**. Pasar cualquier tope bloquea a esa IP 60 minutos: los formularios, el chat y el admin le responden que hubo demasiados pedidos (en el admin, 403), y el bloqueo queda en el log. IPv6 por /64; direcciones locales siempre exentas; configuración en `IP_GUARD_*`.
- **Sitemap**: suma el listado, cada ficha publicada, `/emprendimientos` y `/emprendimientos/listado` con cada emprendimiento, `/tasar-mi-propiedad`, `/contacto` y `/privacidad`. `llms.txt` enlaza `/emprendimientos`.
- **Datos de propiedades** (base de F3): `src/container.ts` arma `SearchProperties`, `GetPropertyDetail`, `GetPublicPhoto`, `SearchPublishedDevelopments` y `GetPublishedDevelopment` con `system:web`. Ya están la ruta de fotos `/fotos/<id>/<versión>` y `POST /api/revalidate` ([ADR 0023](../adr/0023-fotos-publicas-y-revalidacion-de-la-web.md)).

**Diferencias con lo planeado:**

- El **preview** se autoriza con la sesión del admin de Payload (`/next/preview` verifica al usuario), no con un `PREVIEW_SECRET`: el secreto viajaba en la URL y no agregaba seguridad real.
- Los sitemaps usan el `sitemap.ts` de Next.js en lugar de `next-sitemap`.
- No se instalaron `search` (no hay página de búsqueda del blog todavía), `nested-docs` (las categorías son planas) ni `form-builder` (los formularios van al core, sin guardar datos personales en Payload).

**Pendiente:**

- Datos del negocio en `src/constants/business.ts`: teléfono, WhatsApp, email, dirección, Facebook e Instagram se tomaron del sitio actual (nordepropiedades.com.ar). Faltan el horario, las coordenadas, el código postal y las zonas: siguen vacíos hasta que Norde los confirme, y sin ellos no se muestran ni se publican en el JSON-LD.
- Header, footer y home editables desde Payload (globals y page builder por bloques), storage en la nube para las imágenes del blog y E2E con Playwright.
- Emprendimientos: el avance de obra (el panel todavía no lo carga), la sección de emprendimientos en la home y que la consulta desde su ficha quede asociada al emprendimiento en la bandeja (hoy entra como consulta general, con el código en el mensaje).
- Turnstile en el formulario de consulta (hoy: trampa para bots y límite por IP).

---

## 10. Preguntas abiertas

1. **Sitio actual**: ¿Norde tiene hoy un sitio web? ¿Hay URLs con posicionamiento que haya que redirigir?
2. **Dominio**: ¿cuál es el dominio definitivo? ¿Ya está registrado?
3. **Identidad visual**: ¿hay manual de marca, logo o paleta, o se diseña desde cero?
4. **Zonas**: ¿en qué barrios y localidades opera Norde? Define las landings y el `llms.txt`.
5. **"Sugerencias al ingresar"**: ✅ Definido. Es un modal promocional configurable desde la gestión (sección 5).
6. **¿Quién escribe el blog?** ¿El equipo de Norde, SurisCode con IA revisada, o ambos? ¿Con qué frecuencia?
