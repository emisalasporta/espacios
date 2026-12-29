/// <reference path="../pb_data/types.d.ts" />

/**
 * La puerta para unirse a una estructura mayor (ver INTEGRACION.md).
 *
 *  - info(): qué es esta plataforma, qué guarda y cómo se lee. No muestra datos.
 *  - exportar(): todo el contenido en JSON, con los mismos códigos internos,
 *    para copiarlo a otra base. Con `desde`, solo lo que cambió después de esa
 *    fecha (para ir sincronizando de a poco).
 */

const VERSION = "2.5.2";
const ESQUEMA = 3;

const TABLAS = [
  { nombre: "usuarios", que: "Personas que usan la plataforma (sin contraseñas)." },
  { nombre: "esp_sedes", que: "Polideportivos, predios y edificios." },
  { nombre: "esp_espacios", que: "Canchas, salones y demás lugares que se prestan." },
  { nombre: "esp_actividades", que: "Usos fijos semanales (talleres, escuelas deportivas, institutos)." },
  { nombre: "esp_bloqueos", que: "Fechas reservadas por la Secretaría." },
  { nombre: "esp_instituciones", que: "Quiénes piden los espacios." },
  { nombre: "esp_pedidos", que: "Pedidos de uso de un espacio (un evento o una actividad de todas las semanas) y su recorrido." },
  { nombre: "esp_tareas", que: "Preparación de cada evento aprobado." },
  { nombre: "esp_necesidades", que: "Lo que le hace falta a cada sede." },
  { nombre: "esp_recibidos", que: "Lo que ya trajeron como contraprestación." },
  { nombre: "esp_config", que: "Parámetros (plazos, feriados, contacto)." },
  { nombre: "esp_eventos", que: "Bandeja de salida: una línea por cada cosa que pasa." },
];

const NO_EXPORTAR = { password: 1, tokenKey: 1 };

function info(app) {
  return {
    plataforma: "espacios",
    nombre: "Espacios — préstamo de espacios deportivos",
    organismo: (() => {
      try {
        return app.findFirstRecordByFilter("esp_config", "id != ''").getString("organismo");
      } catch (_) {
        return "";
      }
    })(),
    version: VERSION,
    esquema: ESQUEMA,
    prefijo: "esp_",
    identidad: {
      tabla: "usuarios",
      campo_externo: "id_externo",
      nota: "Las personas se pueden unir por email o por id_externo con la identidad de la estructura mayor.",
    },
    tablas: TABLAS,
    lectura: {
      cuenta: "Usuario con rol «integracion» (solo lectura).",
      exportar: "GET /api/espacios/exportar?desde=AAAA-MM-DD",
      eventos: "GET /api/collections/esp_eventos/records?filter=created>'...'&sort=created",
    },
  };
}

function plano(r) {
  const o = { id: r.id };
  for (const campo of r.collection().fields) {
    const n = campo.name;
    if (NO_EXPORTAR[n] || n === "id") continue;
    const t = campo.type();
    if (t === "json") {
      try {
        o[n] = JSON.parse(toString(r.get(n)) || "null");
      } catch (_) {
        o[n] = null;
      }
    } else if (t === "bool") o[n] = r.getBool(n);
    else if (t === "number") o[n] = r.getFloat(n);
    else if ((t === "relation" || t === "select") && (campo.maxSelect || 1) > 1) o[n] = r.getStringSlice(n);
    else o[n] = r.getString(n);
  }
  return o;
}

function exportar(app, desde) {
  const salida = { plataforma: "espacios", version: VERSION, esquema: ESQUEMA, generado: new Date().toISOString(), desde: desde || "", datos: {} };
  for (let i = 0; i < TABLAS.length; i++) {
    const n = TABLAS[i].nombre;
    const filtro = desde ? "updated >= {:d}" : "id != ''";
    const lista = app.findRecordsByFilter(n, filtro, "created", 100000, 0, { d: desde.replace("T", " ") });
    salida.datos[n] = lista.map(plano);
  }
  return salida;
}

module.exports = { info, exportar, VERSION };
