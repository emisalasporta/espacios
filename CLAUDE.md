# Espacios — notas para quien programe

- Idioma: todo en castellano rioplatense, también los nombres de código y los textos de pantalla. Sin siglas ni jerga en pantalla.
- Identidad «Catamarca Deportes»: azul noche #222a59, azul #3259b1, celeste #6297ce, lima #bfc440, rosa #e77dbb, verde agua #669e98. Organismo: «Secretaría de Deportes y Recreación» del «Ministerio de Cultura, Turismo y Deporte». Nunca «Gobierno de Catamarca».
- Claves y datos sensibles: solo en variables de entorno de Dokploy. Nunca en el repositorio.
- Los permisos se deciden en el servidor (`pb_migrations` + `pb_hooks/10_reglas.pb.js`). La pantalla solo esconde.
- Las opciones fijas (estados, pasos, roles) existen en tres lugares: las migraciones, `pb_hooks/lib_pedidos.js` y `web/src/lib/catalogos.ts`. Una prueba (`pruebas/web-lib.test.mjs`) avisa si no coinciden.
- PocketBase 0.37: en los ganchos, el código compartido se carga con `require(`${__hooks}/lib_x.js`)` dentro de cada función. Para comparar una relación múltiple: `campo.id ?= x`.
- Las opciones que se eligen (tipo de evento, disciplina, tipo de institución, de espacio, qué tiene, área, prioridad y qué necesitan) no son fijas: se editan en Configuración › Listas (`listas` y `necesidades` de `esp_config`, ver `pb_hooks/lib_listas.js`). La clave no cambia nunca; lo usado se destilda, no se quita.
- Los textos a la institución están una sola vez, en `pb_hooks/lib_mensajes.js`. Nunca un «no» ni qué se pide a cambio.
- Un campo JSON leído con `r.get()` llega como bytes: siempre `JSON.parse(toString(valor))`.
- Una migración ya publicada no se toca: se agrega otra.
- Fechas como texto `AAAA-MM-DD` y horas `HH:MM`, en hora de Catamarca.
- Antes de dar algo por terminado: `npm test` (servidor + pantallas) y `npm run check --prefix web`, todo en verde.
- Pensada para unirse a una estructura mayor: leer `INTEGRACION.md` antes de cambiar nombres de tablas o campos.
- En las pantallas del equipo, un pedido se llama «evento» (menú, botones, historial). Hacia afuera (formulario, seguimiento, mensajes e impresos) sigue siendo «pedido». En el código y en la base no cambia: `esp_pedidos`, `/pedidos/`.
- Qué días y horarios ocupa un evento, en cada espacio, sale siempre de `ocupacionesDePedido` (`pb_hooks/lib_agenda.js`). Nunca recorrer `fecha_desde`–`fecha_hasta` a mano: hay días sueltos, sacados y horarios propios de un espacio. En pantalla: `diasDe` y `horarioEn`.
- Dónde y cuándo es una sola pieza (`web/src/lib/dondeCuando.ts`) para el formulario público, el del equipo y la edición.
- Un pedido puede ser un evento o una actividad (`clase`). La actividad aprobada vive en `esp_actividades` y la mantiene el servidor (`lib_actividades.acompanar`): se cambia siempre desde el pedido. Para nombrarla en pantalla: `comoSeDice`. Lo que cambia en los formularios según la clase: `web/src/lib/clase.ts`.
- Ningún texto promete un correo si la cuenta no está conectada (`correo` en `/api/espacios/publico` y `/api/espacios/sistema`).
