# ADR 0057: Servidor MCP del panel

- **Estado**: aceptada
- **Fecha**: 2026-11-29

## Contexto

Ezequiel quiere editar los datos del panel (propiedades, emprendimientos, contactos y, más adelante, el resto) desde Claude u otro cliente MCP, sin pasar por las pantallas. Lo va a usar una sola persona.

## Decisión

- El panel expone un servidor **MCP** en `POST/GET/DELETE /api/mcp` (Streamable HTTP), con el SDK oficial `@modelcontextprotocol/server` v2. Sin sesión: cada pedido arma un servidor nuevo (`createMcpHandler`), sirve la revisión 2026-07-28 y la 2025 en modo stateless.
- Vive en `apps/gestion` (capa de presentación), en `features/mcp/`: cada **tool es un caso de uso** del core, con su **contract Zod** como `inputSchema`. Igual que una Server Action: valida con el contract, llama **un** caso de uso y mapea el `Result`. No hay lógica de negocio ni acceso a la base.
- **Autenticación**: un token fijo (`MCP_API_TOKEN`, 32 caracteres o más) que el cliente manda como `Authorization: Bearer`, comparado en tiempo constante. Sin token, el endpoint responde 404. Los pedidos rechazados tienen un cupo por IP por minuto (`MCP_REJECTED_PER_MINUTE`).
- **Identidad**: el MCP actúa como el usuario de `MCP_ACTOR_USER_ID`. En cada pedido se resuelve su `Actor` con `ResolveSessionActor`: tiene sus permisos de ese momento, un usuario suspendido o borrado corta el acceso (403) y cada cambio queda en `audit_log` a su nombre, como si lo hubiera hecho desde el panel.
- Los montos entran como texto en unidades (`AmountSchema`, "150000"); la rama `bigint` del contract no se publica en el JSON Schema. Salen en centavos, como texto.
- Las tools llevan las anotaciones MCP `readOnlyHint` y `destructiveHint` (bajas lógicas y ediciones que reemplazan una sección o una lista), para que el cliente pida confirmación.
- **Primera etapa**: propiedades, emprendimientos y contactos (buscar, ficha, historial, alta, cada sección de la ficha, etiquetas, propietarios, unidades, papelera y los catálogos que dan los IDs). Las etapas siguientes suman módulos con el mismo patrón (portales, diagnóstico y configuración: ADR 0060).

## Alternativas descartadas

- **OAuth** (el flujo estándar de MCP, el de los conectores de claude.ai): mejor experiencia y multiusuario, pero bastante más trabajo para un único usuario. Si se suman usuarios, se reemplaza el token fijo por tokens personales u OAuth con Better Auth, sin cambiar las tools.
- **App aparte (`apps/mcp`)** o **stdio local**: otro composition root y otro despliegue, o saltear el login del panel. El endpoint en el panel reusa `container.ts` y se despliega con él.

## Consecuencias

- Quien tenga el token puede hacer todo lo que puede el usuario configurado: el token se guarda como un secreto más y se rota cambiando el `.env`.
- La auditoría no distingue un cambio hecho por MCP de uno hecho en el panel (los dos son `source: gestion` del mismo usuario).
- Los clientes que solo aceptan OAuth (los conectores web de claude.ai) no se pueden conectar. Claude Code y Claude Desktop sí, con el header `Authorization`.
- El endpoint no revalida las rutas del panel (no es una Server Action): una pantalla abierta muestra el cambio al recargar.
