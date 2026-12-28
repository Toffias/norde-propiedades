# ADR 0062: Planes de MercadoLibre (Plata, Oro y Oro Premium)

- **Estado**: aceptada
- **Fecha**: 2026-12-14
- **Reemplaza**: el punto "Tipo de aviso" del ADR 0024 (simple = `silver`, destacado = `gold_premium`, decisión D-33).

## Contexto

En la prueba con la cuenta tester (2026-12-13, `docs/pruebas-mercadolibre-tester-2026-12-13.md`) el paquete inmobiliario de la cuenta traía 60 avisos Plata y un destaque Oro. Norde publicaba "destacado" siempre como `gold_premium`, así que no podía usar el cupo de Oro y ML rechazaba el cambio con un error en inglés (#320). MercadoLibre no tiene "simple o destacado": el aviso tiene un tipo (`listing_type_id`), y cada tipo consume el cupo de su paquete. Zonaprop ya publicaba eligiendo un plan con sus créditos.

## Decisión

- **El plan de un aviso de propiedad en MercadoLibre es su tipo de aviso**: `silver` (Plata), `gold` (Oro) o `gold_premium` (Oro Premium). En el catálogo, `mercadolibre` pasa a `choosesPlan`, con `featuredPlans` (`gold`, `gold_premium` y `gold_special`, que no se ofrece pero lo traen los avisos vinculados de Tokko) y `defaultPlan` (`silver`). Si no se elige plan para un aviso simple, va en Plata. Simple o destacado sale del plan (`listingTypeOfPlan`), y "Pasar a destacado" se reemplaza por **Cambiar plan** (`ChangeListingPlan`). `ChangeListingType` devuelve `ListingTypeFixed` para los portales con plan.
- **Cupo por plan**: `PortalAccountDirectory.credits()` también lee MercadoLibre. Suma lo que queda de cada tipo en los paquetes activos de publicaciones y de destaques (`/users/{id}/classifieds_promotion_packs`). Un paquete ilimitado, o sin cantidades, da el plan como ilimitado (`unlimited`). Antes de publicar o de cambiar de plan se revisa que quede cupo (`NoCreditsLeft`), como en Zonaprop. Reactivar un aviso pausado de ML no consume cupo (`resumeConsumesCredit: false`).
- **Selector**: la pestaña Difusión muestra cada plan con lo que queda ("quedan 59", "no te quedan", "sin límite"). Uno sin cupo aparece deshabilitado, salvo el que ya tiene el aviso. Para un aviso nuevo se propone Plata si le queda cupo.
- **Alta en ML** (guía de paquetes de inmuebles): un paquete de publicaciones (también los mixtos) puede traer cupo de Oro u Oro Premium para el alta. En ese caso se crea directo con ese tipo. Si el destaque solo está en un paquete de destaques, se crea en Plata y después se pasa al plan con `POST /items/{id}/listing_type`. Si ML no deja destacarlo, el aviso queda publicado en Plata con el contenido pendiente, y la próxima sincronización lo vuelve a intentar. Lo mismo vale al volver a publicar un aviso cerrado.
- **Actualización**: si el aviso tiene plan, su tipo en ML tiene que ser ese, así que Oro y Oro Premium se distinguen. Si ML rechaza el cambio, el motivo se dice en castellano ("MercadoLibre no dejó pasar el aviso a Oro: revisá que la cuenta tenga cupo…").
- **Vincular un aviso**: el plan es el `listing_type_id` del aviso de ML.
- **Datos (migración `0083`)**: los avisos simples de ML sin plan pasan a `silver`. Los destacados quedan sin plan, porque pueden ser Oro u Oro especial (vinculados de Tokko) y no hay que pasarlos a Oro Premium. Sin plan, se siguen comparando como simple o destacado hasta que alguien elija uno.
- **Aviso de otra cuenta (#321)**: el multiget (`/items/bulk`) devuelve los 403 sin `body` y el esquema lo pedía (en Zod 4, `z.unknown()` es obligatorio), así que todo se leía como "el portal no respondió". Ahora un 403, o un vendedor distinto, es `RemoteListingOfOtherAccount`, con su propio mensaje. Lo mismo vale para las visitas: si ML niega todas las métricas y el aviso da 403, se dice que es de otra cuenta.

## Consecuencias

- Los emprendimientos (`mercadolibre_developments`) no cambian: su tipo lo da el paquete de emprendimientos.
- Si ML rechaza un cambio de plan, la publicación queda con el plan pedido y el error, y no se vuelve atrás. La revisión del cupo antes del cambio y las opciones deshabilitadas son el resguardo.
- El cupo se lee de ML cada vez que se abre la pestaña Difusión (con el mismo caché de créditos que Zonaprop).

## Alternativas descartadas

- **Seguir con simple o destacado y mapear destacado a Oro**: deja afuera Oro Premium y no muestra el cupo de cada plan.
- **Pasar los destacados de antes a `gold_premium` en la migración**: subiría de categoría (y de costo) avisos de Tokko en Oro.
