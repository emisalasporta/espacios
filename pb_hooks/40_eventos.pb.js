/// <reference path="../pb_data/types.d.ts" />

/**
 * Bandeja de salida para la estructura mayor (ver lib_eventos.js e
 * INTEGRACION.md). Se engancha a TODO guardado, venga de donde venga, y se
 * escribe en la misma operación: si el cambio se deshace, el evento también.
 */
const COLECCIONES_EVENTOS = [
  "esp_sedes", "esp_espacios", "esp_actividades", "esp_bloqueos",
  "esp_instituciones", "esp_pedidos", "esp_tareas", "esp_necesidades", "usuarios",
];

onRecordCreate((e) => {
  e.next();
  try {
    const E = require(`${__hooks}/lib_eventos.js`);
    E.emitir(e.app, E.nombre(e.record, "creado"), e.record, null);
  } catch (err) {
    console.log("[eventos] no se pudo anotar un alta — " + err);
  }
}, ...COLECCIONES_EVENTOS);

onRecordUpdate((e) => {
  let estadoAntes = "";
  try {
    if (e.record.collection().name === "esp_pedidos") estadoAntes = e.record.original().getString("estado");
  } catch (_) {}
  e.next();
  try {
    const E = require(`${__hooks}/lib_eventos.js`);
    const r = e.record;
    if (r.collection().name === "esp_pedidos" && estadoAntes && estadoAntes !== r.getString("estado")) {
      E.emitir(e.app, "pedido.estado", r, { estado_anterior: estadoAntes });
    } else {
      E.emitir(e.app, E.nombre(r, "editado"), r, null);
    }
  } catch (err) {
    console.log("[eventos] no se pudo anotar un cambio — " + err);
  }
}, ...COLECCIONES_EVENTOS);

onRecordDelete((e) => {
  let datos = null;
  try {
    datos = require(`${__hooks}/lib_eventos.js`).datosDe(e.record);
  } catch (_) {}
  e.next();
  try {
    const E = require(`${__hooks}/lib_eventos.js`);
    E.emitir(e.app, E.nombre(e.record, "borrado"), e.record, datos);
  } catch (err) {
    console.log("[eventos] no se pudo anotar un borrado — " + err);
  }
}, ...COLECCIONES_EVENTOS);
