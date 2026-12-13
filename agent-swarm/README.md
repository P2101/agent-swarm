# Agent Swarm para Sorare Scout

Este directorio contiene la configuración de los agentes de dominio. Es independiente del dashboard deportivo `public/` y del servidor Node de la app. Agent Swarm aporta el orquestador y su propio dashboard de actividad; el dashboard Sorare de este repositorio sigue siendo la aplicación del usuario.

## Agentes previstos

1. **Sorare Lead** — recibe la pregunta, determina qué datos hacen falta, delega y entrega una respuesta breve con incertidumbre y fuentes.
2. **Sorare Data** — consulta la cuenta conectada y devuelve datos estructurados de plantilla, jugadores, calendario y puntuaciones. Solo lectura.
3. **Sorare Analyst** — calcula medias y estimaciones a partir de datos entregados por Sorare Data. Nunca inventa probabilidades si falta una fuente.

Las instrucciones y skills están en `import/sorare-scout/`. Agent Swarm las importa al arrancar desde `SWARM_IMPORT_SOURCES`; el conflicto `overwrite` mantiene la configuración desplegada sincronizada con estos archivos.

## Integración Sorare

El servidor local expone `/mcp` por HTTPS en `https://host.docker.internal:3443/mcp`, autenticado con `SORARE_AGENT_KEY`. El certificado local se monta como CA de confianza en los workers. El token OAuth de Sorare se queda en el proceso web y nunca se envía al agente. El MCP ofrece `sorare_connection_status`, `sorare_profile` y `sorare_graphql_read`; este último bloquea mutations/subscriptions y permite consultar el esquema actual de Sorare. El agente de datos puede consultar plantilla, partidos y puntuaciones mediante GraphQL, siempre que el esquema y los permisos OAuth lo permitan.

Los datos reales aún requieren crear la app OAuth de Sorare, guardar su client ID/secret en el `.env` raíz y conectar la cuenta desde el dashboard. Los tokens viven en memoria y se pierden al reiniciar el servidor. No se incluyen mutaciones de mercado, compras, ventas, ofertas ni acciones de wallet. Si Sorare devuelve una probabilidad como `null`, no se rellenará con un porcentaje inventado.

No se incluyen mutaciones de mercado, compras, ventas, ofertas ni acciones de wallet. Si la API devuelve un campo de probabilidad como `null`, la herramienta lo devolverá como ausente; no lo rellenará con un porcentaje inventado.

## Arranque de Agent Swarm

Agent Swarm se despliega como un servicio separado, recomendado en `agent-swarm/runtime/` para que su `.env`, base de datos y Docker Compose nunca se mezclen con el `.env` de Sorare Scout. El host necesita Docker Compose, al menos 4 vCPU, 8 GB de RAM y 40 GB libres. El wizard debe usar el harness `codex`; Agent Swarm admite autenticación de Codex por ChatGPT OAuth o API key.

El runtime local está instalado en `runtime/` con el preset `dev`, enlazado a Codex y escuchando solo en `127.0.0.1:3013`. El Compose monta `import/sorare-scout` y el certificado MCP como volúmenes de solo lectura y carga la configuración de agentes desde `SWARM_IMPORT_SOURCES`.

```yaml
- id: sorare-scout
  type: dir
  path: /import/sorare-scout
  onConflict: noop
```

Los agentes son Sorare Lead, Sorare Data y Sorare Analyst. El API y workers de Agent Swarm corren en Docker local. Para que ejecuten tareas, termina la autenticación Codex siguiendo `runtime/` y añade el OAuth de Sorare al `.env` raíz. Arranca el dashboard y MCP local con `npm start`; abre `http://localhost:3000`. El MCP está registrado para el swarm y usa el endpoint HTTPS local. El dashboard oficial de Agent Swarm puede abrirse desde `app.agent-swarm.dev` conectado al API local, o autoalojarse por separado si no quieres cargar esa interfaz desde la web.
