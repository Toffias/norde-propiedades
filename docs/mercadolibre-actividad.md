# Actividad de Mercado Libre

Abrí **Mi empresa → Publicación → Actividad de Mercado Libre** en Gestión. La ruta es `/mi-empresa/actividad-mercadolibre`. Se requieren los permisos `system-health:read` y `portals:manage`, además de tener los portales habilitados. El servidor verifica ambos permisos aunque se abra el enlace directo.

## Investigar un aviso

1. Buscá el código de la ficha o el ID de Mercado Libre. Un código solo aparece en los intercambios que lo contienen. Usá el MLA devuelto por el alta para seguir las demás solicitudes y las notificaciones.
2. Elegí una fila para comparar los datos enviados y recibidos. El detalle muestra la hora de Argentina, la duración y el identificador de solicitud de Mercado Libre cuando lo devuelve.
3. Distinguí una solicitud de Norde de una notificación entrante. Una notificación de ítem indica que se debe consultar el estado. Por sí sola no identifica quién lo cambió.
4. Para investigar un cierre, buscá un envío de Norde que haya solicitado el cierre y su respuesta. Una lectura que devuelve `closed` solo acredita el estado observado. El filtro de errores muestra respuestas HTTP de 400 en adelante y fallas de red. Un HTTP 200 puede contener errores dentro de un lote o una respuesta que el adaptador no pudo interpretar.

La pantalla registra la actividad del adaptador de Gestión a partir del despliegue de la migración `0081_mercadolibre_traffic` y el código. No importa los logs históricos ni observa el tráfico entre otros sistemas y Mercado Libre. La consulta de la pantalla solo lee la base local.

## Datos y límites

El registro conserva catorce días visibles y la tarea de mantenimiento diario elimina las filas vencidas. Los cuerpos usan una lista de campos permitidos. Las credenciales, los encabezados de autorización, el contenido de consultas de compradores y los contactos privados se ocultan. El formato del contacto permite distinguir si existe un área o un teléfono sin mostrar el número. Los cuerpos extensos se recortan. En una respuesta demasiado grande puede quedar solo la indicación del recorte.

El registro se guarda en segundo plano. Si falla el almacenamiento, se corta el proceso o se satura la captura, pueden faltar registros. Las notificaciones que exceden el límite de frecuencia se descartan antes de registrar su contenido. La ausencia de una fila no demuestra que nunca se haya hecho una solicitud.

## Altas y tareas fallidas

Si falla un alta de Mercado Libre sin ID confirmado, editar la ficha o sus fotos no vuelve a publicar. Revisá el portal y, si corresponde, usá **Reintentar publicación**. Puede consumir cupo. El conector comprueba si ya existe un aviso propio antes de crear otro. Los avisos con ID conservan la sincronización normal.

Las tareas periódicas de conciliación y recepción de consultas recorren todos los portales. Si una cuenta devuelve un error, la ejecución queda marcada como fallida con el portal y su motivo. La recepción también informa las consultas rechazadas. Las ejecuciones anteriores mantienen su historial original.
