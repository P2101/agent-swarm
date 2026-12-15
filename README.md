# Sorare Scout

Dashboard personal para consultar tu colección Sorare, los próximos partidos y estadísticas de rendimiento.

![Captura del dashboard Sorare Scout con datos ficticios](docs/dashboard-demo.png)

La captura y las métricas de la interfaz son datos ficticios; no muestran una cuenta Sorare real.

## Arrancar en local

Necesitas Node.js 20 o posterior. Ejecuta `npm install` para instalar dependencias. El botón **Conectar con Sorare** usa el flujo GraphQL `signIn` documentado por Sorare: el navegador obtiene la sal y calcula bcrypt localmente; el servidor recibe solo ese hash y conserva el JWT en memoria. Si prefieres OAuth, configura `SORARE_CLIENT_ID`, `SORARE_CLIENT_SECRET` y `APP_SESSION_SECRET` en `.env`, y registra `http://localhost:3000/auth/sorare/callback` en Sorare.

```bash
npm start
```

Esto arranca el dashboard Sorare y el MCP HTTPS en los puertos locales `3000` y `3443`. Abre <http://localhost:3000> y pulsa **Conectar con Sorare**. El login admite el paso de 2FA. El servidor escucha en `127.0.0.1`; la contraseña se procesa en el navegador y no se almacena. Sorare documenta que el JWT expira a los 30 días y no puede revocarse; cerrar sesión lo borra solo de la memoria local. El flujo OAuth también está disponible en `/auth/sorare` si se configura.

## Agent Swarm local

El runtime de Agent Swarm está en `agent-swarm/runtime/` y escucha en `127.0.0.1:3013`; sus workers están en Docker y solo tienen puertos locales. El MCP privado de Sorare usa HTTPS entre los workers y el servidor local. Los secretos y el certificado local quedan fuera de Git.

Para levantarlo después de reiniciar Docker:

```powershell
make swarm-up
```

Para volver a arrancar el dashboard y MCP de Sorare, desde la raíz del proyecto:

```powershell
npm start
```

Agent Swarm ofrece su interfaz de administración en `app.agent-swarm.dev` conectada directamente a `http://localhost:3013`; el API y agentes siguen ejecutándose en tu equipo. También se puede autoalojar esa interfaz si quieres evitar usar la app web.

## Estado actual

- Dashboard adaptable con resumen, plantilla, calendario y gráficas de ejemplo.
- Login GraphQL de Sorare con bcrypt calculado en el navegador, soporte de 2FA, JWT en memoria y cookie de sesión `HttpOnly`.
- Flujo OAuth alternativo con comprobación de `state` y renovación del token mientras el proceso siga activo.
- El perfil de usuario se consulta a Sorare GraphQL tras conectar la cuenta.
- Los números, nombres de jugadores, partidos, porcentajes y puntuaciones visibles son **datos ficticios de demostración**. No representan tu colección ni predicciones reales.

## Próximos pasos

1. Añadir una clave aleatoria independiente en `SORARE_AGENT_KEY` y registrar `/mcp` en Agent Swarm. El MCP solo expone consultas GraphQL de lectura y el perfil autenticado.
2. Consultar desde GraphQL las cartas del usuario y los partidos de sus jugadores, adaptando las consultas al esquema vigente de Sorare.
3. Guardar snapshots para calcular medias recientes y evolución histórica.
4. Añadir estimaciones de titularidad y victoria solo con fuentes de datos disponibles, mostrando su origen y nivel de confianza. La API puede devolver nula la probabilidad de participación; la app no debe presentar esos datos de muestra como probabilidades reales.
5. Persistir sesiones de forma cifrada si se despliega fuera del entorno local y añadir protección operativa para producción.

No pongas contraseñas, hashes de contraseña ni tokens de Sorare en `.env` o en Git. No compartas el archivo `.env` ni subas sus valores al repositorio. Para una integración nueva, OAuth sigue siendo la alternativa preferible porque sus tokens se pueden revocar.

## Pruebas

Requiere Node.js 20 o posterior. Las pruebas usan respuestas OAuth y GraphQL simuladas; no necesitan credenciales ni hacen solicitudes a Sorare.

```bash
npm test
```

GitHub Actions ejecuta estas pruebas en Node.js 20 y 22. Dependabot revisa semanalmente las dependencias npm y las GitHub Actions.

## Seguridad y contribuciones

Consulta [SECURITY.md](SECURITY.md) para reportar vulnerabilidades y [CONTRIBUTING.md](CONTRIBUTING.md) para proponer cambios. Las plantillas están disponibles para issues y pull requests.

## Licencia

Este repositorio aún no tiene una licencia. La publicación del código no concede por sí misma permiso para reutilizarlo. Añadiremos una licencia cuando se decidan los permisos deseados.
