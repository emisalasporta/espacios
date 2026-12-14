# Espacios — notas para quien programe

- Idioma: todo en castellano rioplatense, también los nombres de código y los textos de pantalla. Sin siglas ni jerga en pantalla.
- Identidad «Catamarca Deportes»: azul noche #222a59, azul #3259b1, celeste #6297ce, lima #bfc440, rosa #e77dbb, verde agua #669e98. Organismo: «Secretaría de Deportes y Recreación» del «Ministerio de Cultura, Turismo y Deporte». Nunca «Gobierno de Catamarca».
- Claves y datos sensibles: solo en variables de entorno de Dokploy. Nunca en el repositorio.
- Los permisos se deciden en el servidor (`pb_migrations` + `pb_hooks/10_reglas.pb.js`). La pantalla solo esconde.
- Las opciones fijas (tipos, necesidades, estados, pasos) existen en tres lugares: la migración, `pb_hooks/lib_pedidos.js` y `web/src/lib/catalogos.ts`. Una prueba (`pruebas/web-lib.test.mjs`) avisa si no coinciden.
- PocketBase 0.37: en los ganchos, el código compartido se carga con `require(`${__hooks}/lib_x.js`)` dentro de cada función. Para comparar una relación múltiple: `campo.id ?= x`.
- Fechas como texto `AAAA-MM-DD` y horas `HH:MM`, en hora de Catamarca.
- Antes de dar algo por terminado: `npm test` (servidor + pantallas) y `npm run check --prefix web`, todo en verde.
- Pensada para unirse a una estructura mayor: leer `INTEGRACION.md` antes de cambiar nombres de tablas o campos.
