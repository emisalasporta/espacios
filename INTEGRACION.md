# Unir Espacios a una estructura mayor

Hoy Espacios funciona sola, en su propio servidor. Está armada para que más
adelante se pueda sumar al Sistema DPRD o a una estructura única de la
Secretaría (el "anillo único") sin rehacerla.

## Lo que ya está preparado

**Nombres que no chocan.** Todas las tablas propias empiezan con `esp_`. Pueden
convivir en una misma base con las de otras herramientas.

**Personas compartibles.** La única tabla sin prefijo es `usuarios`: son las
mismas personas en todas las herramientas. Al unir, se reemplaza por la tabla
de personas de la estructura mayor, uniendo por correo o por `id_externo`.

**Códigos externos.** Personas, sedes, espacios e instituciones tienen el campo
`id_externo`: ahí va el código que esa misma cosa tenga en la estructura mayor.
Hoy queda vacío.

**Necesidades y recibidos.** `esp_necesidades` (lo que falta en cada sede y en el
depósito) y `esp_recibidos` (lo que trajeron, con número de inventario si
corresponde) son la puerta para un sistema de stock por sede.

**Una cuenta de solo lectura.** El rol `integracion` puede leer todo y no
puede cambiar nada.

## Cómo la lee la estructura mayor

1. `GET /api/espacios/info`: qué es la plataforma, versión, tablas y cómo leerla. No muestra datos.
2. `GET /api/espacios/exportar` (con la cuenta `integracion`): todo el contenido en JSON, con los mismos códigos internos, sin contraseñas. Con `?desde=AAAA-MM-DD` trae solo lo que cambió desde esa fecha.
3. **Bandeja de salida** `esp_eventos`: cada alta o cambio deja una línea
   (`pedido.creado`, `pedido.estado`, `espacio.editado`, `bloqueo.creado`…)
   con códigos, estados y fechas, **sin datos personales de contacto**. Se
   escribe en la misma operación que el cambio. Para enterarse de lo nuevo:

   ```
   GET /api/collections/esp_eventos/records?filter=created>'2026-12-01 00:00:00'&sort=created
   ```

## Caminos para unir, de menor a mayor

1. **Leer**: la estructura mayor lee la bandeja de salida y muestra los eventos en su calendario. Espacios no cambia.
2. **Compartir personas**: se entra con la cuenta de la estructura mayor y `usuarios` pasa a ser la de ella.
3. **Mudar**: se copian las tablas `esp_*` a la base mayor con `exportar` (mismos códigos) y las pantallas apuntan ahí.

Cualquiera de los tres se puede hacer sin perder historial.

**Dónde y cuándo de un pedido.** `espacios` trae todos los espacios que usa (de
una misma sede) y `espacio` el primero. Si `fechas` tiene algo, son días sueltos,
cada uno con su horario. Si no, van de `fecha_desde` a `fecha_hasta`, solo los
`dias_semana` si hay, y sin los de `sin_fechas`. En `usos`, un espacio puede tener
su propio horario.

**Eventos y actividades.** `clase` dice si un pedido es un `evento` o una
`actividad` de todas las semanas. Al aprobar una actividad, el servidor crea su
fila en `esp_actividades`, unida por el campo `pedido`: el lugar lo ocupa esa fila
y no el pedido, para no contarlo dos veces. Las de `esp_actividades` sin `pedido`
las cargó el equipo ya acordadas. `horarios` trae solo los días con un horario
distinto del general y `recesos`, los tramos en que no se hace.
