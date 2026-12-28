/// <reference path="../pb_data/types.d.ts" />

/**
 * Historial de cambios: todo lo que alguien da de alta, cambia o borra desde
 * el sistema, y cada ingreso. La lógica vive en lib_historial.js. Si anotar
 * falla, el cambio igual se hace.
 *
 * Los pedidos nuevos los anota la ruta que los crea (20_rutas.pb.js).
 */
const SECCIONES = [
  "esp_sedes", "esp_espacios", "esp_actividades", "esp_bloqueos",
  "esp_instituciones", "esp_pedidos", "esp_tareas", "esp_necesidades", "esp_config", "usuarios",
];

onRecordCreateRequest((e) => {
  e.next();
  try {
    require(`${__hooks}/lib_historial.js`).anotar(e.app, e.auth, "crear", e.record, null, e.requestInfo().body);
  } catch (err) {
    console.log("[historial] no se pudo anotar un alta — " + err);
  }
}, ...SECCIONES);

onRecordUpdateRequest((e) => {
  const H = require(`${__hooks}/lib_historial.js`);
  let cambios = null;
  try {
    cambios = H.diferencias(e.app, e.record);
  } catch (err) {
    console.log("[historial] no se pudieron calcular los cambios — " + err);
  }
  e.next();
  try {
    const cuerpo = e.requestInfo().body || {};
    if (cambios === null || Object.keys(cambios).length || cuerpo.password) {
      require(`${__hooks}/lib_historial.js`).anotar(e.app, e.auth, "editar", e.record, cambios, cuerpo);
    }
  } catch (err) {
    console.log("[historial] no se pudo anotar un cambio — " + err);
  }
}, ...SECCIONES);

onRecordDeleteRequest((e) => {
  let linea = null;
  try {
    linea = require(`${__hooks}/lib_historial.js`).preparar(e.app, e.auth, "borrar", e.record, null, null);
  } catch (err) {
    console.log("[historial] no se pudo preparar un borrado — " + err);
  }
  e.next();
  try {
    if (linea) require(`${__hooks}/lib_historial.js`).guardar(e.app, linea);
  } catch (err) {
    console.log("[historial] no se pudo anotar un borrado — " + err);
  }
}, ...SECCIONES);

onRecordAuthWithPasswordRequest((e) => {
  e.next();
  try {
    require(`${__hooks}/lib_historial.js`).anotarIngreso(e.app, e.record);
  } catch (err) {
    console.log("[historial] no se pudo anotar un ingreso — " + err);
  }
}, "usuarios");
