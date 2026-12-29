/// <reference path="../pb_data/types.d.ts" />

/**
 * Las listas que edita la dirección en Configuración › Listas.
 *
 * Cada opción tiene una clave que no cambia nunca (es lo que queda guardado
 * en los eventos) y un nombre que se puede cambiar. Una opción que ya se usó
 * no se quita: se destilda, deja de ofrecerse y lo cargado se sigue leyendo.
 *
 * La base sigue controlando que nadie guarde una opción inventada: al guardar
 * las listas se actualizan los valores que acepta cada campo.
 */

const LISTAS = {
  tipo_evento: { tablas: ["esp_pedidos"], campo: "tipo_evento", titulo: "Tipo de evento" },
  tipo_institucion: { tablas: ["esp_instituciones"], campo: "tipo", titulo: "Tipo de institución" },
  tipo_espacio: { tablas: ["esp_espacios"], campo: "tipo", titulo: "Tipo de espacio" },
  caracteristicas: { tablas: ["esp_espacios"], campo: "caracteristicas", titulo: "Qué tiene el espacio" },
  disciplina: { tablas: ["esp_actividades", "esp_pedidos"], campo: "disciplina", titulo: "Disciplina" },
  area: { tablas: ["esp_actividades", "esp_pedidos"], campo: "area", titulo: "Área de las actividades fijas" },
  prioridad: { tablas: ["esp_necesidades"], campo: "prioridad", titulo: "Prioridad de las necesidades" },
};

function leerJson(r, campo, vacio) {
  try {
    return JSON.parse(toString(r.get(campo)) || "") || vacio;
  } catch (_) {
    return vacio;
  }
}

function claveNueva(nombre, vistas) {
  const base =
    nombre.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 36) || "opcion";
  let c = base;
  let k = 2;
  while (vistas[c]) c = base + "_" + k++;
  return c;
}

/**
 * Deja una lista prolija: nombres sin espacios de más, claves que no se pisan.
 * `antes` es la lista guardada: la clave de una opción que se quitó no se
 * vuelve a usar para otra cosa mientras siga en ella.
 */
function limpiar(lista, antes, titulo, err) {
  const usadas = {};
  (antes || []).forEach((x) => (usadas[x.clave] = 1));
  (lista || []).forEach((x) => x && x.clave && (usadas[String(x.clave)] = 1));
  const vistas = {};
  const nombres = {};
  const salida = [];
  for (let i = 0; i < lista.length && i < 60; i++) {
    const x = lista[i] || {};
    const nombre = String(x.nombre || "").replace(/\s+/g, " ").trim().slice(0, 80);
    if (nombre.length < 2) {
      if (x.clave) err.push(`${titulo}: hay una opción sin nombre. Si ya no va, destildala.`);
      continue;
    }
    if (nombres[nombre.toLowerCase()]) {
      err.push(`${titulo}: «${nombre}» está repetido.`);
      continue;
    }
    nombres[nombre.toLowerCase()] = 1;
    let clave = String(x.clave || "").replace(/[^a-z0-9_]/g, "").slice(0, 40);
    if (!clave) {
      clave = claveNueva(nombre, usadas);
      usadas[clave] = 1;
    }
    if (vistas[clave]) continue;
    vistas[clave] = 1;
    salida.push({ clave: clave, nombre: nombre, activa: x.activa !== false });
  }
  if (!salida.some((x) => x.activa)) err.push(`${titulo}: dejá al menos una opción.`);
  return salida;
}

/** ¿Hay algo cargado con esa opción? */
function enUso(app, tabla, campo, clave) {
  const filtro = campo === "caracteristicas" ? "caracteristicas:each ?= {:c}" : `${campo} = {:c}`;
  return app.findRecordsByFilter(tabla, filtro, "", 1, 0, { c: clave }).length > 0;
}

function quitadasEnUso(antes, ahora, usa, titulo, err) {
  const quedan = {};
  ahora.forEach((x) => (quedan[x.clave] = 1));
  (antes || []).forEach((x) => {
    if (!quedan[x.clave] && usa(x.clave)) err.push(`${titulo}: «${x.nombre}» ya se usó. Destildala en vez de quitarla: lo cargado se sigue viendo bien.`);
  });
}

/** Controla lo que se guarda en la configuración. Suma los problemas a `err`. */
function controlar(app, r, err) {
  const guardadas = leerJson(r.original(), "listas", {});
  const pedidas = leerJson(r, "listas", {});
  const salida = {};
  for (const k in LISTAS) {
    const def = LISTAS[k];
    const antes = Array.isArray(guardadas[k]) ? guardadas[k] : [];
    // Se puede mandar una sola lista: las demás quedan como estaban.
    if (!Array.isArray(pedidas[k])) {
      salida[k] = antes;
      continue;
    }
    salida[k] = limpiar(pedidas[k], antes, def.titulo, err);
    quitadasEnUso(antes, salida[k], (c) => def.tablas.some((t) => enUso(app, t, def.campo, c)), def.titulo, err);
  }
  r.set("listas", salida);

  const nec = leerJson(r, "necesidades", []);
  const necAntes = leerJson(r.original(), "necesidades", []);
  if (!Array.isArray(nec)) err.push("Lo que se puede pedir tiene que ser una lista.");
  else {
    const limpias = limpiar(nec, necAntes, "Qué necesitan", err);
    quitadasEnUso(
      necAntes, limpias,
      (c) => ["esp_pedidos", "esp_actividades"].some((t) => app.findRecordsByFilter(t, "necesidades ~ {:c}", "", 1, 0, { c: '"' + c + '"' }).length > 0),
      "Qué necesitan", err
    );
    r.set("necesidades", limpias);
  }
  return salida;
}

/** Los campos de la base aceptan todo lo que está (o estuvo) en las listas. */
function sincronizar(app, listas) {
  for (const k in LISTAS) {
    for (let i = 0; i < LISTAS[k].tablas.length; i++) {
      const tabla = app.findCollectionByNameOrId(LISTAS[k].tablas[i]);
      const campo = tabla.fields.getByName(LISTAS[k].campo);
      const valores = [];
      for (const v of campo.values) valores.push(String(v));
      let falta = false;
      (listas[k] || []).forEach((x) => {
        if (valores.indexOf(x.clave) >= 0) return;
        valores.push(x.clave);
        falta = true;
      });
      if (!falta) continue;
      campo.values = valores;
      // En «qué tiene» se puede tildar todo.
      if (k === "caracteristicas") campo.maxSelect = valores.length;
      app.save(tabla);
    }
  }
}

/** Todas las listas, para mostrar y controlar. */
function leer(r) {
  const l = leerJson(r, "listas", {});
  const salida = {};
  for (const k in LISTAS) salida[k] = Array.isArray(l[k]) ? l[k] : [];
  return salida;
}

function vale(lista, clave) {
  return (lista || []).some((x) => x.clave === clave && x.activa !== false);
}

module.exports = { LISTAS, controlar, sincronizar, leer, vale };
