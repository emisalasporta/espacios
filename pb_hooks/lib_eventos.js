/// <reference path="../pb_data/types.d.ts" />

/**
 * La "bandeja de salida" para la estructura mayor.
 *
 * Cada cosa que pasa en la plataforma (un pedido nuevo, un cambio de estado,
 * un espacio nuevo, un bloqueo) deja una línea en `esp_eventos`. El día que
 * esta plataforma se una al Sistema DPRD o a la estructura de la Secretaría,
 * esa estructura lee las líneas nuevas (con la cuenta de rol `integracion`)
 * y se entera de todo sin tocar esta base. Ver INTEGRACION.md.
 *
 * Nunca se guardan datos personales de contacto en el evento: solo códigos,
 * estados y fechas. Quien necesite el detalle lo lee con su permiso.
 */

const P = require(`${__hooks}/lib_pedidos.js`);

const COLECCIONES = [
  "esp_sedes", "esp_espacios", "esp_actividades", "esp_bloqueos",
  "esp_instituciones", "esp_pedidos", "esp_tareas", "esp_necesidades", "usuarios",
];

/** Qué datos viajan en el evento, por colección (sin datos personales). */
function datosDe(r) {
  const c = r.collection().name;
  const g = (k) => r.getString(k);
  switch (c) {
    case "esp_pedidos":
      return {
        clase: P.claseDe(r), numero: r.getInt("numero"), estado: g("estado"), espacio: g("espacio"), espacios: r.getStringSlice("espacios"),
        fechas: P.objetosDe(r, "fechas"), dias_semana: P.listaDe(r, "dias_semana"), sin_fechas: P.listaDe(r, "sin_fechas"),
        horarios: P.objetosDe(r, "horarios"), recesos: P.objetosDe(r, "recesos"), disciplina: g("disciplina"),
        institucion: g("institucion"), fecha_desde: g("fecha_desde"), fecha_hasta: g("fecha_hasta"),
        hora_inicio: g("hora_inicio"), hora_fin: g("hora_fin"), tipo_evento: g("tipo_evento"),
        asistentes: r.getInt("asistentes"), origen: g("origen"),
      };
    case "esp_espacios":
      return { nombre: g("nombre"), sede: g("sede"), tipo: g("tipo"), activo: r.getBool("activo"), id_externo: g("id_externo") };
    case "esp_sedes":
      return { nombre: g("nombre"), activa: r.getBool("activa"), id_externo: g("id_externo") };
    case "esp_actividades":
      return {
        nombre: g("nombre"), espacio: g("espacio"), espacios: r.getStringSlice("espacios"), area: g("area"), disciplina: g("disciplina"),
        dias: r.getStringSlice("dias"), desde: g("desde"), hasta: g("hasta"), pedido: g("pedido"), activa: r.getBool("activa"),
      };
    case "esp_bloqueos":
      return { titulo: g("titulo"), espacios: r.getStringSlice("espacios"), desde: g("desde"), hasta: g("hasta") };
    case "esp_instituciones":
      return { nombre: g("nombre"), tipo: g("tipo"), id_externo: g("id_externo") };
    case "esp_tareas":
      return { pedido: g("pedido"), estado: g("estado"), vence: g("vence") };
    case "esp_necesidades":
      return { nombre: g("nombre"), sede: g("sede"), clase: g("clase"), cantidad: r.getInt("cantidad"), cubierta: r.getBool("cubierta") };
    case "usuarios":
      return { nombre: g("nombre"), rol: g("rol"), activo: r.getBool("activo"), id_externo: g("id_externo") };
  }
  return {};
}

function emitir(app, tipo, r, extra) {
  const col = app.findCollectionByNameOrId("esp_eventos");
  const ev = new Record(col);
  const datos = datosDe(r);
  if (extra) for (const k in extra) datos[k] = extra[k];
  ev.set("tipo", tipo);
  ev.set("coleccion", r.collection().name);
  ev.set("registro", r.id);
  ev.set("datos", datos);
  app.save(ev);
}

/** Nombre del evento: "pedido.creado", "pedido.estado", "espacio.borrado"... */
function nombre(r, accion) {
  const c = r.collection().name.replace(/^esp_/, "");
  const singular = {
    sedes: "sede", espacios: "espacio", actividades: "actividad", bloqueos: "bloqueo",
    instituciones: "institucion", pedidos: "pedido", tareas: "tarea", necesidades: "necesidad", usuarios: "usuario",
  }[c] || c;
  return singular + "." + accion;
}

module.exports = { COLECCIONES, emitir, nombre, datosDe };
