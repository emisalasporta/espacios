# Espacios

Plataforma para gestionar el préstamo de espacios deportivos de la
Secretaría de Deportes y Recreación (Ministerio de Cultura, Turismo y Deporte).

Las instituciones piden un espacio desde un formulario público (sin usuario).
El equipo evalúa, decide, arma el mensaje de respuesta, controla el convenio y
la contraprestación y organiza la preparación del evento. Todo queda en un
calendario único y en un historial de cambios.

## Qué hay adentro

| Carpeta | Qué es |
|---|---|
| `pb_migrations/` | La estructura de la base (tablas, campos, permisos). |
| `pb_hooks/` | Las reglas del servidor: pedidos, disponibilidad, plazos, historial, bandeja de salida. |
| `web/` | Las pantallas (Astro). Se arman a archivos estáticos y las sirve el mismo servidor. |
| `pruebas/` | Pruebas automáticas del servidor y de las pantallas. |
| `Dockerfile` | Una sola imagen: servidor + pantallas. |

Servidor: PocketBase 0.37.4. Pantallas: Astro 6, sin framework de interfaz.

## Quién hace qué (roles)

- **admin**: todo, incluidos los usuarios.
- **director**: todo lo operativo, la configuración, los espacios; reabre pedidos cerrados y borra.
- **equipo**: evalúa, carga pedidos, avisa, controla convenios y tareas.
- **responsable**: ve sus espacios, el calendario y los pedidos aprobados de sus espacios; carga sus actividades fijas.
- **autoridad**: ve todo, no cambia nada.
- **integracion**: cuenta de servicio de solo lectura para una estructura mayor (ver `INTEGRACION.md`).

Los permisos los aplica el servidor. Las pantallas solo esconden lo que el
servidor igual no dejaría hacer.

## Recorrido de un pedido

`pendiente` → `en evaluación` → `viable, falta convenio` → `aprobado`
(o `no se puede` / `cancelado`). Reabrir un pedido cerrado es solo para la dirección.

Al aprobar se crean solas las tareas de preparación según lo que pidieron
(sillas, sonido, limpieza…). Cada decisión deja el pedido "sin avisar" hasta
que alguien manda el mensaje (WhatsApp o correo, armado por la plataforma) y
marca "Ya le avisé". La plataforma **no manda nada sola**.

## Probar en la computadora

Hace falta Node 22 y el ejecutable de PocketBase 0.37.4 en la raíz (`./pocketbase`).

```bash
npm install && npm install --prefix web
npm test            # arma las pantallas y corre todas las pruebas
```

Para usarla a mano:

```bash
npm run build --prefix web
ESPACIOS_ADMIN_EMAIL=yo@ejemplo.com ESPACIOS_ADMIN_CLAVE=unaclavelarga \
  ./pocketbase serve --hooksDir=pb_hooks --migrationsDir=pb_migrations --publicDir=web/dist
```

## Publicar (Dokploy)

1. Aplicación nueva desde este repositorio, rama `main`, construcción con `Dockerfile`, puerto **8090**.
2. Volumen persistente montado en `/pb/pb_data` (ahí vive la base; sin volumen se pierde todo al reiniciar).
3. Variables de entorno (las claves van SOLO acá, nunca en el repositorio):

| Variable | Para qué |
|---|---|
| `ESPACIOS_URL` | Dirección pública, ej. `https://espacios.emilianosalasporta.cloud`. |
| `ESPACIOS_ADMIN_EMAIL`, `ESPACIOS_ADMIN_NOMBRE`, `ESPACIOS_ADMIN_CLAVE` | Primer administrador. Se crea solo si no hay ningún usuario y la primera vez tiene que cambiar la clave. Mínimo 10 caracteres. |
| `ESPACIOS_SUPER_EMAIL`, `ESPACIOS_SUPER_CLAVE` | Superusuario del panel técnico (`/_/`). Mínimo 12 caracteres. |
| `RESPALDO_S3_*` | Opcional: copia de seguridad diaria fuera del servidor. |

4. Dominio con HTTPS (Let's Encrypt) apuntando al puerto 8090.

## Pantallas

- `/pedir/` formulario público · `/seguimiento/?c=` estado de un pedido para la institución
- `/` inicio con lo que hay que mirar hoy · `/pedidos/` y su ficha · `/calendario/`
- `/espacios/` sedes y espacios · `/bloqueos/` · `/tareas/` · `/instituciones/` · `/historial/`
- `/configuracion/` plazos, formulario y QR, feriados, contraprestaciones sugeridas y usuarios
