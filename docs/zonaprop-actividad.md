# Actividad de Zonaprop

Abrí **Mi empresa → Publicación → Actividad de Zonaprop** en Gestión. La ruta es `/mi-empresa/actividad-zonaprop`. Funciona igual que la [actividad de Mercado Libre](mercadolibre-actividad.md): los mismos permisos (`system-health:read` y `portals:manage`), filtros, detalle y límites, y catorce días de historial.

## Qué se registra

- Cada pedido de Gestión a la API de Zonaprop y su respuesta: altas, ediciones y bajas de avisos, lecturas de estado, créditos, mensajes, diagnósticos y el login.
- Cada callback que manda Zonaprop cuando llega un contacto, con lo que contestó Norde. El de un token incorrecto queda con su 401 y sin cuerpo.

Los registros empiezan con la migración `0084_zonaprop_traffic`. No se importan los logs anteriores.

## Investigar un aviso

1. Buscá el código de la ficha. Aparece el envío del aviso (`PUT`), que lo lleva como `claveReferencia`.
2. Copiá el `codigoAviso` de ese envío y buscalo: aparecen también las lecturas de estado, la baja y los mensajes, que no traen el código de la ficha.
3. Un HTTP 200 puede traer avisos o errores de Zonaprop en `errors` (`WARN-0104`, `ERR-0502`).

## Qué se oculta

Los cuerpos usan una lista de campos permitidos: un campo nuevo se ve como `[oculto]` hasta agregarlo en `zonaprop-traffic.ts`. Nunca se guardan el token, las credenciales, el secreto del callback, las URLs de las fotos ni el nombre, el email, el teléfono o el texto de un interesado. Un dato vacío se muestra vacío, para distinguir si faltaba. Del teléfono de la sucursal se guarda solo el formato (`### ####-####`), porque Zonaprop lo valida.
