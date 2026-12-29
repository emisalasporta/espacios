# Espacios

Plataforma para gestionar el préstamo de espacios deportivos de la
Secretaría de Deportes y Recreación (Ministerio de Cultura, Turismo y Deporte).

Las instituciones piden un espacio desde un formulario público (sin usuario).
El equipo evalúa, decide y avisa; controla el comodato, el seguro, la
contraprestación y la devolución del espacio, y organiza la preparación. Todo
queda en un calendario único, en la semana de cada sede y en un historial.

## Qué hay adentro

| Carpeta | Qué es |
|---|---|
| `pb_migrations/` | La estructura de la base (tablas, campos, permisos). |
| `pb_hooks/` | Las reglas del servidor: pedidos, disponibilidad, plazos, correos, resumen semanal, historial, bandeja de salida. |
| `web/` | Las pantallas (Astro). Se arman a archivos estáticos y las sirve el mismo servidor. |
| `pruebas/` | Pruebas automáticas del servidor y de las pantallas. |
| `Dockerfile` | Una sola imagen: servidor + pantallas. |

Servidor: PocketBase 0.37.4. Pantallas: Astro 6, sin framework de interfaz.

## Quién hace qué (roles)

- **admin**: todo, incluidos los usuarios.
- **director**: todo lo operativo, la configuración, los espacios; reabre pedidos cerrados y borra.
- **equipo**: evalúa, carga pedidos, avisa, controla el cumplimiento, las necesidades y las tareas.
- **mesa**: mesa de entrada. Carga los pedidos que llegan por nota y dice cómo van. No ve contraprestaciones, necesidades ni notas internas.
- **responsable**: ve sus espacios, el calendario y los pedidos aprobados de sus espacios; carga sus actividades fijas y lo que hace falta en su sede, y anota cómo devolvieron el espacio.
- **autoridad**: ve todo, no cambia nada.
- **integracion**: cuenta de servicio de solo lectura para una estructura mayor (ver `INTEGRACION.md`).

Los permisos los aplica el servidor. Las pantallas solo esconden lo que el
servidor igual no dejaría hacer.

## Recorrido de un pedido

`pendiente` → `en evaluación` → `aprobado` → `en proceso` → `finalizado` → `completado`
(o `inviable`, desde cualquiera antes de terminar). «En proceso» y «finalizado»
los pone el sistema según la fecha; «completado» lo marca una persona cuando
está firmado el comodato, presentado el seguro (o anotado que no corresponde),
recibida la contraprestación y el espacio volvió en condiciones. Reabrir es
solo para la dirección.

Un pedido usa uno o varios espacios de una sede (`espacios`; `espacio` es el
primero). En `usos` va qué se hace en cada uno y su horario, si es otro. Es de
una de cuatro formas: un día, varios corridos (`fecha_desde` a `fecha_hasta`),
días sueltos con su horario (`fechas`) o todas las semanas en los días de
`dias_semana`. En las corridas y semanales, `sin_fechas` son los días que no
van. Los plazos corren desde que llegó la nota (`recibido_el`).

Reglas que no se rompen (hay pruebas que las cuidan):

- Un «no» nunca sale por escrito: queda una alerta hasta que se llama por teléfono.
- Qué se pide a cambio tampoco se escribe a la institución ni va en el comodato: solo «sujeto a contraprestación».
- Que dos cosas se pisen avisa, no frena: para aprobar igual hay que escribir el motivo.
- El calendario muestra lo confirmado. Lo que falta decidir lo ve solo el equipo.

Al aprobar se crean solas las tareas de preparación según lo que pidieron. Al
recibir la contraprestación se anota qué trajeron y se descuenta de las
necesidades.

## Correos

Con una cuenta de correo configurada salen solos: «recibimos tu pedido», «lo
estamos evaluando», «está aprobado, vení a firmar», el aviso interno de pedido
nuevo y, cada lunes a las 6, el resumen de la semana al encargado de cada sede.
Sin cuenta configurada no sale nada: cada mensaje queda escrito en la ficha
para mandarlo por WhatsApp o correo.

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
| `CORREO_SERVIDOR`, `CORREO_PUERTO`, `CORREO_USUARIO`, `CORREO_CLAVE`, `CORREO_REMITENTE`, `CORREO_NOMBRE` | Opcional: la cuenta desde la que salen los correos. En Gmail: `smtp.gmail.com`, `587` y una contraseña de aplicación. |
| `RESPALDO_S3_*` | Opcional: copia de seguridad diaria fuera del servidor. |

4. Dominio con HTTPS (Let's Encrypt) apuntando al puerto 8090.

## Pantallas

- `/pedir/` formulario público, para un evento o una actividad de todas las semanas · `/seguimiento/?c=` estado de un pedido para la institución
- `/` inicio con lo que hay que mirar hoy · `/pedidos/` y su ficha · `/calendario/`
- `/semana/` lo de cada sede, para copiar o imprimir · `/espacios/` · `/actividades/` · `/bloqueos/`
- `/necesidades/` lo que falta y lo que trajeron · `/tareas/` · `/instituciones/` · `/historial/`
- `/imprimir/?tipo=comodato|constancia|cartel`
- `/configuracion/` plazos, formulario y QR, contraprestación, comodato, correos, feriados y usuarios
